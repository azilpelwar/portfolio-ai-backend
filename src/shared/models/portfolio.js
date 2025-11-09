/**
 * Portfolio Data Model
 * 
 * This module provides helper functions and portfolio analysis utilities
 * for managing portfolio holdings and performing portfolio analysis.
 */

// ============================================================================
// HOLDING SCHEMA
// ============================================================================

/**
 * Portfolio holding item structure
 * 
 * This schema represents the structure of holding data as it appears
 * in the PostgreSQL database and API responses.
 * 
 * Database fields (snake_case) are transformed to camelCase in API responses.
 */
const HOLDING_SCHEMA = {
    // Primary Keys
    id: 'Number',               // Primary key (database)
    userId: 'String',           // User identifier (user_id in DB)
    portfolioId: 'Number',      // Portfolio identifier (portfolio_id in DB, optional)
    
    // Stock Information
    symbol: 'String',           // Stock symbol (e.g., "AAPL", "SHOP.TO")
    companyName: 'String',       // Company name (company_name in DB, optional)
    shares: 'Number',           // Number of shares (DECIMAL in DB)
    
    // Pricing
    averagePrice: 'Number',      // Average purchase price per share (average_price in DB)
    currentPrice: 'Number',      // Current market price (current_price in DB, optional)
    currency: 'String',         // Currency code (USD, CAD, INR, etc.)
    
    // Transaction Details
    purchaseDate: 'String',     // ISO date string of purchase (purchase_date in DB)
    
    // Broker Information
    brokerSource: 'String',     // Broker source identifier (broker_source in DB, e.g., 'manual', 'kite', 'questrade')
    brokerAccountId: 'String',  // Broker account identifier (broker_account_id in DB, optional)
    instrumentToken: 'String',  // Broker instrument token (instrument_token in DB, optional)
    isin: 'String',            // ISIN identifier (isin in DB, optional)
    exchange: 'String',         // Exchange name (exchange in DB, optional)
    product: 'String',          // Product type (product in DB, optional)
    
    // Calculated Fields (stored in database)
    totalInvested: 'Number',     // Total amount invested (total_invested in DB) = shares * average_price
    currentValue: 'Number',      // Current value (current_value in DB) = shares * current_price
    pnl: 'Number',              // Profit and Loss (pnl in DB) = current_value - total_invested
    dayChange: 'Number',        // Day change amount (day_change in DB, optional)
    dayChangePercent: 'Number',  // Day change percentage (day_change_percent in DB, optional)
    
    // Metadata
    notes: 'String',            // User notes (notes in DB, optional)
    tags: 'Array<String>',     // User-defined tags (tags in DB as TEXT[], optional)
    createdAt: 'String',        // ISO timestamp of record creation (created_at in DB)
    updatedAt: 'String'         // ISO timestamp of last update (updated_at in DB)
};

// ============================================================================
// HELPER FUNCTIONS FOR HOLDING KEY MANAGEMENT
// ============================================================================

/**
 * Generate a holding key from symbol and timestamp
 * @param {string} symbol - Stock symbol
 * @param {string|Date} timestamp - Purchase timestamp
 * @returns {string} - Holding key in format "SYMBOL#TIMESTAMP"
 */
function generateHoldingKey(symbol, timestamp) {
    if (!symbol || !timestamp) {
        throw new Error('Symbol and timestamp are required');
    }
    
    const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
    const isoString = date.toISOString();
    
    return `${symbol.toUpperCase()}#${isoString}`;
}

/**
 * Parse a holding key into its components
 * @param {string} holdingKey - Holding key in format "SYMBOL#TIMESTAMP"
 * @returns {Object} - Parsed components { symbol, timestamp, date }
 */
function parseHoldingKey(holdingKey) {
    if (!holdingKey || typeof holdingKey !== 'string') {
        throw new Error('Invalid holding key');
    }
    
    const parts = holdingKey.split('#');
    if (parts.length !== 2) {
        throw new Error('Invalid holding key format. Expected "SYMBOL#TIMESTAMP"');
    }
    
    const [symbol, timestamp] = parts;
    
    if (!symbol || !timestamp) {
        throw new Error('Symbol and timestamp cannot be empty');
    }
    
    try {
        const date = new Date(timestamp);
        if (isNaN(date.getTime())) {
            throw new Error('Invalid timestamp format');
        }
        
        return {
            symbol: symbol.toUpperCase(),
            timestamp: timestamp,
            date: date
        };
    } catch (error) {
        throw new Error(`Invalid timestamp: ${error.message}`);
    }
}

/**
 * Validate holding data structure
 * @param {Object} holdingData - Holding data to validate
 * @returns {Object} - Validation result { isValid, errors }
 */
