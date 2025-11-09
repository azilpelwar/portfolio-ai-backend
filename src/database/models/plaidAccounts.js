/**
 * Plaid Accounts Model
 * Handles database operations for Plaid Accounts
 * 
 * A Plaid Account represents one account within a Plaid Item (institution)
 * Example: TD Ameritrade Item has 2 accounts (Brokerage, IRA)
 */

/**
 * Create a new Plaid Account
 * @param {Object} client - Database client/transaction
 * @param {Object} data - Account data
 * @param {number} data.plaid_item_id - Plaid Item ID (FK)
 * @param {string} data.plaid_account_id - Plaid's Account ID
 * @param {string} data.account_name - Account name (e.g., "Brokerage ****1234")
 * @param {string} data.account_type - Account type (brokerage, ira, 401k, etc.)
 * @param {string} data.mask - Last 4 digits of account
 * @param {string} data.currency - Currency code (USD, CAD, INR)
 * @returns {Promise<Object>} Created Plaid Account
 */
async function create(client, data) {
  const {
    plaid_item_id,
    plaid_account_id,
    account_name,
    account_type,
    mask = null,
    currency = 'USD',
    is_active = true,
  } = data;

  const query = `
    INSERT INTO plaid_accounts (
      plaid_item_id,
      plaid_account_id,
      account_name,
      account_type,
      mask,
      currency,
      is_active
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING *
  `;

  const values = [
    plaid_item_id,
    plaid_account_id,
    account_name,
    account_type,
    mask,
    currency,
    is_active,
  ];

  const result = await client.query(query, values);
  return result.rows[0];
}

/**
 * Find Plaid Account by ID
 * @param {Object} client - Database client
 * @param {number} id - Account ID
 * @returns {Promise<Object|null>} Plaid Account or null
 */
async function findById(client, id) {
  const query = 'SELECT * FROM plaid_accounts WHERE id = $1';
  const result = await client.query(query, [id]);
  return result.rows[0] || null;
}

/**
 * Find Plaid Account by Plaid Account ID
 * @param {Object} client - Database client
 * @param {string} plaidAccountId - Plaid's Account ID
 * @returns {Promise<Object|null>} Plaid Account or null
 */
async function findByPlaidAccountId(client, plaidAccountId) {
  const query = 'SELECT * FROM plaid_accounts WHERE plaid_account_id = $1';
  const result = await client.query(query, [plaidAccountId]);
  return result.rows[0] || null;
}

/**
 * Find all accounts for a Plaid Item
 * @param {Object} client - Database client
 * @param {number} itemId - Plaid Item ID
 * @param {boolean} activeOnly - Return only active accounts
 * @returns {Promise<Array>} Array of Plaid Accounts
 */
async function findByItemId(client, itemId, activeOnly = false) {
  let query = 'SELECT * FROM plaid_accounts WHERE plaid_item_id = $1';
  
  if (activeOnly) {
    query += ' AND is_active = true';
  }
  
  query += ' ORDER BY created_at ASC';

  const result = await client.query(query, [itemId]);
  return result.rows;
}

/**
 * Find all accounts for a user (across all items)
 * @param {Object} client - Database client
 * @param {number} userId - User ID
 * @returns {Promise<Array>} Array of Plaid Accounts with Item info
 */
async function findByUserId(client, userId) {
  const query = `
    SELECT 
      pa.*,
      pi.institution_name,
      pi.institution_id,
      pi.status as item_status
    FROM plaid_accounts pa
    JOIN plaid_items pi ON pa.plaid_item_id = pi.id
    WHERE pi.user_id = $1 AND pa.is_active = true
    ORDER BY pi.institution_name, pa.account_name
  `;

  const result = await client.query(query, [userId]);
  return result.rows;
}

/**
 * Update Plaid Account
 * @param {Object} client - Database client
 * @param {number} id - Account ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object|null>} Updated Plaid Account or null
 */
async function update(client, id, updates) {
  const allowedFields = [
    'account_name',
    'account_type',
    'mask',
    'currency',
    'is_active',
  ];

  const fields = [];
  const values = [];
  let paramCounter = 1;

  Object.keys(updates).forEach((key) => {
    if (allowedFields.includes(key)) {
      fields.push(`${key} = $${paramCounter}`);
      values.push(updates[key]);
      paramCounter++;
    }
  });

  if (fields.length === 0) {
    return null;
  }

  values.push(id);
  const query = `
    UPDATE plaid_accounts 
    SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP
    WHERE id = $${paramCounter}
    RETURNING *
  `;

  const result = await client.query(query, values);
  return result.rows[0] || null;
}

/**
 * Deactivate account (soft delete)
 * @param {Object} client - Database client
 * @param {number} id - Account ID
 * @returns {Promise<Object|null>} Updated Plaid Account or null
 */
async function deactivate(client, id) {
  const query = `
    UPDATE plaid_accounts 
    SET is_active = false, updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *
  `;

  const result = await client.query(query, [id]);
  return result.rows[0] || null;
}

/**
 * Reactivate account
 * @param {Object} client - Database client
 * @param {number} id - Account ID
 * @returns {Promise<Object|null>} Updated Plaid Account or null
 */
async function activate(client, id) {
  const query = `
    UPDATE plaid_accounts 
    SET is_active = true, updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *
  `;

  const result = await client.query(query, [id]);
  return result.rows[0] || null;
}

/**
 * Delete Plaid Account
 * This will cascade delete associated holdings
 * @param {Object} client - Database client
 * @param {number} id - Account ID
 * @returns {Promise<boolean>} True if deleted, false if not found
 */
