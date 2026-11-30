const { requestSummary } = require('../../shared/request-log');
const axios = require('axios');
const db = require('../../database/connection');
const {
    SUPPORTED_CURRENCIES,
    EXCHANGE_RATE_APIS,
    CACHE_CONFIG,
    RATE_LIMITING_CONFIG,
    VALIDATION_RULES,
    isValidCurrency,
    getCurrencyMetadata,
    formatCurrency,
    validateAmount,
    getConfig
} = require('../../shared/constants/currencies');

// Get environment-specific configuration
const config = getConfig(process.env.NODE_ENV || 'development');
// Re-read stored FX at most this often. Live fallback uses the same window.
const EXCHANGE_RATE_CACHE_TTL_MS = 10 * 60 * 1000;
config.cache.ttl = EXCHANGE_RATE_CACHE_TTL_MS;

const FX_STALE_AFTER_DAYS = 4;

const USD_FX_RATES_SQL = `
    SELECT DISTINCT ON (quote) quote, rate, rate_date
    FROM fx_rates WHERE base = 'USD'
    ORDER BY quote, rate_date DESC
`;

// Cache configuration
let exchangeRateCache = {
    rates: {},
    base: 'USD',
    timestamp: 0,
    lastUpdated: null,
    asOf: null,
    source: null
};

exports.handler = async (event) => {
    console.log('Received event (summary):', JSON.stringify(requestSummary(event)));
    
    try {
        // Handle different event sources
        let body;
        if (event.body) {
            body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
        } else {
            body = event;
        }
        
        const { action, fromCurrency, toCurrency, amount, amounts, baseCurrency = 'USD' } = body;
        
        // Validate required fields based on action
        if (!action) {
            return createResponse(400, {
                error: "Missing required field: action",
                validActions: ['convert', 'convertBatch', 'getRates', 'convertPortfolio']
            });
        }
        
        let result;
        
        switch (action) {
            case 'convert':
                if (!fromCurrency || !toCurrency || amount === undefined) {
                    return createResponse(400, {
                        error: "Missing required fields for convert action: fromCurrency, toCurrency, amount"
                    });
                }
                result = await convertCurrency(fromCurrency, toCurrency, amount);
                break;
                
            case 'convertBatch':
                if (!amounts || !Array.isArray(amounts)) {
                    return createResponse(400, {
                        error: "Missing or invalid amounts array for convertBatch action"
                    });
                }
                result = await convertBatch(amounts);
                break;
                
            case 'getRates':
                result = await getExchangeRates(baseCurrency);
                return createResponse(200, {
                    success: true,
                    action: action,
                    data: result,
                    asOf: exchangeRateCache.asOf,
                    source: exchangeRateCache.source,
                    timestamp: new Date().toISOString(),
                    cacheInfo: {
                        isCached: isCacheValid(),
                        lastUpdated: exchangeRateCache.lastUpdated,
                        cacheAge: Date.now() - exchangeRateCache.timestamp
                    }
                });
                
            case 'convertPortfolio':
                if (!amounts || !Array.isArray(amounts)) {
                    return createResponse(400, {
                        error: "Missing or invalid amounts array for convertPortfolio action"
                    });
                }
                result = await convertPortfolioToBase(amounts, baseCurrency);
                break;
                
            default:
                return createResponse(400, {
                    error: `Invalid action: ${action}`,
                    validActions: ['convert', 'convertBatch', 'getRates', 'convertPortfolio']
                });
        }
        
        return createResponse(200, {
            success: true,
            action: action,
            data: result,
            timestamp: new Date().toISOString(),
            cacheInfo: {
                isCached: isCacheValid(),
                lastUpdated: exchangeRateCache.lastUpdated,
                cacheAge: Date.now() - exchangeRateCache.timestamp
            }
        });
        
    } catch (error) {
        console.error("Error in currency converter:", error);
        
        return createResponse(500, {
            error: "Failed to perform currency conversion",
            timestamp: new Date().toISOString()
        });
    }
};

/**
 * Convert a single amount between two currencies
 */
