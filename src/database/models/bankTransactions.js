/**
 * Bank Transactions Model - CRUD operations for bank_transactions table
 */

const db = require('../connection');

// ============================================================================
// BANK TRANSACTIONS CRUD OPERATIONS
// ============================================================================

/**
 * Create a new bank transaction
 * @param {string} userId - User ID
 * @param {Object} transactionData - Transaction data
 * @returns {Promise<Object>} - Created transaction
 */
async function createTransaction(userId, transactionData) {
    const {
        bankAccountId,
        transactionDate,
        description = null,
        amount,
        transactionType, // 'credit' or 'debit'
        category = null,
        balanceAfter = null,
        sourceEmailId = null,
        rawText = null,
        confidenceScore = null
    } = transactionData;
    
    const transactionId = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
    
    const query = `
        INSERT INTO bank_transactions (
            id, bank_account_id, user_id, transaction_date, description, amount,
            transaction_type, category, balance_after, source_email_id, raw_text, confidence_score
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *
    `;
    
    return await db.queryOne(query, [
        transactionId,
        bankAccountId,
        userId,
        transactionDate,
        description,
        amount,
        transactionType,
        category,
        balanceAfter,
        sourceEmailId,
        rawText,
        confidenceScore
    ]);
}

/**
 * Get transaction by ID
 * @param {string} userId - User ID (required for security)
 * @param {string} transactionId - Transaction ID
 * @returns {Promise<Object|null>} - Transaction object or null
 */
async function getTransactionById(userId, transactionId) {
    const query = `
        SELECT bt.*, ba.bank_name, ba.account_type, ba.account_number_last4, ba.currency
        FROM bank_transactions bt
        INNER JOIN bank_accounts ba ON bt.bank_account_id = ba.id
        WHERE bt.id = $1 AND bt.user_id = $2
    `;
    return await db.queryOne(query, [transactionId, userId]);
}

/**
 * Get transactions for a user
 * @param {string} userId - User ID
 * @param {Object} filters - Optional filters
 * @param {string} filters.accountId - Filter by bank account ID
 * @param {string} filters.startDate - Filter by start date (YYYY-MM-DD)
 * @param {string} filters.endDate - Filter by end date (YYYY-MM-DD)
 * @param {string} filters.transactionType - Filter by type ('credit' or 'debit')
 * @param {number} filters.limit - Limit number of results
 * @param {number} filters.offset - Offset for pagination
 * @returns {Promise<Array>} - Array of transactions
 */
async function getUserTransactions(userId, filters = {}) {
    let query = `
        SELECT 
            bt.*,
            ba.bank_name,
            ba.account_type,
            ba.account_number_last4,
            ba.currency
        FROM bank_transactions bt
        INNER JOIN bank_accounts ba ON bt.bank_account_id = ba.id
        WHERE bt.user_id = $1
    `;
    
    const params = [userId];
    let paramIndex = 2;
    
    if (filters.accountId) {
        query += ` AND bt.bank_account_id = $${paramIndex}`;
        params.push(filters.accountId);
        paramIndex++;
    }
    
    if (filters.startDate) {
        query += ` AND bt.transaction_date >= $${paramIndex}`;
        params.push(filters.startDate);
        paramIndex++;
    }
    
    if (filters.endDate) {
        query += ` AND bt.transaction_date <= $${paramIndex}`;
        params.push(filters.endDate);
        paramIndex++;
    }
    
    if (filters.transactionType) {
        query += ` AND bt.transaction_type = $${paramIndex}`;
        params.push(filters.transactionType);
        paramIndex++;
    }
    
    query += ` ORDER BY bt.transaction_date DESC, bt.created_at DESC`;
    
    if (filters.limit) {
        query += ` LIMIT $${paramIndex}`;
        params.push(filters.limit);
        paramIndex++;
        
        if (filters.offset) {
            query += ` OFFSET $${paramIndex}`;
            params.push(filters.offset);
        }
    }
    
    return await db.queryRows(query, params);
}

/**
 * Get transactions for a bank account
 * @param {string} userId - User ID (required for security)
 * @param {string} bankAccountId - Bank account ID
 * @param {Object} filters - Optional filters
 * @returns {Promise<Array>} - Array of transactions
 */
async function getAccountTransactions(userId, bankAccountId, filters = {}) {
    return await getUserTransactions(userId, {
        ...filters,
        accountId: bankAccountId
    });
}

