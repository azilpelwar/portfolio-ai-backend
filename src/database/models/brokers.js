/**
 * Broker Connections Model - CRUD operations for broker_connections table
 */

const db = require('../connection');

// ============================================================================
// BROKER CONNECTION CRUD OPERATIONS
// ============================================================================

/**
 * Create or update broker connection
 * @param {string} userId - User ID
 * @param {Object} brokerData - Broker connection data
 * @returns {Promise<Object>} - Broker connection object
 */
async function upsertBrokerConnection(userId, brokerData) {
    const {
        brokerType,
        connected = false,
        connectedAt = null,
        disconnectedAt = null,
        lastSyncAt = null,
        accessTokenEncrypted = null,
        refreshTokenEncrypted = null,
        brokerUserId = null,
        brokerUserName = null,
        brokerEmail = null
    } = brokerData;
    
    const query = `
        INSERT INTO broker_connections (
            user_id, broker_type, connected, connected_at, disconnected_at,
            last_sync_at, access_token_encrypted, refresh_token_encrypted,
            broker_user_id, broker_user_name, broker_email
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (user_id, broker_type)
        DO UPDATE SET
            connected = EXCLUDED.connected,
            connected_at = EXCLUDED.connected_at,
            disconnected_at = EXCLUDED.disconnected_at,
            last_sync_at = EXCLUDED.last_sync_at,
            access_token_encrypted = COALESCE(EXCLUDED.access_token_encrypted, broker_connections.access_token_encrypted),
            refresh_token_encrypted = COALESCE(EXCLUDED.refresh_token_encrypted, broker_connections.refresh_token_encrypted),
            broker_user_id = COALESCE(EXCLUDED.broker_user_id, broker_connections.broker_user_id),
            broker_user_name = COALESCE(EXCLUDED.broker_user_name, broker_connections.broker_user_name),
            broker_email = COALESCE(EXCLUDED.broker_email, broker_connections.broker_email),
            updated_at = CURRENT_TIMESTAMP
        RETURNING *
    `;
    
    return await db.queryOne(query, [
        userId, brokerType, connected, connectedAt, disconnectedAt,
        lastSyncAt, accessTokenEncrypted, refreshTokenEncrypted,
        brokerUserId, brokerUserName, brokerEmail
    ]);
}

/**
 * Get broker connection by user and broker type
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type (kite, questrade, etc.)
 * @returns {Promise<Object|null>} - Broker connection or null
 */
async function getBrokerConnection(userId, brokerType) {
    const query = `
        SELECT * FROM broker_connections
        WHERE user_id = $1 AND broker_type = $2
    `;
    
    return await db.queryOne(query, [userId, brokerType]);
}

/**
 * Get all broker connections for a user
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of broker connections
 */
