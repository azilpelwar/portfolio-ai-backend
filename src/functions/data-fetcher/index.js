const { requestSummary } = require('../../shared/request-log');
const axios = require('axios');

// Yahoo Finance API endpoints
const YAHOO_FINANCE_BASE = 'https://query1.finance.yahoo.com';
const QUOTE_ENDPOINT = '/v8/finance/chart/';
const QUOTE_SUMMARY_ENDPOINT = '/v7/finance/quote';

// Rate limiting configuration
const RATE_LIMIT_DELAY = 2000; // ms between requests (2 seconds to avoid 429)
const MAX_CONCURRENT_REQUESTS = 1; // one request at a time to be respectful
const MAX_RETRIES = 2; // reduced retries to save time
const RETRY_DELAY = 3000; // ms between retries (3 seconds)

// User-Agent rotation to avoid detection
const USER_AGENTS = [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0'
];

// Function to get a random User-Agent
function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

// Currency symbols for formatting
const CURRENCY_SYMBOLS = {
    USD: '$',
    CAD: 'C$',
    INR: '₹',
    EUR: '€',
    GBP: '£'
};

// Exchange suffixes mapping
const EXCHANGE_SUFFIXES = {
    '.TO': 'TSX',    // Toronto Stock Exchange
    '.NS': 'NSE',    // National Stock Exchange (India)
    '.BO': 'BSE',    // Bombay Stock Exchange
    '.L': 'LSE',     // London Stock Exchange
    '.AS': 'ASX',    // Australian Securities Exchange
    '.PA': 'Euronext Paris',
    '.F': 'Frankfurt'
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
        
        const { stocks, includePerformance = true } = body;
        
        if (!stocks || !Array.isArray(stocks) || stocks.length === 0) {
            return createResponse(400, {
                error: "Missing or invalid stocks array. Expected format: [{symbol: 'AAPL', shares: 10}, {symbol: 'SHOP.TO', shares: 5}]"
            });
        }
        
        // Validate stock objects
        const invalidStocks = stocks.filter(stock => !stock.symbol || typeof stock.shares !== 'number' || stock.shares <= 0);
        if (invalidStocks.length > 0) {
            return createResponse(400, {
                error: "Invalid stock data. Each stock must have 'symbol' and 'shares' (positive number)",
                invalidStocks
            });
        }
        
        // Fetch data for all stocks
        const portfolioData = await fetchPortfolioData(stocks, includePerformance);
        
        return createResponse(200, {
            success: true,
            data: portfolioData,
            timestamp: new Date().toISOString(),
            stocksProcessed: stocks.length
        });
        
    } catch (error) {
        console.error("Error in data fetcher:", error);
        
        return createResponse(500, {
            error: "Failed to fetch portfolio data",
            timestamp: new Date().toISOString()
        });
    }
};

async function fetchPortfolioData(stocks, includePerformance) {
    const holdings = [];
    const totalValue = {};
    const performance = {
        dailyChange: {},
        weeklyChange: {}
    };
    
    // Process stocks in batches to respect rate limits
    const batches = chunkArray(stocks, MAX_CONCURRENT_REQUESTS);
    
    for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        const batchPromises = batch.map(stock => fetchStockData(stock, includePerformance));
        
        const batchResults = await Promise.allSettled(batchPromises);
        
        // Process batch results
        batchResults.forEach((result, index) => {
            if (result.status === 'fulfilled' && result.value) {
                const stockData = result.value;
                holdings.push(stockData);
                
                // Aggregate total values by currency
                const currency = stockData.currency;
                totalValue[currency] = (totalValue[currency] || 0) + stockData.value;
                
                // Aggregate performance metrics
                if (stockData.performance) {
                    if (stockData.performance.dailyChange) {
                        performance.dailyChange[currency] = (performance.dailyChange[currency] || 0) + stockData.performance.dailyChange;
                    }
                    if (stockData.performance.weeklyChange) {
                        performance.weeklyChange[currency] = (performance.weeklyChange[currency] || 0) + stockData.performance.weeklyChange;
                    }
                }
            } else {
                console.error(`Failed to fetch data for stock ${batch[index].symbol}:`, result.reason);
            }
        });
        
        // Rate limiting delay between batches
        if (i < batches.length - 1) {
            await delay(RATE_LIMIT_DELAY);
        }
    }
    
    return {
        holdings,
        totalValue,
        performance,
        lastUpdated: new Date().toISOString(),
        totalHoldings: holdings.length
    };
}

async function fetchStockData(stock, includePerformance) {
    try {
        const { symbol, shares } = stock;
        
        // Fetch current quote data
        const quoteData = await fetchQuoteData(symbol);
        
        if (!quoteData) {
            throw new Error(`No data found for symbol: ${symbol}`);
        }
        
        // Extract basic stock information
        const stockInfo = {
            symbol: symbol,
            shares: shares,
            currentPrice: quoteData.regularMarketPrice,
            currency: quoteData.currency,
            exchange: quoteData.exchange,
            companyName: quoteData.longName || quoteData.shortName,
            value: (quoteData.regularMarketPrice || 0) * shares
        };
        
        // Fetch performance data if requested
        if (includePerformance) {
            const performanceData = await fetchPerformanceData(symbol);
            if (performanceData) {
                stockInfo.performance = performanceData;
            }
        }
        
        return stockInfo;
        
    } catch (error) {
        console.error(`Error fetching data for ${stock.symbol}:`, error);
        throw error;
    }
}