async function deleteById(client, id) {
  const query = 'DELETE FROM plaid_accounts WHERE id = $1 RETURNING id';
  const result = await client.query(query, [id]);
  return result.rowCount > 0;
}

/**
 * Delete all accounts for a Plaid Item
 * @param {Object} client - Database client
 * @param {number} itemId - Plaid Item ID
 * @returns {Promise<number>} Number of accounts deleted
 */
async function deleteByItemId(client, itemId) {
  const query = 'DELETE FROM plaid_accounts WHERE plaid_item_id = $1 RETURNING id';
  const result = await client.query(query, [itemId]);
  return result.rowCount;
}

/**
 * Get count of accounts for an item
 * @param {Object} client - Database client
 * @param {number} itemId - Plaid Item ID
 * @param {boolean} activeOnly - Count only active accounts
 * @returns {Promise<number>} Count of accounts
 */
async function countByItemId(client, itemId, activeOnly = false) {
  let query = 'SELECT COUNT(*) FROM plaid_accounts WHERE plaid_item_id = $1';
  
  if (activeOnly) {
    query += ' AND is_active = true';
  }

  const result = await client.query(query, [itemId]);
  return parseInt(result.rows[0].count, 10);
}

/**
 * Get accounts with holdings count
 * @param {Object} client - Database client
 * @param {number} itemId - Plaid Item ID
 * @returns {Promise<Array>} Accounts with holdings count
 */
async function findWithHoldingsCount(client, itemId) {
  const query = `
    SELECT 
      pa.*,
      COUNT(h.id) as holdings_count,
      SUM(h.quantity * h.current_price) as total_value
    FROM plaid_accounts pa
    LEFT JOIN holdings h ON pa.id = h.plaid_account_id
    WHERE pa.plaid_item_id = $1 AND pa.is_active = true
    GROUP BY pa.id
    ORDER BY pa.account_name
  `;

  const result = await client.query(query, [itemId]);
  return result.rows;
}

/**
 * Get account with full details (item info + holdings)
 * @param {Object} client - Database client
 * @param {number} accountId - Account ID
 * @returns {Promise<Object|null>} Account with full details
 */
async function findWithDetails(client, accountId) {
  const query = `
    SELECT 
      pa.*,
      pi.institution_name,
      pi.institution_id,
      pi.status as item_status,
      pi.last_sync,
      COUNT(h.id) as holdings_count,
      SUM(h.quantity * h.current_price) as total_value
    FROM plaid_accounts pa
    JOIN plaid_items pi ON pa.plaid_item_id = pi.id
    LEFT JOIN holdings h ON pa.id = h.plaid_account_id
    WHERE pa.id = $1
    GROUP BY pa.id, pi.id
  `;

  const result = await client.query(query, [accountId]);
  return result.rows[0] || null;
}

/**
 * Find accounts by type
 * @param {Object} client - Database client
 * @param {string} accountType - Account type (brokerage, ira, 401k, etc.)
 * @param {number} userId - Optional user ID filter
 * @returns {Promise<Array>} Array of matching accounts
 */
async function findByType(client, accountType, userId = null) {
  let query = `
    SELECT 
      pa.*,
      pi.institution_name,
      pi.user_id
    FROM plaid_accounts pa
    JOIN plaid_items pi ON pa.plaid_item_id = pi.id
    WHERE pa.account_type = $1 AND pa.is_active = true
  `;
  const values = [accountType];

  if (userId) {
    query += ' AND pi.user_id = $2';
    values.push(userId);
  }

  query += ' ORDER BY pi.institution_name, pa.account_name';

  const result = await client.query(query, values);
  return result.rows;
}

/**
 * Find accounts by currency
 * @param {Object} client - Database client
 * @param {string} currency - Currency code (USD, CAD, INR)
 * @param {number} userId - Optional user ID filter
 * @returns {Promise<Array>} Array of matching accounts
 */
async function findByCurrency(client, currency, userId = null) {
  let query = `
    SELECT 
      pa.*,
      pi.institution_name,
      pi.user_id
    FROM plaid_accounts pa
    JOIN plaid_items pi ON pa.plaid_item_id = pi.id
    WHERE pa.currency = $1 AND pa.is_active = true
  `;
  const values = [currency];

  if (userId) {
    query += ' AND pi.user_id = $2';
    values.push(userId);
  }

  query += ' ORDER BY pi.institution_name, pa.account_name';

  const result = await client.query(query, values);
  return result.rows;
}

/**
 * Get summary statistics for accounts
 * @param {Object} client - Database client
 * @param {number} userId - User ID
 * @returns {Promise<Object>} Statistics object
 */
async function getStatsByUserId(client, userId) {
  const query = `
    SELECT 
      COUNT(DISTINCT pa.id) as total_accounts,
      COUNT(DISTINCT pa.id) FILTER (WHERE pa.is_active = true) as active_accounts,
      COUNT(DISTINCT pi.id) as total_institutions,
      COUNT(DISTINCT pa.account_type) as account_types_count,
      COUNT(DISTINCT pa.currency) as currencies_count,
      jsonb_agg(DISTINCT pa.account_type) as account_types,
      jsonb_agg(DISTINCT pa.currency) as currencies
    FROM plaid_accounts pa
    JOIN plaid_items pi ON pa.plaid_item_id = pi.id
    WHERE pi.user_id = $1
  `;

  const result = await client.query(query, [userId]);
  return result.rows[0];
}

module.exports = {
  create,
  findById,
  findByPlaidAccountId,
  findByItemId,
  findByUserId,
  update,
  deactivate,
  activate,
  deleteById,
  deleteByItemId,
  countByItemId,
  findWithHoldingsCount,
  findWithDetails,
  findByType,
  findByCurrency,
  getStatsByUserId,
};
