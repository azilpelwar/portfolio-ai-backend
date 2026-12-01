/**
 * Gmail OAuth Lambda Handler
 * 
 * Handles Gmail OAuth flow: generate auth URL, handle callback, get status, disconnect
 */

const { requestSummary } = require('../../shared/request-log');
const { google } = require('googleapis');
const db = require('../../database/connection');
const usersModel = require('../../database/models/users');

// Gmail OAuth Config
const GMAIL_CLIENT_ID = process.env.GMAIL_CLIENT_ID;
const GMAIL_CLIENT_SECRET = process.env.GMAIL_CLIENT_SECRET;
const GMAIL_REDIRECT_URI = process.env.GMAIL_REDIRECT_URI;

// New Gmail connections are paused until the OAuth flow binds `state` to the signed-in
// session (today `state` is the raw user ID, so a crafted consent link could attach a
// Gmail account to the wrong user). Existing connections, status and disconnect still work.
const GMAIL_OAUTH_ENABLED = process.env.GMAIL_OAUTH_ENABLED === 'true';
const GMAIL_PAUSED_MESSAGE = 'Connecting a new Gmail account is temporarily unavailable.';

const oauth2Client = new google.auth.OAuth2(
  GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET,
  GMAIL_REDIRECT_URI
);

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
 */
function getUserId(event) {
  const clerkUserId = event.requestContext?.authorizer?.userId;
  
  if (!clerkUserId) {
    throw new Error('User authentication required. Please provide valid JWT token.');
  }
  
  console.log('Using Clerk user ID from authorizer:', clerkUserId);
  return clerkUserId;
}

/**
 * Generate Gmail Auth URL
 */
async function getAuthUrl(event) {
  try {
    // Validate user
    const userId = getUserId(event);

    if (!GMAIL_OAUTH_ENABLED) {
      return createResponse(503, { error: 'Service Unavailable', message: GMAIL_PAUSED_MESSAGE });
    }

    // Generate OAuth URL
    const scopes = [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/userinfo.email'
    ];

    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      state: userId, // Pass userId in state for callback
      prompt: 'consent' // Force to get refresh token
    });

    return createResponse(200, { authUrl });

  } catch (error) {
    console.error('❌ Error generating auth URL:', error);
    
    if (error.message.includes('authentication required')) {
      return createResponse(401, { error: 'Unauthorized', message: error.message });
    }
    
    return createResponse(500, { error: 'Failed to generate auth URL' });
  }
}

/**
 * Handle OAuth Callback
 */
async function handleCallback(event) {
  try {
    if (!GMAIL_OAUTH_ENABLED) {
      return createResponse(503, { error: 'Service Unavailable', message: GMAIL_PAUSED_MESSAGE });
    }

    const { code, state: userId } = event.queryStringParameters || {};

    if (!code || !userId) {
      return createResponse(400, { error: 'Missing code or state' });
    }

    // Validate user exists
    const user = await usersModel.getUserById(userId);
    if (!user) {
      console.error(`❌ User not found: ${userId}`);
      return createResponse(404, { error: 'User not found', message: 'Invalid user ID in callback state' });
    }

    // Exchange code for tokens
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    // Get user's email
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const { data } = await oauth2.userinfo.get();

    // Store in database
    const connectionId = `gmail_${userId}_${Date.now()}`;
    const expiryDate = new Date(tokens.expiry_date);

    await db.queryOne(
      `INSERT INTO gmail_connections 
       (id, user_id, email_address, access_token, refresh_token, token_expiry, sync_status)
       VALUES ($1, $2, $3, $4, $5, $6, 'active')
       ON CONFLICT (user_id) 
       DO UPDATE SET 
         email_address = $3,
         access_token = $4,
         refresh_token = $5,
         token_expiry = $6,
         is_active = true,
         sync_status = 'active',
         updated_at = CURRENT_TIMESTAMP`,
      [connectionId, userId, data.email, tokens.access_token, tokens.refresh_token, expiryDate]
    );

    console.log(`✅ Gmail connected for user: ${userId}, email: ${data.email}`);

    // Return HTML page that closes popup and notifies parent
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const successHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Gmail Connected</title>
  <meta charset="utf-8">
</head>
<body>
  <script>
    // Notify parent window
    if (window.opener) {
      window.opener.postMessage({
        type: 'GMAIL_OAUTH_CALLBACK',
        success: true,
        email: '${data.email}'
      }, '${frontendUrl}');
    }
    // Close popup
    setTimeout(function() {
      window.close();
    }, 500);
  </script>
  <div style="text-align: center; padding: 50px; font-family: Arial, sans-serif;">
    <h2>Gmail Connected Successfully!</h2>
    <p>This window will close automatically...</p>
  </div>
</body>
</html>`;

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'text/html',
        'Access-Control-Allow-Origin': '*'
      },
      body: successHtml
    };

  } catch (error) {
    console.error('❌ OAuth callback error:', error);
    
    // Return HTML page with error that closes popup
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const errorHtml = `
<!DOCTYPE html>
<html>
<head>
  <title>Gmail Connection Failed</title>
  <meta charset="utf-8">
</head>
<body>
  <script>
    // Notify parent window
    if (window.opener) {
      window.opener.postMessage({
        type: 'GMAIL_OAUTH_CALLBACK',
        success: false,
        error: '${error.message.replace(/'/g, "\\'")}'
      }, '${frontendUrl}');
    }
    // Close popup
    setTimeout(function() {
      window.close();
    }, 2000);
  </script>
  <div style="text-align: center; padding: 50px; font-family: Arial, sans-serif;">
    <h2 style="color: red;">Connection Failed</h2>
    <p>${error.message}</p>
    <p>This window will close automatically...</p>
  </div>