async function fetchQuoteData(symbol) {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            // Try the chart endpoint first as it's more reliable
            const response = await axios.get(`${YAHOO_FINANCE_BASE}${QUOTE_ENDPOINT}${symbol}`, {
                params: {
                    period1: Math.floor(Date.now() / 1000) - 86400, // 1 day ago
                    period2: Math.floor(Date.now() / 1000),
                    interval: '1d',
                    includePrePost: false
                },
                timeout: 10000,
                headers: {
                    'User-Agent': getRandomUserAgent(),
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.5',
                    'Accept-Encoding': 'gzip, deflate',
                    'Connection': 'keep-alive',
                    'Upgrade-Insecure-Requests': '1'
                }
            });
            
            if (response.data && response.data.chart && response.data.chart.result) {
                const result = response.data.chart.result[0];
                if (result && result.meta) {
                    const meta = result.meta;
                    const quotes = result.indicators.quote[0];
                    
                    if (quotes && quotes.close && quotes.close.length > 0) {
                        const currentPrice = quotes.close[quotes.close.length - 1];
                        if (currentPrice !== null && currentPrice !== undefined) {
                            return {
                                symbol: symbol,
                                regularMarketPrice: currentPrice,
                                currency: meta.currency || 'USD',
                                exchange: meta.exchangeName || 'Unknown',
                                longName: meta.symbol || symbol,
                                shortName: meta.symbol || symbol
                            };
                        }
                    }
                }
            }
            
            // Fallback: try the quote summary endpoint
            try {
                const fallbackResponse = await axios.get(`${YAHOO_FINANCE_BASE}${QUOTE_SUMMARY_ENDPOINT}`, {
                    params: {
                        symbols: symbol,
                        fields: 'symbol,regularMarketPrice,currency,exchange,longName,shortName,regularMarketTime'
                    },
                    timeout: 10000,
                    headers: {
                        'User-Agent': getRandomUserAgent(),
                        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                        'Accept-Language': 'en-US,en;q=0.5',
                        'Accept-Encoding': 'gzip, deflate',
                        'Connection': 'keep-alive'
                    }
                });
                
                if (fallbackResponse.data && fallbackResponse.data.quoteResponse && fallbackResponse.data.quoteResponse.result) {
                    const result = fallbackResponse.data.quoteResponse.result[0];
                    if (result && result.regularMarketPrice) {
                        return result;
                    }
                }
            } catch (fallbackError) {
                console.log(`Fallback API call failed for ${symbol}:`, fallbackError.message);
            }
            
            // If we get here, the attempt failed
            if (attempt < MAX_RETRIES) {
                console.log(`Attempt ${attempt} failed for ${symbol}, retrying in ${RETRY_DELAY}ms...`);
                await delay(RETRY_DELAY);
                continue;
            }
            
            return null;
            
        } catch (error) {
            console.error(`Error fetching quote for ${symbol} (attempt ${attempt}):`, error.message);
            if (error.response) {
                console.error(`Response status: ${error.response.status}, Response data:`, error.response.data);
            }
            
            // If this is a rate limit error and we have retries left, wait and retry
            if (error.response && error.response.status === 429 && attempt < MAX_RETRIES) {
                console.log(`Rate limited for ${symbol}, waiting ${RETRY_DELAY * 2}ms before retry...`);
                await delay(RETRY_DELAY * 2);
                continue;
            }
            
            // If we get here, either no retries left or non-retryable error
            if (attempt < MAX_RETRIES) {
                await delay(RETRY_DELAY);
                continue;
            }
            
            return null;
        }
    }
    
    return null;
}

async function fetchPerformanceData(symbol) {
    try {
        const now = Math.floor(Date.now() / 1000);
        const oneDayAgo = now - (24 * 60 * 60);
        const oneWeekAgo = now - (7 * 24 * 60 * 60);
        
        const response = await axios.get(`${YAHOO_FINANCE_BASE}${QUOTE_ENDPOINT}${symbol}`, {
            params: {
                period1: oneWeekAgo,
                period2: now,
                interval: '1d',
                includePrePost: false
            },
            timeout: 10000,
            headers: {
                'User-Agent': getRandomUserAgent(),
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5',
                'Accept-Encoding': 'gzip, deflate',
                'Connection': 'keep-alive'
            }
        });
        
        if (response.data && response.data.chart && response.data.chart.result) {
            const result = response.data.chart.result[0];
            const timestamps = result.timestamp;
            const quotes = result.indicators.quote[0];
            
            if (timestamps && quotes && quotes.close) {
                const closes = quotes.close.filter(price => price !== null);
                if (closes.length >= 2) {
                    const currentPrice = closes[closes.length - 1];
                    const previousDayPrice = closes[closes.length - 2];
                    const weekAgoPrice = closes[0];
                    
                    const dailyChange = currentPrice - previousDayPrice;
                    const weeklyChange = currentPrice - weekAgoPrice;
                    
                    return {
                        dailyChange,
                        weeklyChange,
                        dailyChangePercent: (dailyChange / previousDayPrice) * 100,
                        weeklyChangePercent: (weeklyChange / weekAgoPrice) * 100
                    };
                }
            }
        }
        
        return null;
        
    } catch (error) {
        console.error(`Error fetching performance for ${symbol}:`, error.message);
        if (error.response) {
            console.error(`Response status: ${error.response.status}, Response data:`, error.response.data);
        }
        return null;
    }
}

function chunkArray(array, size) {
    const chunks = [];
    for (let i = 0; i < array.length; i += size) {
        chunks.push(array.slice(i, i + size));
    }
    return chunks;
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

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