async function convertCurrency(fromCurrency, toCurrency, amount) {
    try {
        // Validate currencies
        if (!isValidCurrency(fromCurrency)) {
            throw new Error(`Unsupported fromCurrency: ${fromCurrency}`);
        }
        if (!isValidCurrency(toCurrency)) {
            throw new Error(`Unsupported toCurrency: ${toCurrency}`);
        }
        
        // Validate amount
        const amountValidation = validateAmount(amount, fromCurrency);
        if (!amountValidation.isValid) {
            throw new Error(`Invalid amount: ${amountValidation.errors.join(', ')}`);
        }
        
        // Get current exchange rates
        const rates = await getExchangeRates(fromCurrency);
        
        // Perform conversion
        const rate = rates[toCurrency];
        if (!rate) {
            throw new Error(`Exchange rate not available for ${toCurrency}`);
        }
        
        const convertedAmount = amount * rate;
        
        return {
            fromCurrency: fromCurrency.toUpperCase(),
            toCurrency: toCurrency.toUpperCase(),
            originalAmount: amount,
            convertedAmount: parseFloat(convertedAmount.toFixed(4)),
            exchangeRate: rate,
            timestamp: new Date().toISOString()
        };
        
    } catch (error) {
        console.error(`Error converting ${amount} ${fromCurrency} to ${toCurrency}:`, error);
        throw error;
    }
}

/**
 * Convert multiple amounts between currencies
 */
async function convertBatch(amounts) {
    try {
        const results = [];
        
        for (const item of amounts) {
            const { fromCurrency, toCurrency, amount, description } = item;
            
            try {
                const conversion = await convertCurrency(fromCurrency, toCurrency, amount);
                results.push({
                    ...conversion,
                    description: description || `${fromCurrency} to ${toCurrency}`
                });
            } catch (error) {
                results.push({
                    fromCurrency,
                    toCurrency,
                    originalAmount: amount,
                    error: error.message,
                    description: description || `${fromCurrency} to ${toCurrency}`
                });
            }
        }
        
        return {
            conversions: results,
            successful: results.filter(r => !r.error).length,
            failed: results.filter(r => r.error).length,
            total: results.length
        };
        
    } catch (error) {
        console.error('Error in batch conversion:', error);
        throw error;
    }
}

/**
 * Get current exchange rates for a base currency
 */
async function getExchangeRates(baseCurrency = 'USD') {
    try {
        // Validate base currency
        if (!isValidCurrency(baseCurrency)) {
            throw new Error(`Unsupported baseCurrency: ${baseCurrency}`);
        }

        const base = baseCurrency.toUpperCase();

        // Check if we have valid cached rates
        if (isCacheValid() && exchangeRateCache.base === base) {
            console.log('Using cached exchange rates');
            return exchangeRateCache.rates;
        }

        const stored = await readFreshStoredRates(base);
        if (stored) {
            console.log(`Using stored FX rates as of ${stored.asOf}`);
            exchangeRateCache = {
                rates: stored.rates,
                base,
                timestamp: Date.now(),
                lastUpdated: new Date().toISOString(),
                asOf: stored.asOf,
                source: 'db'
            };
            return stored.rates;
        }

        // Fetch fresh rates
        console.log('Fetching fresh exchange rates from API');
        const rates = await fetchExchangeRates(base);

        // Update cache
        exchangeRateCache = {
            rates,
            base,
            timestamp: Date.now(),
            lastUpdated: new Date().toISOString(),
            asOf: torontoToday(),
            source: 'live'
        };

        return rates;

    } catch (error) {
        console.error(`Error getting exchange rates for ${baseCurrency}:`, error);

        // If API fails and we have any cached rates, return them with a warning
        if (exchangeRateCache.rates && Object.keys(exchangeRateCache.rates).length > 0) {
            console.warn('API failed, returning cached rates (may be stale)');
            return {
                ...exchangeRateCache.rates,
                _warning: 'Using cached rates due to API failure',
                _cacheAge: Date.now() - exchangeRateCache.timestamp
            };
        }

        throw error;
    }
}

/**
 * Latest USD-based fx_rates row per quote, or null when the caller should use live rates.
 * Live fallback: no usable rows, or the oldest quote date is more than 4 calendar days ago.
 */
