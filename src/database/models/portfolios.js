/**
 * Portfolio Model - CRUD operations for portfolios table
 */

const db = require('../connection');

// ============================================================================
// PORTFOLIO CRUD OPERATIONS
// ============================================================================

/**
 * Create a new portfolio
 * @param {string} userId - User ID
 * @param {Object} portfolioData - Portfolio data
 * @returns {Promise<Object>} - Created portfolio
 */
async function createPortfolio(userId, portfolioData) {
    const { name = 'My Portfolio', description = null } = portfolioData;
    
    const query = `
        INSERT INTO portfolios (user_id, name, description)
        VALUES ($1, $2, $3)
        RETURNING *
    `;
    
    return await db.queryOne(query, [userId, name, description]);
}

/**
 * Get portfolio by ID
 * @param {string} userId - User ID (required for security)
 * @param {number} portfolioId - Portfolio ID
 * @returns {Promise<Object|null>} - Portfolio object or null
 */
async function getPortfolioById(userId, portfolioId) {
    const query = 'SELECT * FROM portfolios WHERE id = $1 AND user_id = $2';
    return await db.queryOne(query, [portfolioId, userId]);
}

/**
 * Get all portfolios for a user
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of portfolios
 */
async function getUserPortfolios(userId) {
    const query = `
        SELECT * FROM portfolios
        WHERE user_id = $1
        ORDER BY created_at ASC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Get or create default portfolio for user
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - Portfolio object
 */
async function getOrCreateDefaultPortfolio(userId) {
    // First try to get existing portfolios
    const portfolios = await getUserPortfolios(userId);
    
    if (portfolios.length > 0) {
        return portfolios[0]; // Return first portfolio as default
    }
    
    // Create default portfolio
    return await createPortfolio(userId, {
        name: 'My Portfolio',
        description: 'Default portfolio'
    });
}

/**
 * Update portfolio
 * @param {string} userId - User ID (required for security)
 * @param {number} portfolioId - Portfolio ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated portfolio or null
 */
async function updatePortfolio(userId, portfolioId, updates) {
    const allowedFields = ['name', 'description'];
    const setClause = [];
    const values = [];
    let paramIndex = 1;
    
    Object.entries(updates).forEach(([key, value]) => {
        if (allowedFields.includes(key) && value !== undefined) {
            setClause.push(`${key} = $${paramIndex}`);
            values.push(value);
            paramIndex++;
        }
    });
    
    if (setClause.length === 0) {
        return await getPortfolioById(userId, portfolioId);
    }
    
    values.push(portfolioId, userId);
    const query = `
        UPDATE portfolios
        SET ${setClause.join(', ')}, updated_at = CURRENT_TIMESTAMP
        WHERE id = $${paramIndex} AND user_id = $${paramIndex + 1}
        RETURNING *
    `;
    
    return await db.queryOne(query, values);
}

/**
 * Delete portfolio
 * @param {string} userId - User ID (required for security)
 * @param {number} portfolioId - Portfolio ID
 * @returns {Promise<boolean>} - True if deleted
 */
async function deletePortfolio(userId, portfolioId) {
    const query = 'DELETE FROM portfolios WHERE id = $1 AND user_id = $2 RETURNING *';
    const result = await db.queryOne(query, [portfolioId, userId]);
    return result !== null;
}

/**
 * Get portfolio with holdings count
 * @param {string} userId - User ID (required for security)
 * @param {number} portfolioId - Portfolio ID
 * @returns {Promise<Object|null>} - Portfolio with holdings count
 */
async function getPortfolioWithStats(userId, portfolioId) {
    const query = `
        SELECT 
            p.*,
            COUNT(h.id) as holdings_count,
            SUM(h.total_invested) as total_invested,
            SUM(h.current_value) as total_value,
            SUM(h.pnl) as total_pnl
        FROM portfolios p
        LEFT JOIN holdings h ON h.portfolio_id = p.id AND h.user_id = p.user_id
        WHERE p.id = $1 AND p.user_id = $2
        GROUP BY p.id
    `;
    
    return await db.queryOne(query, [portfolioId, userId]);
}

/**
 * Get all portfolios for user with stats
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of portfolios with stats
 */
async function getUserPortfoliosWithStats(userId) {
    const query = `
        SELECT 
            p.*,
            COUNT(h.id) as holdings_count,
            COALESCE(SUM(h.total_invested), 0) as total_invested,
            COALESCE(SUM(h.current_value), 0) as total_value,
            COALESCE(SUM(h.pnl), 0) as total_pnl
        FROM portfolios p
        LEFT JOIN holdings h ON h.portfolio_id = p.id
        WHERE p.user_id = $1
        GROUP BY p.id
        ORDER BY p.created_at ASC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Check if user owns portfolio
 * @param {string} userId - User ID
 * @param {number} portfolioId - Portfolio ID
 * @returns {Promise<boolean>} - True if user owns portfolio
 */
async function userOwnsPortfolio(userId, portfolioId) {
    const query = `
        SELECT EXISTS(
            SELECT 1 FROM portfolios 
            WHERE id = $1 AND user_id = $2
        ) as owns
    `;
    
    const result = await db.queryOne(query, [portfolioId, userId]);
    return result.owns;
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    createPortfolio,
    getPortfolioById,
    getUserPortfolios,
    getOrCreateDefaultPortfolio,
    updatePortfolio,
    deletePortfolio,
    getPortfolioWithStats,
    getUserPortfoliosWithStats,
    userOwnsPortfolio
};