async function getUserBrokerConnections(userId) {
    const query = `
        SELECT * FROM broker_connections
        WHERE user_id = $1
        ORDER BY connected DESC, connected_at DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Get active broker connections for a user
 * @param {string} userId - User ID
 * @returns {Promise<Array>} - Array of active broker connections
 */
async function getActiveBrokerConnections(userId) {
    const query = `
        SELECT * FROM broker_connections
        WHERE user_id = $1 AND connected = true
        ORDER BY connected_at DESC
    `;
    
    return await db.queryRows(query, [userId]);
}

/**
 * Update broker connection
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated broker connection or null
 */
async function updateBrokerConnection(userId, brokerType, updates) {
    const allowedFields = [
        'connected', 'connected_at', 'disconnected_at', 'last_sync_at',
        'access_token_encrypted', 'refresh_token_encrypted',
        'broker_user_id', 'broker_user_name', 'broker_email'
    ];
    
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
        return await getBrokerConnection(userId, brokerType);
    }
    
    values.push(userId, brokerType);
    const query = `
        UPDATE broker_connections
        SET ${setClause.join(', ')}, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = $${paramIndex} AND broker_type = $${paramIndex + 1}
        RETURNING *
    `;
    
    return await db.queryOne(query, values);
}

/**
 * Delete broker connection
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type
 * @returns {Promise<boolean>} - True if deleted
 */
async function deleteBrokerConnection(userId, brokerType) {
    const query = `
        DELETE FROM broker_connections
        WHERE user_id = $1 AND broker_type = $2
        RETURNING *
    `;
    
    const result = await db.queryOne(query, [userId, brokerType]);
    return result !== null;
}

/**
 * Disconnect broker (mark as disconnected)
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type
 * @returns {Promise<Object|null>} - Updated broker connection or null
 */
async function disconnectBroker(userId, brokerType) {
    const query = `
        UPDATE broker_connections
        SET 
            connected = false,
            disconnected_at = CURRENT_TIMESTAMP,
            access_token_encrypted = NULL,
            refresh_token_encrypted = NULL,
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = $1 AND broker_type = $2
        RETURNING *
    `;
    
    return await db.queryOne(query, [userId, brokerType]);
}

/**
 * Connect broker (mark as connected)
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type
 * @param {Object} connectionData - Connection data (tokens, user info)
 * @returns {Promise<Object>} - Updated broker connection
 */
async function connectBroker(userId, brokerType, connectionData) {
    const {
        accessTokenEncrypted,
        refreshTokenEncrypted = null,
        brokerUserId = null,
        brokerUserName = null,
        brokerEmail = null
    } = connectionData;
    
    return await upsertBrokerConnection(userId, {
        brokerType,
        connected: true,
        connectedAt: new Date().toISOString(),
        disconnectedAt: null,
        accessTokenEncrypted,
        refreshTokenEncrypted,
        brokerUserId,
        brokerUserName,
        brokerEmail
    });
}

/**
 * Update last sync time
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type
 * @returns {Promise<Object|null>} - Updated broker connection or null
 */
async function updateLastSync(userId, brokerType) {
    return await updateBrokerConnection(userId, brokerType, {
        last_sync_at: new Date().toISOString()
    });
}

/**
 * Check if broker is connected
 * @param {string} userId - User ID
 * @param {string} brokerType - Broker type
 * @returns {Promise<boolean>} - True if connected
 */
async function isBrokerConnected(userId, brokerType) {
    const query = `
        SELECT EXISTS(
            SELECT 1 FROM broker_connections
            WHERE user_id = $1 AND broker_type = $2 AND connected = true
        ) as is_connected
    `;
    
    const result = await db.queryOne(query, [userId, brokerType]);
    return result.is_connected;
}

/**
 * Get broker connection status summary for user
 * @param {string} userId - User ID
 * @returns {Promise<Object>} - Status summary
 */
async function getBrokerStatusSummary(userId) {
    const query = `
        SELECT 
            broker_type,
            connected,
            connected_at,
            disconnected_at,
            last_sync_at,
            broker_user_name,
            broker_email
        FROM broker_connections
        WHERE user_id = $1
    `;
    
    const connections = await db.queryRows(query, [userId]);
    
    const summary = {
        userId,
        totalConnections: connections.length,
        activeConnections: connections.filter(c => c.connected).length,
        brokers: {}
    };
    
    connections.forEach(conn => {
        summary.brokers[conn.broker_type] = {
            connected: conn.connected,
            connectedAt: conn.connected_at,
            disconnectedAt: conn.disconnected_at,
            lastSyncAt: conn.last_sync_at,
            userName: conn.broker_user_name,
            email: conn.broker_email
        };
    });
    
    return summary;
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    upsertBrokerConnection,
    getBrokerConnection,
    getUserBrokerConnections,
    getActiveBrokerConnections,
    updateBrokerConnection,
    deleteBrokerConnection,
    disconnectBroker,
    connectBroker,
    updateLastSync,
    isBrokerConnected,
    getBrokerStatusSummary
};