function validateHoldingData(holdingData) {
    const errors = [];
    
    // Required fields (using API field names)
    const requiredFields = ['symbol', 'shares', 'averagePrice', 'currency'];
    requiredFields.forEach(field => {
        if (holdingData[field] === undefined || holdingData[field] === null) {
            errors.push(`Missing required field: ${field}`);
        }
    });
    
    // Data type validation
    if (holdingData.shares !== undefined && (typeof holdingData.shares !== 'number' || holdingData.shares <= 0)) {
        errors.push('Shares must be a positive number');
    }
    
    if (holdingData.averagePrice !== undefined && (typeof holdingData.averagePrice !== 'number' || holdingData.averagePrice <= 0)) {
        errors.push('Average price must be a positive number');
    }
    
    if (holdingData.currentPrice !== undefined && holdingData.currentPrice !== null && (typeof holdingData.currentPrice !== 'number' || holdingData.currentPrice < 0)) {
        errors.push('Current price must be a non-negative number');
    }
    
    // Date validation
    if (holdingData.purchaseDate) {
        try {
            const date = new Date(holdingData.purchaseDate);
            if (isNaN(date.getTime())) {
                errors.push('Invalid purchase date format');
            }
        } catch (error) {
            errors.push('Invalid purchase date format');
        }
    }
    
    return {
        isValid: errors.length === 0,
        errors
    };
}

// ============================================================================
// PORTFOLIO ANALYSIS AND TRANSFORMATIONS
// ============================================================================

/**
 * Convert holdings array to portfolio summary by currency
 * @param {Array} holdings - Array of holding items
 * @returns {Object} - Portfolio summary grouped by currency
 */
function createPortfolioSummary(holdings) {
    if (!Array.isArray(holdings)) {
        throw new Error('Holdings must be an array');
    }
    
    const summary = {
        totalHoldings: holdings.length,
        currencies: {},
        symbols: {},
        totalValue: 0,
        totalInvested: 0,
        totalPnl: 0,
        lastUpdated: new Date().toISOString()
    };
    
    holdings.forEach(holding => {
        const currency = holding.currency;
        const symbol = holding.symbol;
        
        // Support both old and new field names for backward compatibility
        const totalInvested = holding.totalInvested || holding.totalCost || 0;
        const currentValue = holding.currentValue || 0;
        const pnl = holding.pnl !== undefined ? holding.pnl : (holding.unrealizedGainLoss !== undefined ? holding.unrealizedGainLoss : (currentValue - totalInvested));
        
        // Initialize currency group if not exists
        if (!summary.currencies[currency]) {
            summary.currencies[currency] = {
                holdings: [],
                totalShares: 0,
                totalInvested: 0,
                totalValue: 0,
                pnl: 0,
                averagePurchasePrice: 0
            };
        }
        
        // Initialize symbol group if not exists
        if (!summary.symbols[symbol]) {
            summary.symbols[symbol] = {
                holdings: [],
                totalShares: 0,
                totalInvested: 0,
                totalValue: 0,
                pnl: 0,
                averagePurchasePrice: 0,
                currency: holding.currency
            };
        }
        
        // Add to currency group
        summary.currencies[currency].holdings.push(holding);
        summary.currencies[currency].totalShares += holding.shares || 0;
        summary.currencies[currency].totalInvested += totalInvested;
        summary.currencies[currency].totalValue += currentValue;
        summary.currencies[currency].pnl += pnl;
        
        // Add to symbol group
        summary.symbols[symbol].holdings.push(holding);
        summary.symbols[symbol].totalShares += holding.shares || 0;
        summary.symbols[symbol].totalInvested += totalInvested;
        summary.symbols[symbol].totalValue += currentValue;
        summary.symbols[symbol].pnl += pnl;
        
        // Update totals
        summary.totalInvested += totalInvested;
        summary.totalValue += currentValue;
        summary.totalPnl += pnl;
    });
    
    // Calculate averages and percentages
    Object.values(summary.currencies).forEach(currency => {
        currency.averagePurchasePrice = currency.totalShares > 0 ? 
            currency.totalInvested / currency.totalShares : 0;
        currency.gainLossPercentage = currency.totalInvested > 0 ? 
            (currency.pnl / currency.totalInvested) * 100 : 0;
    });
    
    Object.values(summary.symbols).forEach(symbol => {
        symbol.averagePurchasePrice = symbol.totalShares > 0 ? 
            symbol.totalInvested / symbol.totalShares : 0;
        symbol.gainLossPercentage = symbol.totalInvested > 0 ? 
            (symbol.pnl / symbol.totalInvested) * 100 : 0;
    });
    
    // Calculate overall portfolio performance
    summary.overallGainLossPercentage = summary.totalInvested > 0 ? 
        (summary.totalPnl / summary.totalInvested) * 100 : 0;
    
    return summary;
}

