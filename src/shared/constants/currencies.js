/**
 * Shared Currency Constants and Utilities
 * 
 * This module provides centralized currency configuration, metadata, and helper functions
 * that can be used across the portfolio system for consistent currency handling.
 */

// ============================================================================
// SUPPORTED CURRENCIES CONFIGURATION
// ============================================================================

/**
 * Supported currencies with comprehensive metadata
 */
const SUPPORTED_CURRENCIES = {
    USD: {
        code: 'USD',
        symbol: '$',
        name: 'US Dollar',
        fullName: 'United States Dollar',
        country: 'United States',
        region: 'North America',
        precision: 2,
        isBase: true,
        isMajor: true,
        description: 'Base currency for most operations',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    CAD: {
        code: 'CAD',
        symbol: 'C$',
        name: 'Canadian Dollar',
        fullName: 'Canadian Dollar',
        country: 'Canada',
        region: 'North America',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'Canadian currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    INR: {
        code: 'INR',
        symbol: '₹',
        name: 'Indian Rupee',
        fullName: 'Indian Rupee',
        country: 'India',
        region: 'Asia',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'Indian currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    EUR: {
        code: 'EUR',
        symbol: '€',
        name: 'Euro',
        fullName: 'Euro',
        country: 'European Union',
        region: 'Europe',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'European currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: '.',
            decimalSeparator: ',',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    GBP: {
        code: 'GBP',
        symbol: '£',
        name: 'British Pound',
        fullName: 'British Pound Sterling',
        country: 'United Kingdom',
        region: 'Europe',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'UK currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    JPY: {
        code: 'JPY',
        symbol: '¥',
        name: 'Japanese Yen',
        fullName: 'Japanese Yen',
        country: 'Japan',
        region: 'Asia',
        precision: 0,
        isBase: false,
        isMajor: true,
        description: 'Japanese currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 0,
            maxDecimals: 0
        }
    },
    AUD: {
        code: 'AUD',
        symbol: 'A$',
        name: 'Australian Dollar',
        fullName: 'Australian Dollar',
        country: 'Australia',
        region: 'Oceania',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'Australian currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    CHF: {
        code: 'CHF',
        symbol: 'CHF',
        name: 'Swiss Franc',
        fullName: 'Swiss Franc',
        country: 'Switzerland',
        region: 'Europe',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'Swiss currency',
        format: {
            symbolPosition: 'after',
            thousandSeparator: "'",
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    CNY: {
        code: 'CNY',
        symbol: '¥',
        name: 'Chinese Yuan',
        fullName: 'Chinese Yuan Renminbi',
        country: 'China',
        region: 'Asia',
        precision: 2,
        isBase: false,
        isMajor: true,
        description: 'Chinese currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    },
    SGD: {
        code: 'SGD',
        symbol: 'S$',
        name: 'Singapore Dollar',
        fullName: 'Singapore Dollar',
        country: 'Singapore',
        region: 'Asia',
        precision: 2,
        isBase: false,
        isMajor: false,
        description: 'Singapore currency',
        format: {
            symbolPosition: 'before',
            thousandSeparator: ',',
            decimalSeparator: '.',
            minDecimals: 2,
            maxDecimals: 2
        }
    }
};

// ============================================================================
// EXCHANGE RATE API CONFIGURATION
// ============================================================================

/**
 * Exchange rate API configuration
 */
const EXCHANGE_RATE_APIS = {
    primary: {
        name: 'exchangerate-api.com',
        baseUrl: 'https://api.exchangerate-api.com/v4/latest',
        timeout: 10000,
        rateLimit: 1000, // ms between requests
        maxRequestsPerMinute: 60,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        requiresApiKey: false,
        apiKeyEnvVar: null,
        description: 'Free exchange rate API with no rate limits'
    },
    fallback: {
        name: 'fixer.io',
        baseUrl: 'http://data.fixer.io/api/latest',
        timeout: 10000,
        rateLimit: 1000,
        maxRequestsPerMinute: 100,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        requiresApiKey: true,
        apiKeyEnvVar: 'FIXER_API_KEY',
        description: 'Premium exchange rate API with higher limits'
    },
    backup: {
        name: 'currency-api.com',
        baseUrl: 'https://api.currency-api.com/v3/latest',
        timeout: 15000,
        rateLimit: 2000,
        maxRequestsPerMinute: 30,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        requiresApiKey: false,
        apiKeyEnvVar: null,
        description: 'Backup free API with moderate rate limits'
    }
};

// ============================================================================
// CACHE AND RATE LIMITING CONFIGURATION
// ============================================================================

/**
 * Cache configuration for exchange rates
 */
const CACHE_CONFIG = {
    default: {
        ttl: 60 * 60 * 1000, // 1 hour in milliseconds
        maxSize: 100, // maximum number of cached rate sets
        cleanupInterval: 5 * 60 * 1000, // 5 minutes
        enableCompression: false,
        fallbackOnFailure: true
    },
    development: {
        ttl: 5 * 60 * 1000, // 5 minutes for faster testing
        fallbackOnFailure: false
    },
    staging: {
        ttl: 30 * 60 * 1000, // 30 minutes
        fallbackOnFailure: true
    },
    production: {
        ttl: 60 * 60 * 1000, // 1 hour
        fallbackOnFailure: true
    }
};

/**
 * Rate limiting configuration
 */
const RATE_LIMITING_CONFIG = {
    default: {
        maxConcurrentRequests: 5,
        delayBetweenRequests: 1000, // milliseconds
        maxRetries: 3,
        retryDelay: 2000, // milliseconds
        exponentialBackoff: true,
        maxBackoffDelay: 30000 // 30 seconds
    },
    development: {
        delayBetweenRequests: 500, // faster for development
        maxRetries: 1
    },
    production: {
        delayBetweenRequests: 1000,
        maxRetries: 3
    }
};

// ============================================================================
// VALIDATION AND FORMATTING RULES
// ============================================================================

/**
 * Validation rules for currency operations
 */
const VALIDATION_RULES = {
    amounts: {
        maxAmount: 1000000000, // 1 billion
        minAmount: 0.01,
        allowNegativeAmounts: false,
        allowZeroAmounts: false
    },
    batch: {
        maxBatchSize: 100,
        maxTotalAmount: 10000000000 // 10 billion
    },
    currencies: {
        strictValidation: true,
        allowUnknownCurrencies: false,
        caseSensitive: false
    }
};

/**
 * Rounding rules for different currencies
 */
const ROUNDING_RULES = {
    USD: { method: 'round', precision: 2 },
    CAD: { method: 'round', precision: 2 },
    INR: { method: 'round', precision: 2 },
    EUR: { method: 'round', precision: 2 },
    GBP: { method: 'round', precision: 2 },
    JPY: { method: 'round', precision: 0 },
    AUD: { method: 'round', precision: 2 },
    CHF: { method: 'round', precision: 2 },
    CNY: { method: 'round', precision: 2 },
    SGD: { method: 'round', precision: 2 }
};

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Validate if a currency code is supported
 * @param {string} currencyCode - The currency code to validate
 * @returns {boolean} - True if supported, false otherwise
 */
function isValidCurrency(currencyCode) {
    if (!currencyCode || typeof currencyCode !== 'string') {
        return false;
    }
    return currencyCode.toUpperCase() in SUPPORTED_CURRENCIES;
}

/**
 * Get currency metadata by code
 * @param {string} currencyCode - The currency code
 * @returns {Object|null} - Currency metadata or null if not found
 */
function getCurrencyMetadata(currencyCode) {
    if (!isValidCurrency(currencyCode)) {
        return null;
    }
    return SUPPORTED_CURRENCIES[currencyCode.toUpperCase()];
}

/**
 * Get list of all supported currency codes
 * @returns {string[]} - Array of supported currency codes
 */
function getSupportedCurrencyCodes() {
    return Object.keys(SUPPORTED_CURRENCIES);
}

/**
 * Get list of major currencies
 * @returns {string[]} - Array of major currency codes
 */
function getMajorCurrencies() {
    return Object.entries(SUPPORTED_CURRENCIES)
        .filter(([_, currency]) => currency.isMajor)
        .map(([code, _]) => code);
}

/**
 * Get list of base currencies
 * @returns {string[]} - Array of base currency codes
 */
function getBaseCurrencies() {
    return Object.entries(SUPPORTED_CURRENCIES)
        .filter(([_, currency]) => currency.isBase)
        .map(([code, _]) => code);
}

/**
 * Format a currency amount with proper symbol and formatting
 * @param {number} amount - The amount to format
 * @param {string} currencyCode - The currency code
 * @param {Object} options - Formatting options
 * @returns {string} - Formatted currency string
 */
function formatCurrency(amount, currencyCode, options = {}) {
    const currency = getCurrencyMetadata(currencyCode);
    if (!currency) {
        throw new Error(`Unsupported currency: ${currencyCode}`);
    }

    const {
        showSymbol = true,
        showCode = false,
        locale = 'en-US',
        compact = false
    } = options;

    // Apply rounding rules
    const roundedAmount = applyRounding(amount, currencyCode);
    
    // Format the number
    let formattedNumber;
    if (compact && Math.abs(roundedAmount) >= 1000000) {
        formattedNumber = new Intl.NumberFormat(locale, {
            notation: 'compact',
            maximumFractionDigits: 1
        }).format(roundedAmount);
    } else {
        formattedNumber = new Intl.NumberFormat(locale, {
            minimumFractionDigits: currency.format.minDecimals,
            maximumFractionDigits: currency.format.maxDecimals
        }).format(roundedAmount);
    }

    // Build the result
    let result = '';
    
    if (showSymbol && currency.symbol) {
        if (currency.format.symbolPosition === 'before') {
            result += currency.symbol;
        }
    }
    
    result += formattedNumber;
    
    if (showSymbol && currency.symbol && currency.format.symbolPosition === 'after') {
        result += ` ${currency.symbol}`;
    }
    
    if (showCode) {
        result += ` ${currency.code}`;
    }
    
    return result;
}

/**
 * Apply appropriate rounding for a currency
 * @param {number} amount - The amount to round
 * @param {string} currencyCode - The currency code
 * @returns {number} - Rounded amount
 */
function applyRounding(amount, currencyCode) {
    const currency = getCurrencyMetadata(currencyCode);
    if (!currency) {
        throw new Error(`Unsupported currency: ${currencyCode}`);
    }

    const rule = ROUNDING_RULES[currencyCode.toUpperCase()];
    if (!rule) {
        return amount; // No specific rule, return as-is
    }

    const { method, precision } = rule;
    const multiplier = Math.pow(10, precision);

    switch (method) {
        case 'round':
            return Math.round(amount * multiplier) / multiplier;
        case 'floor':
            return Math.floor(amount * multiplier) / multiplier;
        case 'ceil':
            return Math.ceil(amount * multiplier) / multiplier;
        default:
            return amount;
    }
}

/**
 * Validate amount based on currency rules
 * @param {number} amount - The amount to validate
 * @param {string} currencyCode - The currency code
 * @returns {Object} - Validation result with isValid and errors
 */
function validateAmount(amount, currencyCode) {
    const result = {
        isValid: true,
        errors: []
    };

    // Check if amount is a number
    if (typeof amount !== 'number' || isNaN(amount)) {
        result.isValid = false;
        result.errors.push('Amount must be a valid number');
        return result;
    }

    // Check amount limits
    if (amount < VALIDATION_RULES.amounts.minAmount) {
        result.isValid = false;
        result.errors.push(`Amount must be at least ${VALIDATION_RULES.amounts.minAmount}`);
    }

    if (amount > VALIDATION_RULES.amounts.maxAmount) {
        result.isValid = false;
        result.errors.push(`Amount cannot exceed ${VALIDATION_RULES.amounts.maxAmount}`);
    }

    // Check negative amounts
    if (!VALIDATION_RULES.amounts.allowNegativeAmounts && amount < 0) {
        result.isValid = false;
        result.errors.push('Negative amounts are not allowed');
    }

    // Check zero amounts
    if (!VALIDATION_RULES.amounts.allowZeroAmounts && amount === 0) {
        result.isValid = false;
        result.errors.push('Zero amounts are not allowed');
    }

    return result;
}

/**
 * Get environment-specific configuration
 * @param {string} environment - The environment name
 * @returns {Object} - Merged configuration for the environment
 */
function getConfig(environment = process.env.NODE_ENV || 'development') {
    const baseCacheConfig = CACHE_CONFIG.default;
    const baseRateConfig = RATE_LIMITING_CONFIG.default;
    
    const envCacheConfig = CACHE_CONFIG[environment] || {};
    const envRateConfig = RATE_LIMITING_CONFIG[environment] || {};
    
    return {
        cache: { ...baseCacheConfig, ...envCacheConfig },
        rateLimiting: { ...baseRateConfig, ...envRateConfig }
    };
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    // Currency data
    SUPPORTED_CURRENCIES,
    
    // API configuration
    EXCHANGE_RATE_APIS,
    
    // Configuration objects
    CACHE_CONFIG,
    RATE_LIMITING_CONFIG,
    VALIDATION_RULES,
    ROUNDING_RULES,
    
    // Helper functions
    isValidCurrency,
    getCurrencyMetadata,
    getSupportedCurrencyCodes,
    getMajorCurrencies,
    getBaseCurrencies,
    formatCurrency,
    applyRounding,
    validateAmount,
    getConfig
};