async function readFreshStoredRates(base) {
    let rows;
    try {
        rows = await db.queryRows(USD_FX_RATES_SQL);
    } catch (error) {
        console.error('Failed to read fx_rates:', error);
        throw new Error('Failed to load exchange rates');
    }

    const built = buildRatesFromUsdRows(rows, base);
    if (!built) {
        console.log(`No usable stored FX rates for base ${base}`);
        return null;
    }

    const today = torontoToday();
    if (isFxAsOfStale(built.asOf, today)) {
        console.log(`Stored FX rates are stale (asOf ${built.asOf}, today ${today})`);
        return null;
    }

    return built;
}

/**
 * USD-based rows -> rates for `base`. rate(base->X) = usdX / usdBase, rate(base->base) = 1.
 * asOf is the oldest rate_date among the quotes that were returned.
 * @returns {{ rates: Object, asOf: string } | null}
 */
function buildRatesFromUsdRows(rows, baseCurrency) {
    const base = String(baseCurrency || 'USD').toUpperCase();
    const usdRates = { USD: 1 };
    let asOf = null;

    (rows || []).forEach((row) => {
        const quote = row && row.quote ? String(row.quote).toUpperCase() : '';
        const rate = parseFloat(row && row.rate);
        const rateDate = toIsoDate(row && row.rate_date);
        if (!quote || quote === 'USD' || !Number.isFinite(rate) || rate <= 0 || !rateDate) {
            return;
        }
        usdRates[quote] = rate;
        if (!asOf || rateDate < asOf) {
            asOf = rateDate;
        }
    });

    if (!asOf || !usdRates[base]) {
        return null;
    }

    const usdBase = usdRates[base];
    const rates = {};
    Object.keys(usdRates).forEach((quote) => {
        rates[quote] = quote === base ? 1 : usdRates[quote] / usdBase;
    });

    return { rates, asOf };
}

/** True when asOf is more than `days` calendar days before `today` (YYYY-MM-DD). */
function isFxAsOfStale(asOf, today, days = FX_STALE_AFTER_DAYS) {
    if (!asOf || !today) {
        return true;
    }
    return asOf < addCalendarDays(today, -days);
}

function torontoToday(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Toronto',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(now);
}

function addCalendarDays(isoDate, days) {
    const parts = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
}

function toIsoDate(value) {
    if (value == null || value === '') {
        return null;
    }
    if (typeof value === 'string') {
        const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
        return match ? match[1] : null;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString().slice(0, 10);
    }
    return null;
}

/**
 * Convert portfolio amounts to a base currency
 */
async function convertPortfolioToBase(amounts, baseCurrency = 'USD') {
    try {
        const baseRates = await getExchangeRates(baseCurrency);
        const convertedAmounts = [];
        let totalInBase = 0;
        
        for (const item of amounts) {
            const { currency, amount, description } = item;
            
            try {
                if (currency.toUpperCase() === baseCurrency.toUpperCase()) {
                    // Same currency, no conversion needed
                    convertedAmounts.push({
                        originalCurrency: currency.toUpperCase(),
                        baseCurrency: baseCurrency.toUpperCase(),
                        originalAmount: amount,
                        convertedAmount: amount,
                        exchangeRate: 1,
                        description: description || `${currency} amount`
                    });
                    totalInBase += amount;
                } else {
                    // Convert to base currency
                    const rate = baseRates[currency.toUpperCase()];
                    if (!rate) {
                        throw new Error(`Exchange rate not available for ${currency}`);
                    }
                    
                    const convertedAmount = amount * rate;
                    convertedAmounts.push({
                        originalCurrency: currency.toUpperCase(),
                        baseCurrency: baseCurrency.toUpperCase(),
                        originalAmount: amount,
                        convertedAmount: parseFloat(convertedAmount.toFixed(4)),
                        exchangeRate: rate,
                        description: description || `${currency} amount`
                    });
                    totalInBase += convertedAmount;
                }
            } catch (error) {
                convertedAmounts.push({
                    originalCurrency: currency.toUpperCase(),
                    baseCurrency: baseCurrency.toUpperCase(),
                    originalAmount: amount,
                    error: error.message,
                    description: description || `${currency} amount`
                });
            }
        }
        
        return {
            baseCurrency: baseCurrency.toUpperCase(),
            convertedAmounts,
            totalInBase: parseFloat(totalInBase.toFixed(4)),
            successful: convertedAmounts.filter(r => !r.error).length,
            failed: convertedAmounts.filter(r => r.error).length,
            timestamp: new Date().toISOString()
        };
        
    } catch (error) {
        console.error('Error converting portfolio to base currency:', error);
        throw error;
    }
}

