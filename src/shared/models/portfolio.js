/**
 * Portfolio Data Model
 * 
 * This module provides the data model, DynamoDB schema, and helper functions
 * for managing portfolio holdings and performing portfolio analysis.
 */

const AWS = require('aws-sdk');

// DynamoDB client configuration
const dynamodb = new AWS.DynamoDB.DocumentClient({
    region: process.env.AWS_REGION || 'us-east-1'
});

// Table configuration
const TABLE_CONFIG = {
    name: `portfolio-${process.env.STAGE || 'dev'}-portfolios`,
    partitionKey: 'userId',
    sortKey: 'holdingKey'
};

// ============================================================================
// DYNAMODB SCHEMA AND STRUCTURE
// ============================================================================

/**
 * Portfolio holding item structure
 * 
 * Partition Key: userId (String) - Unique identifier for the user
 * Sort Key: holdingKey (String) - Format: "SYMBOL#TIMESTAMP"
 * 
 * Example holdingKey: "AAPL#2025-01-15T10:30:00.000Z"
 */
const HOLDING_SCHEMA = {
    // Primary Keys
    userId: 'String',           // Partition key - user identifier
    holdingKey: 'String',       // Sort key - "SYMBOL#TIMESTAMP"
    
    // Stock Information
    symbol: 'String',           // Stock symbol (e.g., "AAPL", "SHOP.TO")
    shares: 'Number',           // Number of shares
    purchasePrice: 'Number',    // Price per share at purchase
    currentPrice: 'Number',     // Current market price
    currency: 'String',         // Currency code (USD, CAD, INR, etc.)
    
    // Transaction Details
    purchaseDate: 'String',     // ISO date string of purchase
    timestamp: 'String',        // ISO timestamp of record creation
    
    // Broker and Account Information
    broker: 'String',           // Broker name/identifier
    accountId: 'String',        // Account identifier (optional)
    
    // Calculated Fields
    totalCost: 'Number',        // shares * purchasePrice
    currentValue: 'Number',     // shares * currentPrice
    unrealizedGainLoss: 'Number', // currentValue - totalCost
    gainLossPercentage: 'Number', // (unrealizedGainLoss / totalCost) * 100
    
    // Metadata
    notes: 'String',            // User notes (optional)
    tags: 'List<String>',       // User-defined tags (optional)
    lastUpdated: 'String'       // ISO timestamp of last update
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
    
    // Required fields
    const requiredFields = ['symbol', 'shares', 'purchasePrice', 'currency', 'purchaseDate', 'broker'];
    requiredFields.forEach(field => {
        if (!holdingData[field]) {
            errors.push(`Missing required field: ${field}`);
        }
    });
    
    // Data type validation
    if (holdingData.shares && (typeof holdingData.shares !== 'number' || holdingData.shares <= 0)) {
        errors.push('Shares must be a positive number');
    }
    
    if (holdingData.purchasePrice && (typeof holdingData.purchasePrice !== 'number' || holdingData.purchasePrice <= 0)) {
        errors.push('Purchase price must be a positive number');
    }
    
    if (holdingData.currentPrice && (typeof holdingData.currentPrice !== 'number' || holdingData.currentPrice < 0)) {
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
// CRUD OPERATIONS
// ============================================================================

/**
 * Save a new holding to the portfolio
 * @param {string} userId - User identifier
 * @param {string} symbol - Stock symbol
 * @param {string|Date} timestamp - Purchase timestamp
 * @param {Object} holdingData - Holding data
 * @returns {Promise<Object>} - Saved holding item
 */
async function saveHolding(userId, symbol, timestamp, holdingData) {
    try {
        // Validate inputs
        if (!userId || !symbol || !timestamp) {
            throw new Error('UserId, symbol, and timestamp are required');
        }
        
        // Validate holding data
        const validation = validateHoldingData(holdingData);
        if (!validation.isValid) {
            throw new Error(`Invalid holding data: ${validation.errors.join(', ')}`);
        }
        
        // Generate holding key
        const holdingKey = generateHoldingKey(symbol, timestamp);
        
        // Prepare item for DynamoDB
        const now = new Date().toISOString();
        const purchaseDate = holdingData.purchaseDate instanceof Date ? 
            holdingData.purchaseDate.toISOString() : holdingData.purchaseDate;
        
        const item = {
            userId,
            holdingKey,
            symbol: symbol.toUpperCase(),
            shares: holdingData.shares,
            purchasePrice: holdingData.purchasePrice,
            currentPrice: holdingData.currentPrice || holdingData.purchasePrice,
            currency: holdingData.currency.toUpperCase(),
            purchaseDate,
            timestamp: now,
            broker: holdingData.broker,
            accountId: holdingData.accountId || null,
            notes: holdingData.notes || null,
            tags: holdingData.tags || [],
            lastUpdated: now
        };
        
        // Calculate derived fields
        item.totalCost = item.shares * item.purchasePrice;
        item.currentValue = item.shares * item.currentPrice;
        item.unrealizedGainLoss = item.currentValue - item.totalCost;
        item.gainLossPercentage = item.totalCost > 0 ? 
            (item.unrealizedGainLoss / item.totalCost) * 100 : 0;
        
        // Save to DynamoDB
        const params = {
            TableName: TABLE_CONFIG.name,
            Item: item,
            ConditionExpression: 'attribute_not_exists(holdingKey)',
            ReturnValues: 'ALL_OLD'
        };
        
        const result = await dynamodb.put(params).promise();
        
        console.log(`Holding saved successfully: ${holdingKey} for user ${userId}`);
        return item;
        
    } catch (error) {
        if (error.code === 'ConditionalCheckFailedException') {
            throw new Error(`Holding already exists: ${symbol} at ${timestamp}`);
        }
        console.error('Error saving holding:', error);
        throw error;
    }
}

/**
 * Get all holdings for a user
 * @param {string} userId - User identifier
 * @returns {Promise<Array>} - Array of holding items
 */
async function getUserPortfolio(userId) {
    try {
        if (!userId) {
            throw new Error('UserId is required');
        }
        
        const params = {
            TableName: TABLE_CONFIG.name,
            KeyConditionExpression: 'userId = :userId',
            ExpressionAttributeValues: {
                ':userId': userId
            }
        };
        
        const result = await dynamodb.query(params).promise();
        
        console.log(`Retrieved ${result.Items.length} holdings for user ${userId}`);
        return result.Items;
        
    } catch (error) {
        console.error('Error retrieving user portfolio:', error);
        throw error;
    }
}

/**
 * Update the current price of a holding
 * @param {string} userId - User identifier
 * @param {string} holdingKey - Holding key
 * @param {number} newPrice - New current price
 * @returns {Promise<Object>} - Updated holding item
 */
async function updateHoldingPrice(userId, holdingKey, newPrice) {
    try {
        if (!userId || !holdingKey || newPrice === undefined) {
            throw new Error('UserId, holdingKey, and newPrice are required');
        }
        
        if (typeof newPrice !== 'number' || newPrice < 0) {
            throw new Error('New price must be a non-negative number');
        }
        
        // Get current holding
        const currentHolding = await getHolding(userId, holdingKey);
        if (!currentHolding) {
            throw new Error('Holding not found');
        }
        
        // Calculate updated values
        const currentValue = currentHolding.shares * newPrice;
        const unrealizedGainLoss = currentValue - currentHolding.totalCost;
        const gainLossPercentage = currentHolding.totalCost > 0 ? 
            (unrealizedGainLoss / currentHolding.totalCost) * 100 : 0;
        
        // Update the holding
        const params = {
            TableName: TABLE_CONFIG.name,
            Key: {
                userId,
                holdingKey
            },
            UpdateExpression: 'SET currentPrice = :currentPrice, currentValue = :currentValue, unrealizedGainLoss = :unrealizedGainLoss, gainLossPercentage = :gainLossPercentage, lastUpdated = :lastUpdated',
            ExpressionAttributeValues: {
                ':currentPrice': newPrice,
                ':currentValue': currentValue,
                ':unrealizedGainLoss': unrealizedGainLoss,
                ':gainLossPercentage': gainLossPercentage,
                ':lastUpdated': new Date().toISOString()
            },
            ReturnValues: 'ALL_NEW'
        };
        
        const result = await dynamodb.update(params).promise();
        
        console.log(`Holding price updated: ${holdingKey} -> $${newPrice}`);
        return result.Attributes;
        
    } catch (error) {
        console.error('Error updating holding price:', error);
        throw error;
    }
}

/**
 * Delete a holding from the portfolio
 * @param {string} userId - User identifier
 * @param {string} holdingKey - Holding key
 * @returns {Promise<Object>} - Deleted holding item
 */
async function deleteHolding(userId, holdingKey) {
    try {
        if (!userId || !holdingKey) {
            throw new Error('UserId and holdingKey are required');
        }
        
        // Get the holding before deletion
        const holding = await getHolding(userId, holdingKey);
        if (!holding) {
            throw new Error('Holding not found');
        }
        
        // Delete from DynamoDB
        const params = {
            TableName: TABLE_CONFIG.name,
            Key: {
                userId,
                holdingKey
            },
            ReturnValues: 'ALL_OLD'
        };
        
        const result = await dynamodb.delete(params).promise();
        
        console.log(`Holding deleted: ${holdingKey} for user ${userId}`);
        return result.Attributes;
        
    } catch (error) {
        console.error('Error deleting holding:', error);
        throw error;
    }
}

/**
 * Get a specific holding by key
 * @param {string} userId - User identifier
 * @param {string} holdingKey - Holding key
 * @returns {Promise<Object|null>} - Holding item or null if not found
 */
async function getHolding(userId, holdingKey) {
    try {
        if (!userId || !holdingKey) {
            throw new Error('UserId and holdingKey are required');
        }
        
        const params = {
            TableName: TABLE_CONFIG.name,
            Key: {
                userId,
                holdingKey
            }
        };
        
        const result = await dynamodb.get(params).promise();
        
        return result.Item || null;
        
    } catch (error) {
        console.error('Error retrieving holding:', error);
        throw error;
    }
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
        totalCost: 0,
        totalUnrealizedGainLoss: 0,
        lastUpdated: new Date().toISOString()
    };
    
    holdings.forEach(holding => {
        const currency = holding.currency;
        const symbol = holding.symbol;
        
        // Initialize currency group if not exists
        if (!summary.currencies[currency]) {
            summary.currencies[currency] = {
                holdings: [],
                totalShares: 0,
                totalCost: 0,
                totalValue: 0,
                unrealizedGainLoss: 0,
                averagePurchasePrice: 0
            };
        }
        
        // Initialize symbol group if not exists
        if (!summary.symbols[symbol]) {
            summary.symbols[symbol] = {
                holdings: [],
                totalShares: 0,
                totalCost: 0,
                totalValue: 0,
                unrealizedGainLoss: 0,
                averagePurchasePrice: 0,
                currency: holding.currency
            };
        }
        
        // Add to currency group
        summary.currencies[currency].holdings.push(holding);
        summary.currencies[currency].totalShares += holding.shares;
        summary.currencies[currency].totalCost += holding.totalCost;
        summary.currencies[currency].totalValue += holding.currentValue;
        summary.currencies[currency].unrealizedGainLoss += holding.unrealizedGainLoss;
        
        // Add to symbol group
        summary.symbols[symbol].holdings.push(holding);
        summary.symbols[symbol].totalShares += holding.shares;
        summary.symbols[symbol].totalCost += holding.totalCost;
        summary.symbols[symbol].totalValue += holding.currentValue;
        summary.symbols[symbol].unrealizedGainLoss += holding.unrealizedGainLoss;
        
        // Update totals
        summary.totalCost += holding.totalCost;
        summary.totalValue += holding.currentValue;
        summary.totalUnrealizedGainLoss += holding.unrealizedGainLoss;
    });
    
    // Calculate averages and percentages
    Object.values(summary.currencies).forEach(currency => {
        currency.averagePurchasePrice = currency.totalShares > 0 ? 
            currency.totalCost / currency.totalShares : 0;
        currency.gainLossPercentage = currency.totalCost > 0 ? 
            (currency.unrealizedGainLoss / currency.totalCost) * 100 : 0;
    });
    
    Object.values(summary.symbols).forEach(symbol => {
        symbol.averagePurchasePrice = symbol.totalShares > 0 ? 
            symbol.totalCost / symbol.totalShares : 0;
        symbol.gainLossPercentage = symbol.totalCost > 0 ? 
            (symbol.unrealizedGainLoss / symbol.totalCost) * 100 : 0;
    });
    
    // Calculate overall portfolio performance
    summary.overallGainLossPercentage = summary.totalCost > 0 ? 
        (summary.totalUnrealizedGainLoss / summary.totalCost) * 100 : 0;
    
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
                totalCost: 0,
                totalValue: 0,
                unrealizedGainLoss: 0,
                averagePurchasePrice: 0,
                holdings: [],
                purchaseDates: []
            };
        }
        
        grouped[symbol].holdings.push(holding);
        grouped[symbol].totalShares += holding.shares;
        grouped[symbol].totalCost += holding.totalCost;
        grouped[symbol].totalValue += holding.currentValue;
        grouped[symbol].unrealizedGainLoss += holding.unrealizedGainLoss;
        grouped[symbol].purchaseDates.push(holding.purchaseDate);
    });
    
    // Calculate averages and convert to array
    return Object.values(grouped).map(group => {
        group.averagePurchasePrice = group.totalShares > 0 ? 
            group.totalCost / group.totalShares : 0;
        group.gainLossPercentage = group.totalCost > 0 ? 
            (group.unrealizedGainLoss / group.totalCost) * 100 : 0;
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
    
    // Calculate total return
    const totalCost = holdings.reduce((sum, h) => sum + h.totalCost, 0);
    const totalValue = holdings.reduce((sum, h) => sum + h.currentValue, 0);
    performance.totalReturn = totalValue - totalCost;
    performance.totalReturnPercentage = totalCost > 0 ? 
        (performance.totalReturn / totalCost) * 100 : 0;
    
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
        totalCost: data.totalCost,
        unrealizedGainLoss: data.unrealizedGainLoss,
        gainLossPercentage: data.gainLossPercentage,
        percentageOfPortfolio: totalValue > 0 ? (data.totalValue / totalValue) * 100 : 0
    }));
    
    return performance;
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    // Schema and configuration
    HOLDING_SCHEMA,
    TABLE_CONFIG,
    
    // Helper functions
    generateHoldingKey,
    parseHoldingKey,
    validateHoldingData,
    
    // CRUD operations
    saveHolding,
    getUserPortfolio,
    updateHoldingPrice,
    deleteHolding,
    getHolding,
    
    // Portfolio analysis
    createPortfolioSummary,
    groupHoldingsBySymbol,
    calculatePortfolioPerformance
};
