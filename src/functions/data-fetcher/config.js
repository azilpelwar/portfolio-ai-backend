// Configuration file for the Data Fetcher Lambda function

module.exports = {
    // Yahoo Finance API Configuration
    yahooFinance: {
        baseUrl: 'https://query1.finance.yahoo.com',
        quoteEndpoint: '/v8/finance/chart/',
        quoteSummaryEndpoint: '/v7/finance/quote',
        timeout: 10000, // 10 seconds
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    },
    
    // Rate Limiting Configuration
    rateLimiting: {
        maxConcurrentRequests: 5,
        delayBetweenBatches: 100, // milliseconds
        maxRetries: 3,
        retryDelay: 1000 // milliseconds
    },
    
    // Performance Data Configuration
    performance: {
        defaultIncludePerformance: true,
        maxDaysForWeeklyData: 7,
        minDataPointsForPerformance: 2
    },
    
    // Supported Exchanges and Currencies
    exchanges: {
        '.TO': 'TSX',      // Toronto Stock Exchange
        '.NS': 'NSE',      // National Stock Exchange (India)
        '.BO': 'BSE',      // Bombay Stock Exchange
        '.L': 'LSE',       // London Stock Exchange
        '.AS': 'ASX',      // Australian Securities Exchange
        '.PA': 'Euronext Paris',
        '.F': 'Frankfurt Stock Exchange',
        '.SW': 'Swiss Exchange',
        '.MI': 'Borsa Italiana',
        '.VI': 'Vienna Stock Exchange'
    },
    
    currencies: {
        USD: {
            symbol: '$',
            name: 'US Dollar',
            precision: 2
        },
        CAD: {
            symbol: 'C$',
            name: 'Canadian Dollar',
            precision: 2
        },
        INR: {
            symbol: '₹',
            name: 'Indian Rupee',
            precision: 2
        },
        EUR: {
            symbol: '€',
            name: 'Euro',
            precision: 2
        },
        GBP: {
            symbol: '£',
            name: 'British Pound',
            precision: 2
        },
        CHF: {
            symbol: 'CHF',
            name: 'Swiss Franc',
            precision: 2
        },
        AUD: {
            symbol: 'A$',
            name: 'Australian Dollar',
            precision: 2
        },
        JPY: {
            symbol: '¥',
            name: 'Japanese Yen',
            precision: 0
        }
    },
    
    // Error Handling Configuration
    errorHandling: {
        logLevel: 'info', // 'debug', 'info', 'warn', 'error'
        includeStackTraces: false,
        maxErrorDetailsLength: 200,
        retryableErrors: [
            'ECONNRESET',
            'ETIMEDOUT',
            'ENOTFOUND',
            'ECONNREFUSED'
        ]
    },
    
    // Validation Configuration
    validation: {
        maxStocksPerRequest: 100,
        minShares: 0.01,
        maxShares: 1000000,
        allowedSymbolCharacters: /^[A-Z0-9.]+$/,
        maxSymbolLength: 20
    },
    
    // Caching Configuration (for future implementation)
    caching: {
        enabled: false,
        ttl: 300, // 5 minutes in seconds
        maxCacheSize: 1000
    },
    
    // Monitoring and Logging
    monitoring: {
        enableMetrics: true,
        logRequestDetails: true,
        logPerformanceData: true,
        logErrorDetails: true
    },
    
    // Environment-specific overrides
    environments: {
        development: {
            rateLimiting: {
                maxConcurrentRequests: 3,
                delayBetweenBatches: 200
            },
            errorHandling: {
                logLevel: 'debug',
                includeStackTraces: true
            }
        },
        production: {
            rateLimiting: {
                maxConcurrentRequests: 10,
                delayBetweenBatches: 50
            },
            errorHandling: {
                logLevel: 'warn',
                includeStackTraces: false
            }
        }
    }
};

// Helper function to get environment-specific configuration
function getConfig(environment = process.env.NODE_ENV || 'development') {
    const baseConfig = module.exports;
    const envConfig = baseConfig.environments[environment] || {};
    
    // Deep merge configurations
    return deepMerge(baseConfig, envConfig);
}

// Deep merge utility function
function deepMerge(target, source) {
    const result = { ...target };
    
    for (const key in source) {
        if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
            result[key] = deepMerge(target[key] || {}, source[key]);
        } else {
            result[key] = source[key];
        }
    }
    
    return result;
}

// Export the helper function
module.exports.getConfig = getConfig;
module.exports.deepMerge = deepMerge;
