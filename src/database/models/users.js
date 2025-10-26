/**
 * User Model - CRUD operations for users table
 */

const db = require('../connection');

// ============================================================================
// USER CRUD OPERATIONS
// ============================================================================

/**
 * Create a new user
 * @param {Object} userData - User data
 * @returns {Promise<Object>} - Created user
 */
async function createUser(userData) {
    const { userId, firstName, lastName, email, pictureUrl } = userData;
    
    const query = `
        INSERT INTO users (user_id, first_name, last_name, email, picture_url)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
    `;
    
    const result = await db.queryOne(query, [userId, firstName, lastName, email, pictureUrl]);
    return result;
}

/**
 * Get user by user_id (Clerk ID)
 * @param {string} userId - User ID
 * @returns {Promise<Object|null>} - User object or null
 */
async function getUserById(userId) {
    const query = 'SELECT * FROM users WHERE user_id = $1';
    return await db.queryOne(query, [userId]);
}

/**
 * Get user by email
 * @param {string} email - User email
 * @returns {Promise<Object|null>} - User object or null
 */
async function getUserByEmail(email) {
    const query = 'SELECT * FROM users WHERE email = $1';
    return await db.queryOne(query, [email]);
}

/**
 * Update user
 * @param {string} userId - User ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated user or null
 */
async function updateUser(userId, updates) {
    const allowedFields = ['email', 'first_name', 'last_name', 'picture_url'];
    const setClause = [];
    const values = [];
    let paramIndex = 1;
    
    Object.entries(updates).forEach(([key, value]) => {
        // Convert camelCase to snake_case for database columns
        const dbKey = key === 'pictureUrl' ? 'picture_url' : 
                      key === 'firstName' ? 'first_name' :
                      key === 'lastName' ? 'last_name' : key;
        
        if (allowedFields.includes(dbKey) && value !== undefined) {
            setClause.push(`${dbKey} = $${paramIndex}`);
            values.push(value);
            paramIndex++;
        }
    });
    
    if (setClause.length === 0) {
        return await getUserById(userId);
    }
    
    values.push(userId);
    const query = `
        UPDATE users
        SET ${setClause.join(', ')}, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = $${paramIndex}
        RETURNING *
    `;
    
    return await db.queryOne(query, values);
}

/**
 * Delete user
 * @param {string} userId - User ID
 * @returns {Promise<boolean>} - True if deleted
 */
async function deleteUser(userId) {
    const query = 'DELETE FROM users WHERE user_id = $1 RETURNING *';
    const result = await db.queryOne(query, [userId]);
    return result !== null;
}

/**
 * Delete user and all related records (explicit cascade)
 * This provides better control and logging than relying on database CASCADE
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - Deletion summary
 */
async function deleteUserWithRelatedRecords(userId) {
    console.log(`Starting deletion of user and related records for: ${userId}`);
    
    const deletionSummary = {
        userId,
        deletedRecords: {
            sessions: 0,
            brokerConnections: 0,
            holdings: 0,
            portfolios: 0,
            user: false
        }
    };
    
    try {
        // 1. Delete user sessions
        const sessionsQuery = 'DELETE FROM user_sessions WHERE user_id = $1';
        const sessionsResult = await db.query(sessionsQuery, [userId]);
        deletionSummary.deletedRecords.sessions = sessionsResult.rowCount;
        console.log(`Deleted ${sessionsResult.rowCount} sessions`);
        
        // 2. Delete broker connections
        const brokersQuery = 'DELETE FROM broker_connections WHERE user_id = $1';
        const brokersResult = await db.query(brokersQuery, [userId]);
        deletionSummary.deletedRecords.brokerConnections = brokersResult.rowCount;
        console.log(`Deleted ${brokersResult.rowCount} broker connections`);
        
        // 3. Delete holdings (must be before portfolios due to FK constraint)
        const holdingsQuery = 'DELETE FROM holdings WHERE user_id = $1';
        const holdingsResult = await db.query(holdingsQuery, [userId]);
        deletionSummary.deletedRecords.holdings = holdingsResult.rowCount;
        console.log(`Deleted ${holdingsResult.rowCount} holdings`);
        
        // 4. Delete portfolios
        const portfoliosQuery = 'DELETE FROM portfolios WHERE user_id = $1';
        const portfoliosResult = await db.query(portfoliosQuery, [userId]);
        deletionSummary.deletedRecords.portfolios = portfoliosResult.rowCount;
        console.log(`Deleted ${portfoliosResult.rowCount} portfolios`);
        
        // 5. Finally, delete the user
        const userQuery = 'DELETE FROM users WHERE user_id = $1 RETURNING *';
        const userResult = await db.queryOne(userQuery, [userId]);
        deletionSummary.deletedRecords.user = userResult !== null;
        console.log(`Deleted user: ${deletionSummary.deletedRecords.user}`);
        
        console.log('User deletion completed successfully:', deletionSummary);
        return deletionSummary;
        
    } catch (error) {
        console.error('Error during user deletion:', error);
        throw error;
    }
}

/**
 * Get or create user (upsert)
 * @param {Object} userData - User data
 * @returns {Promise<Object>} - User object
 */
async function getOrCreateUser(userData) {
    const { userId, firstName, lastName, email, pictureUrl } = userData;
    
    const query = `
        INSERT INTO users (user_id, first_name, last_name, email, picture_url)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (user_id) 
        DO UPDATE SET 
            first_name = EXCLUDED.first_name,
            last_name = EXCLUDED.last_name,
            email = EXCLUDED.email,
            picture_url = EXCLUDED.picture_url,
            updated_at = CURRENT_TIMESTAMP
        RETURNING *
    `;
    
    return await db.queryOne(query, [userId, firstName, lastName, email, pictureUrl]);
}

/**
 * Check if user exists
 * @param {string} userId - User ID
 * @returns {Promise<boolean>} - True if exists
 */
async function userExists(userId) {
    const query = 'SELECT EXISTS(SELECT 1 FROM users WHERE user_id = $1) as exists';
    const result = await db.queryOne(query, [userId]);
    return result.exists;
}

/**
 * List all users (admin function)
 * @param {number} limit - Maximum number of users to return
 * @param {number} offset - Offset for pagination
 * @returns {Promise<Array>} - Array of users
 */
async function listUsers(limit = 100, offset = 0) {
    const query = `
        SELECT * FROM users
        ORDER BY created_at DESC
        LIMIT $1 OFFSET $2
    `;
    
    return await db.queryRows(query, [limit, offset]);
}

/**
 * Get user count
 * @returns {Promise<number>} - Total user count
 */
async function getUserCount() {
    const query = 'SELECT COUNT(*) as count FROM users';
    const result = await db.queryOne(query);
    return parseInt(result.count);
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    createUser,
    getUserById,
    getUserByEmail,
    updateUser,
    deleteUser,
    deleteUserWithRelatedRecords,
    getOrCreateUser,
    userExists,
    listUsers,
    getUserCount
};