/**
 * Check if transaction exists by email ID (for deduplication)
 * @param {string} sourceEmailId - Gmail message ID
 * @returns {Promise<Object|null>} - Transaction if exists, null otherwise
 */
async function getTransactionByEmailId(sourceEmailId) {
    const query = 'SELECT * FROM bank_transactions WHERE source_email_id = $1';
    return await db.queryOne(query, [sourceEmailId]);
}

/**
 * Update transaction
 * @param {string} userId - User ID (required for security)
 * @param {string} transactionId - Transaction ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} - Updated transaction or null
 */
async function updateTransaction(userId, transactionId, updates) {
    const allowedFields = [
        'description',
        'amount',
        'transaction_type',
        'category',
        'balance_after',
        'is_duplicate'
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
        return await getTransactionById(userId, transactionId);
    }
    
    values.push(transactionId, userId);
    const query = `
        UPDATE bank_transactions
        SET ${setClause.join(', ')}, updated_at = CURRENT_TIMESTAMP
        WHERE id = $${paramIndex} AND user_id = $${paramIndex + 1}
        RETURNING *
    `;
    
    return await db.queryOne(query, values);
}

/**
 * Delete transaction
 * @param {string} userId - User ID (required for security)
 * @param {string} transactionId - Transaction ID
 * @returns {Promise<boolean>} - True if deleted
 */
async function deleteTransaction(userId, transactionId) {
    const query = 'DELETE FROM bank_transactions WHERE id = $1 AND user_id = $2 RETURNING *';
    const result = await db.queryOne(query, [transactionId, userId]);
    return result !== null;
}

/**
 * Get transaction summary by account
 * @param {string} userId - User ID
 * @param {string} bankAccountId - Bank account ID (optional)
 * @param {Object} dateRange - Date range filter
 * @returns {Promise<Object>} - Transaction summary
 */
async function getTransactionSummary(userId, bankAccountId = null, dateRange = {}) {
    let query = `
        SELECT 
            COUNT(*) as total_transactions,
            COUNT(CASE WHEN transaction_type = 'credit' THEN 1 END) as total_credits,
            COUNT(CASE WHEN transaction_type = 'debit' THEN 1 END) as total_debits,
            SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE 0 END) as total_credit_amount,
            SUM(CASE WHEN transaction_type = 'debit' THEN amount ELSE 0 END) as total_debit_amount,
            AVG(confidence_score) as avg_confidence
        FROM bank_transactions
        WHERE user_id = $1
    `;
    
    const params = [userId];
    let paramIndex = 2;
    
    if (bankAccountId) {
        query += ` AND bank_account_id = $${paramIndex}`;
        params.push(bankAccountId);
        paramIndex++;
    }
    
    if (dateRange.startDate) {
        query += ` AND transaction_date >= $${paramIndex}`;
        params.push(dateRange.startDate);
        paramIndex++;
    }
    
    if (dateRange.endDate) {
        query += ` AND transaction_date <= $${paramIndex}`;
        params.push(dateRange.endDate);
        paramIndex++;
    }
    
    return await db.queryOne(query, params);
}

/**
 * Get transactions by category
 * @param {string} userId - User ID
 * @param {Object} filters - Optional filters
 * @returns {Promise<Array>} - Array of category summaries
 */
async function getTransactionsByCategory(userId, filters = {}) {
    let query = `
        SELECT 
            category,
            transaction_type,
            COUNT(*) as count,
            SUM(amount) as total_amount
        FROM bank_transactions
        WHERE user_id = $1 AND category IS NOT NULL
    `;
    
    const params = [userId];
    let paramIndex = 2;
    
    if (filters.startDate) {
        query += ` AND transaction_date >= $${paramIndex}`;
        params.push(filters.startDate);
        paramIndex++;
    }
    
    if (filters.endDate) {
        query += ` AND transaction_date <= $${paramIndex}`;
        params.push(filters.endDate);
        paramIndex++;
    }
    
    query += `
        GROUP BY category, transaction_type
        ORDER BY total_amount DESC
    `;
    
    return await db.queryRows(query, params);
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
    createTransaction,
    getTransactionById,
    getUserTransactions,
    getAccountTransactions,
    getTransactionByEmailId,
    updateTransaction,
    deleteTransaction,
    getTransactionSummary,
    getTransactionsByCategory
};