</body>
</html>`;

    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'text/html',
        'Access-Control-Allow-Origin': '*'
      },
      body: errorHtml
    };
  }
}

/**
 * Get Connection Status
 */
async function getStatus(event) {
  try {
    const userId = getUserId(event);

    const connection = await db.queryOne(
      'SELECT email_address, is_active, last_sync, sync_status FROM gmail_connections WHERE user_id = $1',
      [userId]
    );

    // Explicitly check if connection exists and is active
    // Handle both boolean false and null/undefined cases
    const isActive = connection?.is_active === true;
    
    if (!connection || !isActive) {
      return createResponse(200, { 
        connected: false,
        email: connection?.email_address || null,
        isActive: false,
        status: connection?.sync_status || null,
        lastSync: connection?.last_sync || null
      });
    }

    return createResponse(200, {
      connected: true,
      email: connection.email_address,
      isActive: true,
      lastSync: connection.last_sync,
      status: connection.sync_status
    });

  } catch (error) {
    console.error('❌ Error getting status:', error);
    
    if (error.message.includes('authentication required')) {
      return createResponse(401, { error: 'Unauthorized', message: error.message });
    }
    
    return createResponse(500, { error: 'Failed to get connection status' });
  }
}

/**
 * Disconnect Gmail
 */
async function disconnect(event) {
  try {
    const userId = getUserId(event);

    await db.queryOne(
      'UPDATE gmail_connections SET is_active = false, sync_status = \'disconnected\' WHERE user_id = $1',
      [userId]
    );

    return createResponse(200, { success: true, message: 'Gmail disconnected successfully' });

  } catch (error) {
    console.error('❌ Disconnect error:', error);
    
    if (error.message.includes('authentication required')) {
      return createResponse(401, { error: 'Unauthorized', message: error.message });
    }
    
    return createResponse(500, { error: 'Failed to disconnect Gmail' });
  }
}

/**
 * Main Lambda Handler
 */
exports.handler = async (event) => {
  console.log('Gmail Auth Handler - Event (summary):', JSON.stringify(requestSummary(event)));
  
  try {
    // Handle CORS preflight
    if (event.httpMethod === 'OPTIONS') {
      return createResponse(200, { message: 'CORS preflight successful' });
    }

    const path = event.path || event.rawPath || '';
    const httpMethod = event.httpMethod;

    // Route based on path and method
    if (path.includes('/auth-url') && httpMethod === 'GET') {
      return await getAuthUrl(event);
    } else if (path.includes('/callback') && httpMethod === 'GET') {
      return await handleCallback(event);
    } else if (path.includes('/status') && httpMethod === 'GET') {
      return await getStatus(event);
    } else if (path.includes('/disconnect') && (httpMethod === 'POST' || httpMethod === 'DELETE')) {
      return await disconnect(event);
    } else {
      return createResponse(404, { error: 'Not Found', message: 'Endpoint not found' });
    }

  } catch (error) {
    console.error('❌ Handler error:', error);
    return createResponse(500, { error: 'Internal server error' });
  }
};

