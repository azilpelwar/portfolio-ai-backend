const { Configuration, PlaidApi, PlaidEnvironments } = require('plaid');
const { getPool } = require('../../database/connection');
const PlaidItems = require('../../database/models/plaidItems');
const PlaidAccounts = require('../../database/models/plaidAccounts');
const Holdings = require('../../database/models/holdings');

// Initialize Plaid client
const configuration = new Configuration({
  basePath: PlaidEnvironments[process.env.PLAID_ENV || 'sandbox'],
  baseOptions: {
    headers: {
      'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID,
      'PLAID-SECRET': process.env.PLAID_SECRET,
    },
  },
});

const plaidClient = new PlaidApi(configuration);

// Helper: Response with CORS headers
const response = (statusCode, body) => ({
  statusCode,
  headers: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Credentials': true,
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  },
  body: JSON.stringify(body),
});

// Helper: Extract user ID from JWT token
const getUserIdFromToken = (event) => {
  // Extract from authorizer context (set by your auth Lambda)
  if (event.requestContext && event.requestContext.authorizer && event.requestContext.authorizer.userId) {
    return event.requestContext.authorizer.userId;
  }
  
  // Fallback: Parse JWT manually if needed
  const authHeader = event.headers.Authorization || event.headers.authorization;
  if (!authHeader) throw new Error('No authorization header');
  
  const token = authHeader.replace('Bearer ', '');
  // Decode JWT and extract user_id
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
  return payload.user_id || payload.sub;
};

/**
 * Main Lambda Handler
 * Handles all Plaid-related operations via action parameter
 */
