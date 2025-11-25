/**
 * Analytics Model - Aggregated portfolio analytics queries
 * Provides data for charts, visualizations, and dashboard summaries
 */

const db = require('../connection');

// ============================================================================
// ALLOCATION ANALYTICS
// ============================================================================

/**
 * Get currency allocation breakdown
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of currency allocations with percentages
 */
async function getCurrencyAllocation(userId) {
    const query = `
        SELECT 
            currency,
            SUM(current_value) as value,
            COUNT(*) as holdings_count,
            ROUND(SUM(current_value) / NULLIF((
                SELECT SUM(current_value) 
                FROM holdings 
                WHERE user_id = $1 AND shares > 0
            ), 0) * 100, 2) as percentage
        FROM holdings
        WHERE user_id = $1 AND shares > 0
        GROUP BY currency
        ORDER BY value DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Get broker allocation breakdown
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of broker allocations with percentages
 */
async function getBrokerAllocation(userId) {
    const query = `
        SELECT 
            COALESCE(institution_name, broker_source, 'Unknown') as broker,
            SUM(current_value) as value,
            COUNT(*) as holdings_count,
            ROUND(SUM(current_value) / NULLIF((
                SELECT SUM(current_value) 
                FROM holdings 
                WHERE user_id = $1 AND shares > 0
            ), 0) * 100, 2) as percentage
        FROM holdings
        WHERE user_id = $1 AND shares > 0
        GROUP BY COALESCE(institution_name, broker_source, 'Unknown')
        ORDER BY value DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Get account type allocation breakdown
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of account type allocations with percentages
 */
async function getAccountTypeAllocation(userId) {
    const query = `
        SELECT 
            COALESCE(pa.account_type, 'Manual') as type,
            SUM(h.current_value) as value,
            COUNT(DISTINCT h.id) as holdings_count,
            ROUND(SUM(h.current_value) / NULLIF((
                SELECT SUM(current_value) 
                FROM holdings 
                WHERE user_id = $1 AND shares > 0
            ), 0) * 100, 2) as percentage
        FROM holdings h
        LEFT JOIN plaid_accounts pa ON h.plaid_account_id = pa.id
        WHERE h.user_id = $1 AND h.shares > 0
        GROUP BY COALESCE(pa.account_type, 'Manual')
        ORDER BY value DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Get top holdings by value
 * @param {string} userId - User ID
 * @param {number} limit - Number of holdings to return (default: 10)
 * @returns {Promise<Array>} - Array of top holdings
 */
async function getTopHoldings(userId, limit = 10) {
    const query = `
        SELECT 
            symbol,
            company_name,
            current_value as value,
            ROUND(current_value / NULLIF((
                SELECT SUM(current_value) 
                FROM holdings 
                WHERE user_id = $1 AND shares > 0
            ), 0) * 100, 2) as percentage,
            pnl,
            ROUND(pnl / NULLIF(total_invested, 0) * 100, 2) as pnl_percentage,
            currency,
            shares
        FROM holdings
        WHERE user_id = $1 AND shares > 0
        ORDER BY current_value DESC
        LIMIT $2
    `;
    
    return await db.queryRows(query, [userId, limit]);
}

// ============================================================================
// PERFORMANCE ANALYTICS
// ============================================================================

/**
 * Get overall performance summary
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - Performance summary object
 */
async function getPerformanceSummary(userId) {
    const query = `
        SELECT 
            SUM(total_invested) as total_invested,
            SUM(current_value) as total_value,
            SUM(pnl) as total_pnl,
            ROUND(SUM(pnl) / NULLIF(SUM(total_invested), 0) * 100, 2) as return_percentage,
            SUM(day_change) as total_day_change,
            ROUND(SUM(day_change) / NULLIF(SUM(current_value) - SUM(day_change), 0) * 100, 2) as day_change_percentage
        FROM holdings
        WHERE user_id = $1 AND shares > 0
    `;
    
    const result = await db.queryOne(query, [userId]);
    return result || {};
}

/**
 * Get top winning holdings
 * @param {string} userId - User ID
 * @param {number} limit - Number of winners to return (default: 5)
 * @returns {Promise<Array>} - Array of top winning holdings
 */
async function getTopWinners(userId, limit = 5) {
    const query = `
        SELECT 
            symbol,
            company_name,
            pnl,
            ROUND(pnl / NULLIF(total_invested, 0) * 100, 2) as pnl_percentage,
            current_value,
            currency
        FROM holdings
        WHERE user_id = $1 AND shares > 0 AND pnl > 0
        ORDER BY pnl DESC
        LIMIT $2
    `;
    
    return await db.queryRows(query, [userId, limit]);
}

/**
 * Get top losing holdings
 * @param {string} userId - User ID
 * @param {number} limit - Number of losers to return (default: 5)
 * @returns {Promise<Array>} - Array of top losing holdings
 */
async function getTopLosers(userId, limit = 5) {
    const query = `
        SELECT 
            symbol,
            company_name,
            pnl,
            ROUND(pnl / NULLIF(total_invested, 0) * 100, 2) as pnl_percentage,
            current_value,
            currency
        FROM holdings
        WHERE user_id = $1 AND shares > 0 AND pnl < 0
        ORDER BY pnl ASC
        LIMIT $2
    `;
    
    return await db.queryRows(query, [userId, limit]);
}

/**
 * Get P&L breakdown by currency
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of P&L by currency
 */
async function getPnlByCurrency(userId) {
    const query = `
        SELECT 
            currency,
            SUM(pnl) as pnl,
            SUM(total_invested) as invested,
            ROUND(SUM(pnl) / NULLIF(SUM(total_invested), 0) * 100, 2) as return_percentage
        FROM holdings
        WHERE user_id = $1 AND shares > 0
        GROUP BY currency
        ORDER BY pnl DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

// ============================================================================
// SUMMARY ANALYTICS
// ============================================================================

/**
 * Get overall portfolio summary statistics
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - Overall summary object
 */
async function getOverallSummary(userId) {
    const query = `
        SELECT 
            SUM(current_value) as total_value,
            SUM(total_invested) as total_invested,
            SUM(pnl) as total_pnl,
            ROUND(SUM(pnl) / NULLIF(SUM(total_invested), 0) * 100, 2) as return_percentage,
            COUNT(*) as holdings_count,
            SUM(day_change) as day_change,
            ROUND(SUM(day_change) / NULLIF(SUM(current_value) - SUM(day_change), 0) * 100, 2) as day_change_percentage,
            COUNT(DISTINCT currency) as currencies_count,
            COUNT(DISTINCT COALESCE(institution_name, broker_source)) as brokers_count,
            MAX(updated_at) as last_updated
        FROM holdings
        WHERE user_id = $1 AND shares > 0
    `;
    
    return await db.queryOne(query, [userId]);
}

/**
 * Get list of currencies in portfolio
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of currency strings
 */
async function getCurrencies(userId) {
    const query = `
        SELECT DISTINCT currency
        FROM holdings
        WHERE user_id = $1 AND shares > 0
        ORDER BY currency
    `;
    
    const rows = await db.queryRows(query, [userId]);
    return rows.map(row => row.currency);
}

/**
 * Get list of brokers in portfolio
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of broker strings
 */
async function getBrokers(userId) {
    const query = `
        SELECT DISTINCT COALESCE(institution_name, broker_source, 'Unknown') as broker
        FROM holdings
        WHERE user_id = $1 AND shares > 0
        ORDER BY broker
    `;
    
    const rows = await db.queryRows(query, [userId]);
    return rows.map(row => row.broker);
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    // Allocation analytics
    getCurrencyAllocation,
    getBrokerAllocation,
    getAccountTypeAllocation,
    getTopHoldings,
    
    // Performance analytics
    getPerformanceSummary,
    getTopWinners,
    getTopLosers,
    getPnlByCurrency,
    
    // Summary analytics
    getOverallSummary,
    getCurrencies,
    getBrokers
};