/**
 * Group multiple purchases of the same symbol
 * @param {Array} holdings - Array of holding items
 * @returns {Array} - Grouped holdings by symbol
 */
function groupHoldingsBySymbol(holdings) {
    if (!Array.isArray(holdings)) {
        throw new Error('Holdings must be an array');
    }
    
    const grouped = {};
    
    holdings.forEach(holding => {
        const symbol = holding.symbol;
        
        if (!grouped[symbol]) {
            grouped[symbol] = {
                symbol,
                currency: holding.currency,
                totalShares: 0,
                totalInvested: 0,
                totalValue: 0,
                pnl: 0,
                averagePurchasePrice: 0,
                holdings: [],
                purchaseDates: []
            };
        }
        
        // Support both old and new field names for backward compatibility
        const totalInvested = holding.totalInvested || holding.totalCost || 0;
        const currentValue = holding.currentValue || 0;
        const pnl = holding.pnl !== undefined ? holding.pnl : (holding.unrealizedGainLoss !== undefined ? holding.unrealizedGainLoss : (currentValue - totalInvested));
        
        grouped[symbol].holdings.push(holding);
        grouped[symbol].totalShares += holding.shares || 0;
        grouped[symbol].totalInvested += totalInvested;
        grouped[symbol].totalValue += currentValue;
        grouped[symbol].pnl += pnl;
        if (holding.purchaseDate) {
            grouped[symbol].purchaseDates.push(holding.purchaseDate);
        }
    });
    
    // Calculate averages and convert to array
    return Object.values(grouped).map(group => {
        group.averagePurchasePrice = group.totalShares > 0 ? 
            group.totalInvested / group.totalShares : 0;
        group.gainLossPercentage = group.totalInvested > 0 ? 
            (group.pnl / group.totalInvested) * 100 : 0;
        group.purchaseDates.sort(); // Sort dates chronologically
        
        return group;
    });
}

/**
 * Calculate portfolio performance metrics
 * @param {Array} holdings - Array of holding items
 * @returns {Object} - Performance metrics
 */
function calculatePortfolioPerformance(holdings) {
    if (!Array.isArray(holdings) || holdings.length === 0) {
        return {
            totalReturn: 0,
            totalReturnPercentage: 0,
            bestPerformer: null,
            worstPerformer: null,
            currencyBreakdown: {},
            riskMetrics: {
                totalHoldings: 0,
                diversifiedSymbols: 0,
                diversifiedCurrencies: 0
            }
        };
    }
    
    const performance = {
        totalReturn: 0,
        totalReturnPercentage: 0,
        bestPerformer: null,
        worstPerformer: null,
        currencyBreakdown: {},
        riskMetrics: {
            totalHoldings: holdings.length,
            diversifiedSymbols: new Set(holdings.map(h => h.symbol)).size,
            diversifiedCurrencies: new Set(holdings.map(h => h.currency)).size
        }
    };
    
    // Calculate total return (support both old and new field names)
    const totalInvested = holdings.reduce((sum, h) => sum + (h.totalInvested || h.totalCost || 0), 0);
    const totalValue = holdings.reduce((sum, h) => sum + (h.currentValue || 0), 0);
    performance.totalReturn = totalValue - totalInvested;
    performance.totalReturnPercentage = totalInvested > 0 ? 
        (performance.totalReturn / totalInvested) * 100 : 0;
    
    // Find best and worst performers
    const symbolPerformance = groupHoldingsBySymbol(holdings);
    if (symbolPerformance.length > 0) {
        symbolPerformance.sort((a, b) => b.gainLossPercentage - a.gainLossPercentage);
        performance.bestPerformer = symbolPerformance[0];
        performance.worstPerformer = symbolPerformance[symbolPerformance.length - 1];
    }
    
    // Currency breakdown
    const currencyGroups = createPortfolioSummary(holdings).currencies;
    performance.currencyBreakdown = Object.entries(currencyGroups).map(([currency, data]) => ({
        currency,
        totalValue: data.totalValue,
        totalInvested: data.totalInvested,
        pnl: data.pnl,
        gainLossPercentage: data.gainLossPercentage,
        percentageOfPortfolio: totalValue > 0 ? (data.totalValue / totalValue) * 100 : 0
    }));
    
    return performance;
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    // Schema
    HOLDING_SCHEMA,
    
    // Helper functions
    generateHoldingKey,
    parseHoldingKey,
    validateHoldingData,
    
    // Portfolio analysis
    createPortfolioSummary,
    groupHoldingsBySymbol,
    calculatePortfolioPerformance
};