exports.handler = async (event) => {
  console.log('Plaid Integration Event:', JSON.stringify(event, null, 2));
  
  try {
    const body = JSON.parse(event.body || '{}');
    const action = body.action || event.queryStringParameters?.action;
    const userId = getUserIdFromToken(event);
    
    console.log(`Action: ${action}, User ID: ${userId}`);
    
    switch (action) {
      case 'create_link_token':
        return await createLinkToken(userId);
        
      case 'exchange_token':
        return await exchangePublicToken(userId, body.public_token);
        
      case 'sync_holdings':
        return await syncHoldings(userId, body.item_id);
        
      case 'sync_all':
        return await syncAllHoldings(userId);
        
      case 'get_institutions':
        return await getConnectedInstitutions(userId);
        
      case 'disconnect':
        return await disconnectInstitution(userId, body.item_id);
        
      case 'get_accounts':
        return await getAccountsForItem(userId, body.item_id);
        
      default:
        return response(400, { error: 'Invalid action', action });
    }
  } catch (error) {
    console.error('Handler Error:', error);
    return response(500, { 
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
};

/**
 * ACTION 1: Create Link Token
 * Called when user clicks "Connect with Plaid" button
 * Returns token needed to initialize Plaid Link modal
 */
async function createLinkToken(userId) {
  try {
    // Log configuration (without sensitive data)
    console.log('Plaid configuration:', {
      environment: process.env.PLAID_ENV,
      clientIdSet: !!process.env.PLAID_CLIENT_ID,
      secretSet: !!process.env.PLAID_SECRET,
      redirectUri: process.env.PLAID_REDIRECT_URI,
      clientIdPrefix: process.env.PLAID_CLIENT_ID?.substring(0, 8) + '...'
    });
    
    const request = {
      user: {
        client_user_id: userId.toString(),
      },
      client_name: 'Portfolio AI',
      products: ['investments'],
      country_codes: ['US', 'CA'], // Add 'GB' for UK if needed
      language: 'en',
      redirect_uri: process.env.PLAID_REDIRECT_URI,
    };
    
    const createTokenResponse = await plaidClient.linkTokenCreate(request);
    const linkToken = createTokenResponse.data.link_token;
    
    console.log('Link token created successfully');
    
    return response(200, {
      link_token: linkToken,
      expiration: createTokenResponse.data.expiration,
    });
  } catch (error) {
    console.error('Create link token error:', JSON.stringify({
      message: error.message,
      status: error.response?.status,
      statusText: error.response?.statusText,
      data: error.response?.data,
      plaidError: error.response?.data?.error_code,
      plaidMessage: error.response?.data?.error_message
    }, null, 2));
    throw new Error(`Failed to create Plaid link token: ${error.response?.data?.error_message || error.message}`);
  }
}

/**
 * ACTION 2: Exchange Public Token
 * Called after user successfully connects institution via Plaid Link
 * Exchanges temporary public_token for permanent access_token
 * Stores institution and discovers accounts
 */
async function exchangePublicToken(userId, publicToken) {
  if (!publicToken) {
    throw new Error('public_token is required');
  }
  
  const client = await getPool().connect();
  
  try {
    await client.query('BEGIN');
    
    // Exchange public token for access token
    const exchangeResponse = await plaidClient.itemPublicTokenExchange({
      public_token: publicToken,
    });
    
    const accessToken = exchangeResponse.data.access_token;
    const itemId = exchangeResponse.data.item_id;
    
    console.log('Token exchanged. Item ID:', itemId);
    
    // Get institution info
    const itemResponse = await plaidClient.itemGet({
      access_token: accessToken,
    });
    
    const institution = itemResponse.data.item.institution_id;
    
    // Get institution name
    const instResponse = await plaidClient.institutionsGetById({
      institution_id: institution,
      country_codes: ['US', 'CA'],
    });
    
    const institutionName = instResponse.data.institution.name;
    
    // Store Plaid item in database
    const plaidItem = await PlaidItems.create(client, {
      user_id: userId,
      plaid_item_id: itemId,
      institution_name: institutionName,
      institution_id: institution,
      access_token: accessToken, // In production, encrypt this!
      status: 'active',
    });
    
    console.log('Plaid item created:', plaidItem.id);
    
    // Get accounts for this item
    const accountsResponse = await plaidClient.accountsGet({
      access_token: accessToken,
    });
    
    const accounts = accountsResponse.data.accounts;
    console.log(`Found ${accounts.length} accounts`);
    
    // Store each account
    const createdAccounts = [];
    for (const account of accounts) {
      // Only process investment accounts
      if (account.type === 'investment' || account.subtype === 'brokerage' || 
          account.subtype === 'ira' || account.subtype === '401k') {
        
        const plaidAccount = await PlaidAccounts.create(client, {
          plaid_item_id: plaidItem.id,
          plaid_account_id: account.account_id,
          account_name: account.name,
          account_type: account.subtype || account.type,
          mask: account.mask,
          currency: account.balances.iso_currency_code || 'USD',
        });
        
        createdAccounts.push({
          id: plaidAccount.id,
          name: account.name,
          type: account.subtype || account.type,
          mask: account.mask,
        });
      }
    }
    
    await client.query('COMMIT');
    
    // Trigger initial holdings sync
    await syncHoldingsForItem(accessToken, plaidItem.id, createdAccounts, client);
    
    return response(200, {
      success: true,
      item_id: plaidItem.id,
      institution: institutionName,
      accounts: createdAccounts,
      message: `Connected to ${institutionName} with ${createdAccounts.length} investment account(s)`,
    });
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Exchange token error:', JSON.stringify({
      message: error.message,
      status: error.response?.status,
      plaidError: error.response?.data?.error_code,
      plaidMessage: error.response?.data?.error_message,
      details: error.response?.data
    }, null, 2));
    throw new Error(`Failed to exchange token: ${error.response?.data?.error_message || error.message}`);
  } finally {
    client.release();
  }
}

/**
 * ACTION 3: Sync Holdings for Specific Item
 * Syncs holdings from one connected institution
 */
