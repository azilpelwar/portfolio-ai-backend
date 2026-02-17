/**
 * Email Transaction Parser Lambda Handler
 * 
 * Syncs bank transactions from Gmail emails using AI extraction
 */

const db = require('../../database/connection');
const GmailService = require('../gmail-auth/gmailService');
const AIExtractor = require('./aiExtractor');
const bankTransactionsModel = require('../../database/models/bankTransactions');

/**
 * Create a standardized API response
 */
function createResponse(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
      ...headers
    },
    body: JSON.stringify(body, null, 2)
  };
}

/**
 * Extract user ID from Clerk authorizer context
 * Supports both context.userId (set by our authorizer) and principalId (API Gateway / serverless-offline)
 */
function getUserId(event) {
  const authorizer = event.requestContext?.authorizer;
  const clerkUserId = authorizer?.userId ?? authorizer?.principalId;

  if (!clerkUserId) {
    throw new Error('User authentication required. Please provide valid JWT token.');
  }

  console.log('Using Clerk user ID from authorizer:', clerkUserId);
  return clerkUserId;
}

/**
 * Get or create bank account based on email sender
 */
async function getOrCreateBankAccount(userId, extractedData) {
  const bankName = extractedData.bankName || 'Unknown Bank';
  const accountKey = `${userId}_${bankName}_${extractedData.accountLast4 || 'default'}`;

  // Try to find existing account
  let account = await db.queryOne(
    `SELECT * FROM bank_accounts 
     WHERE user_id = $1 AND bank_name = $2 AND source = 'email'
     LIMIT 1`,
    [userId, bankName]
  );

  if (!account) {
    // Create new account
    const accountId = `bank_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
    
    account = await db.queryOne(
      `INSERT INTO bank_accounts 
       (id, user_id, bank_name, account_type, account_number_last4, currency, 
        source, source_metadata, current_balance)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        accountId,
        userId,
        bankName,
        extractedData.accountType || 'checking',
        extractedData.accountLast4,
        extractedData.currency || 'INR',
        'email',
        JSON.stringify({ emailSender: extractedData.emailFrom }),
        extractedData.balance || 0
      ]
    );

    console.log(`🆕 Created new bank account: ${accountId} for ${bankName}`);
  }

  return account;
}

/**
 * Manual trigger sync
 */
async function syncTransactions(event) {
  try {
    const userId = getUserId(event);
    
    // Parse request body
    let body = {};
    
    if (event.body) {
      // Handle empty string case
      const bodyStr = typeof event.body === 'string' ? event.body.trim() : String(event.body).trim();
      if (bodyStr === '' || bodyStr === '{}') {
        body = {};
      } else {
        try {
          body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
        } catch (error) {
          return createResponse(400, { 
            error: 'Invalid JSON', 
            message: `Request body must be valid JSON: ${error.message}`,
            receivedBody: event.body ? String(event.body).substring(0, 100) : 'empty'
          });
        }
      }
    }
    
    const { daysBack = 30 } = body;

    console.log(`🔄 Starting transaction sync for user: ${userId}, days: ${daysBack}`);

    // Fetch emails
    const gmailService = new GmailService();
    const emails = await gmailService.fetchBankEmails(userId, daysBack);

    if (emails.length === 0) {
      return createResponse(200, {
        success: true,
        emailsProcessed: 0,
        transactionsCreated: 0,
        message: 'No bank emails found'
      });
    }

    // Process emails with AI
    const aiExtractor = new AIExtractor();
    let transactionsCreated = 0;

    for (const email of emails) {
      try {
        // Check if already processed
        const existing = await bankTransactionsModel.getTransactionByEmailId(email.id);

        if (existing) {
          console.log(`⏭️  Skipping already processed email: ${email.id}`);
          continue;
        }

        // Extract transaction data using AI
        const extractedData = await aiExtractor.extractTransaction(email);

        if (!extractedData || extractedData.confidence < 0.7) {
          console.log(`⚠️  Low confidence extraction for email: ${email.id}`);
          continue;
        }

        // Get or create bank account
        const bankAccount = await getOrCreateBankAccount(userId, extractedData);

        // Create transaction using model
        await bankTransactionsModel.createTransaction(userId, {
          bankAccountId: bankAccount.id,
          transactionDate: extractedData.date,
          description: extractedData.description,
          amount: extractedData.amount,
          transactionType: extractedData.type,
          balanceAfter: extractedData.balance,
          sourceEmailId: email.id,
          rawText: email.body.substring(0, 500),
          confidenceScore: extractedData.confidence
        });

        // Update bank account balance
        if (extractedData.balance) {
          await db.queryOne(
            'UPDATE bank_accounts SET current_balance = $1, last_synced = CURRENT_TIMESTAMP WHERE id = $2',
            [extractedData.balance, bankAccount.id]
          );
        }

        transactionsCreated++;
        console.log(`✅ Created transaction from email: ${email.id}`);

      } catch (error) {
        console.error(`❌ Error processing email ${email.id}:`, error);
        // Continue with next email
      }
    }

    // Update sync status
    await db.queryOne(
      'UPDATE gmail_connections SET last_sync = CURRENT_TIMESTAMP WHERE user_id = $1',
      [userId]
    );

    return createResponse(200, {
      success: true,
      emailsProcessed: emails.length,
      transactionsCreated,
      message: `Synced ${transactionsCreated} transactions from ${emails.length} emails`
    });

  } catch (error) {
    console.error('❌ Sync error:', error);
    
    if (error.message.includes('authentication required')) {
      return createResponse(401, { error: 'Unauthorized', message: error.message });
    }
    
    if (error.message.includes('No active Gmail connection')) {
      return createResponse(400, { error: 'Gmail not connected', message: error.message });
    }
    
    if (error.message.includes('reconnect your Gmail account') || error.message.includes('refresh token')) {
      return createResponse(401, { 
        error: 'Gmail token expired', 
        message: error.message,
        requiresReconnect: true 
      });
    }
    
    return createResponse(500, { error: 'Transaction sync failed', message: error.message });
  }
}

