/**
 * User Sessions Model - CRUD operations for user_sessions table
 * For future Clerk integration
 */

const db = require('../connection');

// ============================================================================
// SESSION CRUD OPERATIONS
// ============================================================================

/**
 * Create a new session
 * @param {string} userId - User ID
 * @param {Object} sessionData - Session data
 * @returns {Promise<Object>} - Created session
 */
async function createSession(userId, sessionData) {
    const { sessionToken, expiresAt } = sessionData;
    
    const query = `
        INSERT INTO user_sessions (user_id, session_token, expires_at)
        VALUES ($1, $2, $3)
        RETURNING *
    `;
    
    return await db.queryOne(query, [userId, sessionToken, expiresAt]);
}

/**
 * Get session by token
 * @param {string} sessionToken - Session token
 * @returns {Promise<Object|null>} - Session object or null
 */
async function getSessionByToken(sessionToken) {
    const query = `
        SELECT * FROM user_sessions
        WHERE session_token = $1
    `;
    
    return await db.queryOne(query, [sessionToken]);
}

/**
 * Get session by ID
 * @param {number} sessionId - Session ID
 * @returns {Promise<Object|null>} - Session object or null
 */
async function getSessionById(sessionId) {
    const query = 'SELECT * FROM user_sessions WHERE id = $1';
    return await db.queryOne(query, [sessionId]);
}

/**
 * Get all sessions for a user
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of sessions
 */
async function getUserSessions(userId) {
    const query = `
        SELECT * FROM user_sessions
        WHERE user_id = $1
        ORDER BY created_at DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Get active sessions for a user (not expired)
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of active sessions
 */
async function getActiveSessions(userId) {
    const query = `
        SELECT * FROM user_sessions
        WHERE user_id = $1 AND expires_at > NOW()
        ORDER BY last_activity_at DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Update session activity
 * @param {string} sessionToken - Session token
 * @returns {Promise<Object|null>} - Updated session or null
 */
async function updateSessionActivity(sessionToken) {
    const query = `
        UPDATE user_sessions
        SET last_activity_at = CURRENT_TIMESTAMP
        WHERE session_token = $1
        RETURNING *
    `;
    
    return await db.queryOne(query, [sessionToken]);
}

/**
 * Extend session expiration
 * @param {string} sessionToken - Session token
 * @param {Date} newExpiresAt - New expiration date
 * @returns {Promise<Object|null>} - Updated session or null
 */
async function extendSession(sessionToken, newExpiresAt) {
    const query = `
        UPDATE user_sessions
        SET 
            expires_at = $1,
            last_activity_at = CURRENT_TIMESTAMP
        WHERE session_token = $2
        RETURNING *
    `;
    
    return await db.queryOne(query, [newExpiresAt, sessionToken]);
}

/**
 * Delete session (logout)
 * @param {string} sessionToken - Session token
 * @returns {Promise<boolean>} - True if deleted
 */
async function deleteSession(sessionToken) {
    const query = `
        DELETE FROM user_sessions
        WHERE session_token = $1
        RETURNING *
    `;
    
    const result = await db.queryOne(query, [sessionToken]);
    return result !== null;
}

/**
 * Delete all sessions for a user (logout from all devices)
 * @param {string} userId - User ID
 * @returns {Promise<number>} - Number of deleted sessions
 */
async function deleteUserSessions(userId) {
    const query = `
        DELETE FROM user_sessions
        WHERE user_id = $1
        RETURNING *
    `;
    
    const result = await db.query(query, [userId]);
    return result.rowCount;
}

/**
 * Delete expired sessions (cleanup)
 * @returns {Promise<number>} - Number of deleted sessions
 */
async function deleteExpiredSessions() {
    const query = `
        DELETE FROM user_sessions
        WHERE expires_at < NOW()
        RETURNING *
    `;
    
    const result = await db.query(query);
    console.log(`Cleaned up ${result.rowCount} expired sessions`);
    return result.rowCount;
}

/**
 * Validate session token
 * @param {string} sessionToken - Session token
 * @returns {Promise<Object|null>} - Valid session with user info or null
 */
async function validateSession(sessionToken) {
    const query = `
        SELECT 
            s.*,
            u.user_id,
            u.email,
            u.name,
            u.picture_url
        FROM user_sessions s
        JOIN users u ON s.user_id = u.user_id
        WHERE s.session_token = $1 AND s.expires_at > NOW()
    `;
    
    const session = await db.queryOne(query, [sessionToken]);
    
    if (session) {
        // Update last activity
        await updateSessionActivity(sessionToken);
    }
    
    return session;
}

/**
 * Check if session is valid
 * @param {string} sessionToken - Session token
 * @returns {Promise<boolean>} - True if valid
 */
async function isSessionValid(sessionToken) {
    const query = `
        SELECT EXISTS(
            SELECT 1 FROM user_sessions
            WHERE session_token = $1 AND expires_at > NOW()
        ) as is_valid
    `;
    
    const result = await db.queryOne(query, [sessionToken]);
    return result.is_valid;
}

/**
 * Get session statistics for a user
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - Session statistics
 */
async function getSessionStats(userId) {
    const query = `
        SELECT 
            COUNT(*) as total_sessions,
            COUNT(CASE WHEN expires_at > NOW() THEN 1 END) as active_sessions,
            MAX(created_at) as last_login,
            MAX(last_activity_at) as last_activity
        FROM user_sessions
        WHERE user_id = $1
    `;
    
    return await db.queryOne(query, [userId]);
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    createSession,
    getSessionByToken,
    getSessionById,
    getUserSessions,
    getActiveSessions,
    updateSessionActivity,
    extendSession,
    deleteSession,
    deleteUserSessions,
    deleteExpiredSessions,
    validateSession,
    isSessionValid,
    getSessionStats
};