async function syncHoldings(userId, itemId) {
  if (!itemId) {
    throw new Error('item_id is required');
  }
  
  const client = await getPool().connect();
  
  try {
    // Get Plaid item
    const item = await PlaidItems.findById(client, itemId);
    if (!item || item.user_id !== userId) {
      throw new Error('Item not found or access denied');
    }
    
    // Get accounts for this item
    const accounts = await PlaidAccounts.findByItemId(client, itemId);
    
    // Sync holdings
    await syncHoldingsForItem(item.access_token, itemId, accounts, client);
    
    return response(200, {
      success: true,
      message: `Synced holdings for ${item.institution_name}`,
      accounts_synced: accounts.length,
    });
    
  } catch (error) {
    console.error('Sync holdings error:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * ACTION 4: Sync All Holdings
 * Syncs holdings from ALL connected institutions for user
 */
async function syncAllHoldings(userId) {
  const client = await getPool().connect();
  
  try {
    // Get all active items for user
    const items = await PlaidItems.findByUserId(client, userId);
    
    if (items.length === 0) {
      return response(200, {
        success: true,
        message: 'No connected institutions to sync',
        items_synced: 0,
      });
    }
    
    let totalAccounts = 0;
    
    // Sync each item
    for (const item of items) {
      const accounts = await PlaidAccounts.findByItemId(client, item.id);
      await syncHoldingsForItem(item.access_token, item.id, accounts, client);
      totalAccounts += accounts.length;
    }
    
    return response(200, {
      success: true,
      message: `Synced ${items.length} institution(s) with ${totalAccounts} account(s)`,
      items_synced: items.length,
      accounts_synced: totalAccounts,
    });
    
  } catch (error) {
    console.error('Sync all holdings error:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * ACTION 5: Get Connected Institutions
 * Returns list of all institutions user has connected
 */
async function getConnectedInstitutions(userId) {
  const client = await getPool().connect();
  
  try {
    const items = await PlaidItems.findByUserId(client, userId);
    
    const institutions = await Promise.all(
      items.map(async (item) => {
        const accounts = await PlaidAccounts.findByItemId(client, item.id);
        return {
          item_id: item.id,
          institution_name: item.institution_name,
          institution_id: item.institution_id,
          status: item.status,
          connected_at: item.created_at,
          last_synced: item.last_sync,
          accounts: accounts.map(acc => ({
            account_id: acc.id,
            account_name: acc.account_name,
            account_type: acc.account_type,
            mask: acc.mask,
            currency: acc.currency,
          })),
        };
      })
    );
    
    return response(200, {
      institutions,
      total: institutions.length,
    });
    
  } catch (error) {
    console.error('Get institutions error:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * ACTION 6: Disconnect Institution
 * Removes connection to a Plaid institution
 */
async function disconnectInstitution(userId, itemId) {
  if (!itemId) {
    throw new Error('item_id is required');
  }
  
  const client = await getPool().connect();
  
  try {
    await client.query('BEGIN');
    
    // Get item
    const item = await PlaidItems.findById(client, itemId);
    if (!item || item.user_id !== userId) {
      throw new Error('Item not found or access denied');
    }
    
    // Remove access from Plaid
    try {
      await plaidClient.itemRemove({
        access_token: item.access_token,
      });
    } catch (plaidError) {
      console.warn('Plaid item removal warning:', plaidError);
      // Continue even if Plaid removal fails
    }
    
    // Delete holdings associated with accounts from this item
    const accounts = await PlaidAccounts.findByItemId(client, itemId);
    for (const account of accounts) {
      await client.query(
        'DELETE FROM holdings WHERE plaid_account_id = $1',
        [account.id]
      );
    }
    
    // Delete accounts
    await client.query('DELETE FROM plaid_accounts WHERE plaid_item_id = $1', [itemId]);
    
    // Delete item
    await client.query('DELETE FROM plaid_items WHERE id = $1', [itemId]);
    
    await client.query('COMMIT');
    
    return response(200, {
      success: true,
      message: `Disconnected from ${item.institution_name}`,
    });
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Disconnect institution error:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * ACTION 7: Get Accounts for Item
 * Returns accounts for a specific institution
 */
async function getAccountsForItem(userId, itemId) {
  if (!itemId) {
    throw new Error('item_id is required');
  }
  
  const client = await getPool().connect();
  
  try {
    // Verify ownership
    const item = await PlaidItems.findById(client, itemId);
    if (!item || item.user_id !== userId) {
      throw new Error('Item not found or access denied');
    }
    
    const accounts = await PlaidAccounts.findByItemId(client, itemId);
    
    return response(200, {
      institution: item.institution_name,
      accounts: accounts.map(acc => ({
        account_id: acc.id,
        account_name: acc.account_name,
        account_type: acc.account_type,
        mask: acc.mask,
        currency: acc.currency,
      })),
    });
    
  } catch (error) {
    console.error('Get accounts error:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Helper: Sync Holdings for a Plaid Item
 * Fetches holdings from Plaid and stores in database
 */
async function syncHoldingsForItem(accessToken, plaidItemId, accounts, client) {
  try {
    // Get holdings from Plaid
    const holdingsResponse = await plaidClient.investmentsHoldingsGet({
      access_token: accessToken,
    });
    
    const holdings = holdingsResponse.data.holdings;
    const securities = holdingsResponse.data.securities;
    
    console.log(`Syncing ${holdings.length} holdings across ${accounts.length} accounts`);
    
    // Create map of account_id -> our DB account_id
    const accountMap = {};
    accounts.forEach(acc => {
      accountMap[acc.plaid_account_id] = acc.id;
    });
    
    // Create map of security_id -> security details
    const securityMap = {};
    securities.forEach(sec => {
      securityMap[sec.security_id] = sec;
    });
    
    // Get the item to access user_id
    const item = await PlaidItems.findById(client, plaidItemId);
    
    // Process each holding
    for (const holding of holdings) {
      const ourAccountId = accountMap[holding.account_id];
      if (!ourAccountId) continue; // Skip non-investment accounts
      
      const security = securityMap[holding.security_id];
      if (!security) continue;
      
      const symbol = security.ticker_symbol;
      if (!symbol) continue; // Skip holdings without ticker
      
      // Check if holding already exists
      const existingQuery = await client.query(
        `SELECT id FROM holdings 
         WHERE plaid_account_id = $1 AND symbol = $2 AND broker_source = 'plaid'`,
        [ourAccountId, symbol]
      );
      
      const shares = parseFloat(holding.quantity) || 0;
      const currentPrice = parseFloat(holding.institution_price) || 0;
      const averagePrice = currentPrice; // Use current price as average for Plaid holdings
      const totalInvested = shares * averagePrice;
      const currentValue = shares * currentPrice;
      const pnl = currentValue - totalInvested;
      
      if (existingQuery.rows.length > 0) {
        // Update existing holding
        await client.query(
          `UPDATE holdings 
           SET shares = $1, 
               current_price = $2,
               average_price = $3,
               currency = $4,
               company_name = $5,
               total_invested = $6,
               current_value = $7,
               pnl = $8,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $9`,
          [
            shares,
            currentPrice,
            averagePrice,
            holding.iso_currency_code || 'USD',
            security.name,
            totalInvested,
            currentValue,
            pnl,
            existingQuery.rows[0].id,
          ]
        );
      } else {
        // Insert new holding - get account name from plaid_accounts
        const accountInfo = await client.query(
          'SELECT account_name FROM plaid_accounts WHERE id = $1',
          [ourAccountId]
        );
        
        const accountName = accountInfo.rows[0]?.account_name || 'Unknown Account';
        
        await client.query(
          `INSERT INTO holdings 
           (user_id, symbol, company_name, shares, average_price, current_price, currency, 
            broker_source, plaid_account_id, account_name, institution_name,
            total_invested, current_value, pnl)
           VALUES 
           ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            item.user_id,
            symbol,
            security.name,
            shares,
            averagePrice,
            currentPrice,
            holding.iso_currency_code || 'USD',
            'plaid',
            ourAccountId,
            accountName,
            item.institution_name,
            totalInvested,
            currentValue,
            pnl,
          ]
        );
      }
    }
    
    // Update last_sync timestamp
    await client.query(
      'UPDATE plaid_items SET last_sync = CURRENT_TIMESTAMP WHERE id = $1',
      [plaidItemId]
    );
    
    console.log(`Successfully synced holdings for item ${plaidItemId}`);
    
  } catch (error) {
    console.error('Sync holdings for item error:', JSON.stringify({
      message: error.message,
      status: error.response?.status,
      plaidError: error.response?.data?.error_code,
      plaidMessage: error.response?.data?.error_message
    }, null, 2));
    throw new Error(`Failed to sync holdings: ${error.response?.data?.error_message || error.message}`);
  }
}