/**
 * Fetch exchange rates from external API
 */
async function fetchExchangeRates(baseCurrency) {
    for (let attempt = 1; attempt <= config.rateLimiting.maxRetries; attempt++) {
        try {
            // Try primary API first
            const primaryApi = EXCHANGE_RATE_APIS.primary;
            const response = await axios.get(`${primaryApi.baseUrl}/${baseCurrency}`, {
                timeout: primaryApi.timeout,
                headers: {
                    'User-Agent': primaryApi.userAgent
                }
            });
            
            if (response.data && response.data.rates) {
                console.log(`Successfully fetched rates from ${primaryApi.name} (attempt ${attempt})`);
                return response.data.rates;
            }
            
        } catch (error) {
            console.error(`Attempt ${attempt} failed for ${EXCHANGE_RATE_APIS.primary.name}:`, error.message);
            
            // Try fallback API if available
            if (EXCHANGE_RATE_APIS.fallback && attempt === config.rateLimiting.maxRetries) {
                const fallbackApi = EXCHANGE_RATE_APIS.fallback;
                const apiKey = process.env[fallbackApi.apiKeyEnvVar];
                
                if (apiKey) {
                    try {
                        console.log(`Trying ${fallbackApi.name} as fallback...`);
                        const fallbackResponse = await axios.get(`${fallbackApi.baseUrl}?access_key=${apiKey}&base=${baseCurrency}&symbols=${getSupportedCurrencyCodes().join(',')}`, {
                            timeout: fallbackApi.timeout
                        });
                        
                        if (fallbackResponse.data && fallbackResponse.data.success && fallbackResponse.data.rates) {
                            console.log(`Successfully fetched rates from ${fallbackApi.name}`);
                            return fallbackResponse.data.rates;
                        }
                    } catch (fallbackError) {
                        console.error(`${fallbackApi.name} also failed:`, fallbackError.message);
                    }
                }
            }
            
            // If this is a rate limit error and we have retries left, wait and retry
            if (error.response && error.response.status === 429 && attempt < config.rateLimiting.maxRetries) {
                const backoffDelay = config.rateLimiting.exponentialBackoff ? 
                    Math.min(config.rateLimiting.retryDelay * Math.pow(2, attempt - 1), config.rateLimiting.maxBackoffDelay) :
                    config.rateLimiting.retryDelay;
                console.log(`Rate limited, waiting ${backoffDelay}ms before retry...`);
                await delay(backoffDelay);
                continue;
            }
            
            // If we get here, either no retries left or non-retryable error
            if (attempt < config.rateLimiting.maxRetries) {
                await delay(config.rateLimiting.retryDelay);
                continue;
            }
        }
    }
    
    throw new Error('Failed to fetch exchange rates from all available APIs');
}

/**
 * Check if cached rates are still valid
 */
function isCacheValid() {
    return exchangeRateCache.timestamp > 0 && 
           (Date.now() - exchangeRateCache.timestamp) < config.cache.ttl;
}

/**
 * Utility function to add delay
 */
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Create standardized response
 */
function createResponse(statusCode, body) {
    return {
        statusCode,
        headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token",
            "Access-Control-Allow-Methods": "OPTIONS,POST,GET"
        },
        body: JSON.stringify(body)
    };
}

// Export helper functions for testing
module.exports = {
    ...module.exports,
    convertCurrency,
    convertBatch,
    getExchangeRates,
    convertPortfolioToBase,
    fetchExchangeRates,
    isCacheValid,
    buildRatesFromUsdRows,
    isFxAsOfStale,
    torontoToday,
    addCalendarDays
};
