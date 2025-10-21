// Configuration file for the Currency Converter Lambda function

module.exports = {
    // Exchange Rate API Configuration
    apis: {
        primary: {
            name: 'exchangerate-api.com',
            baseUrl: 'https://api.exchangerate-api.com/v4/latest',
            timeout: 10000,
            rateLimit: 1000, // ms between requests
            userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
        },
        fallback: {
            name: 'fixer.io',
            baseUrl: 'http://data.fixer.io/api/latest',
            timeout: 10000,
            rateLimit: 1000,
            requiresApiKey: true,
            apiKeyEnvVar: 'FIXER_API_KEY'
        }
    },
    
    // Supported Currencies Configuration
    currencies: {
        USD: {
            symbol: '$',
            name: 'US Dollar',
            precision: 2,
            isBase: true,
            description: 'Base currency for most operations'
        },
        CAD: {
            symbol: 'C$',
            name: 'Canadian Dollar',
            precision: 2,
            isBase: false,
            description: 'Canadian currency'
        },
        INR: {
            symbol: '₹',
            name: 'Indian Rupee',
            precision: 2,
            isBase: false,
            description: 'Indian currency'
        },
        EUR: {
            symbol: '€',
            name: 'Euro',
            precision: 2,
            isBase: false,
            description: 'European currency'
        },
        GBP: {
            symbol: '£',
            name: 'British Pound',
            precision: 2,
            isBase: false,
            description: 'UK currency'
        },
        JPY: {
            symbol: '¥',
            name: 'Japanese Yen',
            precision: 0,
            isBase: false,
            description: 'Japanese currency'
        },
        AUD: {
            symbol: 'A$',
            name: 'Australian Dollar',
            precision: 2,
            isBase: false,
            description: 'Australian currency'
        },
        CHF: {
            symbol: 'CHF',
            name: 'Swiss Franc',
            precision: 2,
            isBase: false,
            description: 'Swiss currency'
        }
    },
    
    // Caching Configuration
    cache: {
        ttl: 60 * 60 * 1000, // 1 hour in milliseconds
        maxSize: 100, // maximum number of cached rate sets
        cleanupInterval: 5 * 60 * 1000, // 5 minutes
        enableCompression: false,
        fallbackOnFailure: true
    },
    
    // Rate Limiting Configuration
    rateLimiting: {
        maxConcurrentRequests: 5,
        delayBetweenRequests: 1000, // milliseconds
        maxRetries: 3,
        retryDelay: 2000, // milliseconds
        exponentialBackoff: true,
        maxBackoffDelay: 30000 // 30 seconds
    },
    
    // Validation Configuration
    validation: {
        maxAmount: 1000000000, // 1 billion
        minAmount: 0.01,
        maxBatchSize: 100,
        allowNegativeAmounts: false,
        strictCurrencyValidation: true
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
            'ECONNREFUSED',
            'ECONNABORTED'
        ],
        nonRetryableErrors: [
            'ENOTSUP',
            'EINVAL',
            'EACCES'
        ]
    },
    
    // Performance Configuration
    performance: {
        enableMetrics: true,
        logRequestDetails: true,
        logResponseTimes: true,
        enableProfiling: false,
        maxExecutionTime: 25000 // 25 seconds
    },
    
    // Monitoring and Logging
    monitoring: {
        enableCloudWatchMetrics: true,
        logConversionSuccess: true,
        logConversionFailure: true,
        logCacheHits: true,
        logCacheMisses: true,
        logApiCalls: true
    },
    
    // Environment-specific overrides
    environments: {
        development: {
            cache: {
                ttl: 5 * 60 * 1000, // 5 minutes for faster testing
                fallbackOnFailure: false
            },
            rateLimiting: {
                delayBetweenRequests: 500, // faster for development
                maxRetries: 1
            },
            errorHandling: {
                logLevel: 'debug',
                includeStackTraces: true
            },
            monitoring: {
                enableProfiling: true
            }
        },
        staging: {
            cache: {
                ttl: 30 * 60 * 1000, // 30 minutes
                fallbackOnFailure: true
            },
            rateLimiting: {
                delayBetweenRequests: 1000,
                maxRetries: 2
            },
            errorHandling: {
                logLevel: 'info',
                includeStackTraces: false
            }
        },
        production: {
            cache: {
                ttl: 60 * 60 * 1000, // 1 hour
                fallbackOnFailure: true
            },
            rateLimiting: {
                delayBetweenRequests: 1000,
                maxRetries: 3
            },
            errorHandling: {
                logLevel: 'warn',
                includeStackTraces: false
            },
            monitoring: {
                enableCloudWatchMetrics: true,
                logConversionSuccess: false, // reduce logging in production
                logCacheHits: false
            }
        }
    },
    
    // Feature Flags
    features: {
        enableHistoricalRates: false,
        enableRateAlerts: false,
        enableWebSocketUpdates: false,
        enableAdvancedAnalytics: false,
        enableMultiSourceValidation: false
    },
    
    // API Response Format Configuration
    responseFormat: {
        includeMetadata: true,
        includeCacheInfo: true,
        includeTimestamps: true,
        includeExchangeRates: false, // for single conversions
        precision: 4, // decimal places for converted amounts
        formatNumbers: true, // use locale formatting
        includeCurrencySymbols: false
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

// Helper function to get currency configuration
function getCurrencyConfig(currencyCode) {
    const config = module.exports;
    return config.currencies[currencyCode.toUpperCase()] || null;
}

// Helper function to validate currency code
function isValidCurrency(currencyCode) {
    const config = module.exports;
    return currencyCode && config.currencies[currencyCode.toUpperCase()];
}

// Helper function to get supported currencies list
function getSupportedCurrencies() {
    const config = module.exports;
    return Object.keys(config.currencies);
}

// Helper function to get base currencies
function getBaseCurrencies() {
    const config = module.exports;
    return Object.entries(config.currencies)
        .filter(([_, currency]) => currency.isBase)
        .map(([code, _]) => code);
}

// Export helper functions
module.exports.getConfig = getConfig;
module.exports.deepMerge = deepMerge;
module.exports.getCurrencyConfig = getCurrencyConfig;
module.exports.isValidCurrency = isValidCurrency;
module.exports.getSupportedCurrencies = getSupportedCurrencies;
module.exports.getBaseCurrencies = getBaseCurrencies;