/**
 * Get transactions
 */
async function getTransactions(event) {
  try {
    const userId = getUserId(event);

    const params = event.queryStringParameters || {};
    const { accountId, startDate, endDate } = params;
    const limitRaw = params.limit !== undefined ? params.limit : 100;
    const limitNum = parseInt(limitRaw, 10);
    const limit = Number.isNaN(limitNum) || limitNum < 1 ? 100 : Math.min(limitNum, 500);

    const transactions = await bankTransactionsModel.getUserTransactions(userId, {
      accountId,
      startDate,
      endDate,
      limit
    });

    return createResponse(200, { transactions });

  } catch (error) {
    console.error('❌ Get transactions error:', error);
    
    if (error.message.includes('authentication required')) {
      return createResponse(401, { error: 'Unauthorized', message: error.message });
    }
    
    return createResponse(500, { error: 'Failed to fetch transactions', message: error.message });
  }
}

/**
 * Get bank accounts
 */
async function getAccounts(event) {
  try {
    const userId = getUserId(event);

    const accounts = await db.queryRows(
      'SELECT * FROM bank_accounts WHERE user_id = $1 AND is_active = true ORDER BY created_at DESC',
      [userId]
    );

    return createResponse(200, { accounts });

  } catch (error) {
    console.error('❌ Get accounts error:', error);
    
    if (error.message.includes('authentication required')) {
      return createResponse(401, { error: 'Unauthorized', message: error.message });
    }
    
    return createResponse(500, { error: 'Failed to fetch accounts', message: error.message });
  }
}

/**
 * Main Lambda Handler
 */
exports.handler = async (event) => {
  console.log('Email Transaction Parser Handler - Event:', JSON.stringify(event, null, 2));
  
  try {
    // Handle CORS preflight
    if (event.httpMethod === 'OPTIONS') {
      return createResponse(200, { message: 'CORS preflight successful' });
    }

    const path = event.path || event.rawPath || event.requestPath || '';
    const httpMethod = event.httpMethod;

    // Route based on path and method
    if (path.includes('/sync') && httpMethod === 'POST') {
      return await syncTransactions(event);
    } else if (path.includes('/transactions') && httpMethod === 'GET') {
      return await getTransactions(event);
    } else if (path.includes('/accounts') && httpMethod === 'GET') {
      return await getAccounts(event);
    } else {
      return createResponse(404, { error: 'Not Found', message: 'Endpoint not found' });
    }

  } catch (error) {
    console.error('❌ Handler error:', error);
    return createResponse(500, { error: 'Internal server error', message: error.message });
  }
};

