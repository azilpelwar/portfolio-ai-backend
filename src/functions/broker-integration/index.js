/**
 * Kite (Zerodha) Broker Integration API
 * 
 * Handles OAuth flow and portfolio synchronization for Kite Connect API
 * Uses PostgreSQL for data persistence
 */

const usersModel = require('../../database/models/users');
const portfoliosModel = require('../../database/models/portfolios');
const holdingsModel = require('../../database/models/holdings');
const brokersModel = require('../../database/models/brokers');
const axios = require('axios');
const crypto = require('crypto');
const Joi = require('joi');

// Kite Connect API configuration
const KITE_CONFIG = {
    baseUrl: 'https://api.kite.trade',
    loginUrl: 'https://kite.trade/connect/login',
    apiKey: process.env.KITE_API_KEY,
    apiSecret: process.env.KITE_API_SECRET,
    redirectUrl: process.env.KITE_REDIRECT_URL || 'https://capitalpulse.app/auth/kite/callback'
};

// Rate limiting configuration
const RATE_LIMIT_DELAY = 100; // 100ms between requests
const MAX_RETRIES = 3;
const RETRY_DELAY = 2000; // 2 seconds between retries

// Encryption key for storing tokens (must be 32 bytes for AES-256)
if (!process.env.TOKEN_ENCRYPTION_KEY) {
    throw new Error(
        'TOKEN_ENCRYPTION_KEY environment variable is required. ' +
        'Generate one with: openssl rand -hex 32'
    );
}

const ENCRYPTION_KEY = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY, 'hex');

// Validate key length
if (ENCRYPTION_KEY.length !== 32) {
    throw new Error(
        `TOKEN_ENCRYPTION_KEY must be exactly 32 bytes (64 hex characters). ` +
        `Current length: ${ENCRYPTION_KEY.length} bytes. ` +
        `Generate a valid key with: openssl rand -hex 32`
    );
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Create a standardized API response
 */
function createResponse(statusCode, body, headers = {}) {
    return {
        statusCode,
        headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token,X-User-ID',
            'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
            ...headers
        },
        body: JSON.stringify(body, null, 2)
    };
}

/**
 * Extract user ID from Clerk authorizer context
 * Falls back to X-User-ID header for local testing
 */
function extractUserId(event) {
    // Primary: Get from Clerk authorizer context (production)
    const clerkUserId = event.requestContext?.authorizer?.userId;
    
    if (clerkUserId) {
        console.log('Using Clerk user ID from authorizer:', clerkUserId);
        return clerkUserId;
    }
    
    // Fallback: X-User-ID header for local testing
    const headerUserId = event.headers['X-User-ID'] || event.headers['x-user-id'];
    
    if (headerUserId) {
        console.warn('Using X-User-ID header for local testing - not for production!');
        return headerUserId;
    }
    
    throw new Error('User authentication required. Please provide valid JWT token.');
}

/**
 * Encrypt sensitive data for storage
 */
function encrypt(text) {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', ENCRYPTION_KEY, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
}

/**
 * Decrypt sensitive data
 */
function decrypt(encryptedData) {
    const textParts = encryptedData.split(':');
    const iv = Buffer.from(textParts.shift(), 'hex');
    const encryptedText = textParts.join(':');
    const decipher = crypto.createDecipheriv('aes-256-cbc', ENCRYPTION_KEY, iv);
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
}

/**
 * Generate a secure state parameter for OAuth
 */
function generateState(userId, brokerType = 'kite') {
    const timestamp = Date.now();
    const randomString = crypto.randomBytes(16).toString('hex');
    return Buffer.from(`${userId}:${timestamp}:${randomString}:${brokerType}`).toString('base64');
}

/**
 * Validate and extract state parameter
 */
function validateState(state) {
    if (!state || state.trim() === '') {
        throw new Error('State parameter is required for secure OAuth flow');
    }
    
    try {
        const decoded = Buffer.from(state, 'base64').toString('utf8');
        const [userId, timestamp, randomString, brokerType] = decoded.split(':');
        
        if (!userId || !timestamp || !randomString) {
            throw new Error('State parameter format is invalid');
        }
        
        // Check if state is not older than 10 minutes
        const stateAge = Date.now() - parseInt(timestamp);
        if (stateAge > 10 * 60 * 1000) {
            throw new Error('State parameter expired (session timeout)');
        }
        
        return { 
            userId, 
            timestamp, 
            randomString, 
            brokerType: brokerType || 'kite'
        };
    } catch (error) {
        if (error.message.includes('State parameter')) {
            throw error;
        }
        throw new Error('Invalid state parameter format');
    }
}

/**
 * Delay execution for rate limiting
 */
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Make authenticated request to Kite API with retry logic
 */
async function makeKiteRequest(endpoint, accessToken, options = {}) {
    console.log('Making Kite API request:', endpoint);
    
    const config = {
        method: 'GET',
        url: `${KITE_CONFIG.baseUrl}${endpoint}`,
        headers: {
            'Authorization': `token ${KITE_CONFIG.apiKey}:${accessToken}`,
            'X-Kite-Version': '3',
            'User-Agent': 'Portfolio-AI-Backend/1.0.0'
        },
        timeout: 10000,
        ...options
    };

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            const response = await axios(config);
            return response.data;
        } catch (error) {
            console.error(`Kite API request attempt ${attempt} failed:`, error.message);
            
            if (error.response) {
                const status = error.response.status;
                
                // Don't retry on authentication errors
                if (status === 401 || status === 403) {
                    throw new Error('Authentication failed. Please reconnect your Kite account.');
                }
                
                // Don't retry on client errors (except rate limits)
                if (status >= 400 && status < 500 && status !== 429) {
                    throw new Error(`Kite API error: ${error.response.data?.message || error.message}`);
                }
            }
            
            // Retry on network errors and rate limits
            if (attempt < MAX_RETRIES) {
                await delay(RETRY_DELAY * attempt);
                continue;
            }
            
            throw error;
        }
    }
}

/**
 * Transform Kite holding to our database schema
 */
function transformKiteHolding(kiteHolding) {
    // Map common Kite instruments to standard symbols
    const symbolMapping = {
        'RELIANCE': 'RELIANCE.NS',
        'TCS': 'TCS.NS',
        'HDFCBANK': 'HDFCBANK.NS',
        'INFY': 'INFY.NS',
        'ICICIBANK': 'ICICIBANK.NS'
    };

    const symbol = symbolMapping[kiteHolding.tradingsymbol] || `${kiteHolding.tradingsymbol}.NS`;
    
    return {
        symbol,
        companyName: kiteHolding.tradingsymbol,
        shares: kiteHolding.quantity || 0,
        averagePrice: kiteHolding.average_price || 0,
        currentPrice: kiteHolding.last_price || kiteHolding.average_price || 0,
        currency: 'INR',
        brokerSource: 'kite',
        exchange: kiteHolding.exchange || 'NSE',
        instrumentToken: kiteHolding.instrument_token ? String(kiteHolding.instrument_token) : null,
        isin: kiteHolding.isin,
        product: kiteHolding.product,
        dayChange: kiteHolding.day_change || 0,
        dayChangePercent: kiteHolding.day_change_percentage || 0
    };
}

// ============================================================================
// VALIDATION SCHEMAS
// ============================================================================

const authRequestSchema = Joi.object({
    redirectUrl: Joi.string().uri().optional()
});

const callbackRequestSchema = Joi.object({
    request_token: Joi.string().required(),
    state: Joi.string().allow('', null).optional()
});

// ============================================================================
// BROKER INTEGRATION FUNCTIONS
// ============================================================================

/**
 * Initiate broker OAuth flow
 */
async function initiateAuth(event) {
    try {
        const userId = extractUserId(event);
        
        // Validate request body
        const body = event.body ? JSON.parse(event.body) : {};
        const { error, value } = authRequestSchema.validate(body);
        if (error) {
            return createResponse(400, {
                error: 'Invalid request',
                details: error.details[0].message
            });
        }

        // Extract broker type from path or default to kite
        const path = event.path || event.rawPath || '';
        const brokerType = path.includes('/broker/kite/') ? 'kite' : 'kite';

        // Generate state parameter for security
        const state = generateState(userId, brokerType);
        
        return await initiateKiteAuth(userId, state);
        
    } catch (error) {
        console.error('Error initiating auth:', error);
        return createResponse(500, {
            error: 'Failed to initiate authentication',
            details: error.message
        });
    }
}

/**
 * Initiate Kite OAuth flow
 */
async function initiateKiteAuth(userId, state) {
    try {
        // Build Kite OAuth URL
        const authUrl = new URL(KITE_CONFIG.loginUrl);
        authUrl.searchParams.set('api_key', KITE_CONFIG.apiKey);
        authUrl.searchParams.set('v', '3');
        authUrl.searchParams.set('state', state);
        
        console.log(`Generated Kite auth URL for user ${userId}`);
        
        return createResponse(200, {
            success: true,
            brokerType: 'kite',
            authUrl: authUrl.toString(),
            state,
            redirectUrl: KITE_CONFIG.redirectUrl,
            message: 'Redirect user to authUrl to complete Kite authorization'
        });
        
    } catch (error) {
        console.error('Error initiating Kite auth:', error);
        throw error;
    }
}

/**
 * Handle OAuth callback specifically for Kite Connect
 */
async function handleKiteSpecificCallback(event) {
    try {
        console.log('Processing Kite OAuth callback');
        
        // Parse request body
        let body = {};
        if (event.body) {
            try {
                body = JSON.parse(event.body);
            } catch (parseError) {
                return createResponse(400, {
                    error: 'Invalid JSON in request body',
                    details: parseError.message
                });
            }
        }
        
        // Also check query parameters
        const queryParams = event.queryStringParameters || {};
        const combinedParams = { ...body, ...queryParams };
        
        // Validate request
        const { error, value } = callbackRequestSchema.validate(combinedParams);
        if (error) {
            return createResponse(400, {
                error: 'Invalid callback request',
                details: error.details[0].message
            });
        }

        const { request_token, state } = value;
        
        // Extract user ID from JWT (via authorizer context)
        let userId = extractUserId(event);
        
        // If extraction fails, try state parameter as fallback
        if (!userId && state && state.trim() !== '') {
            try {
                const stateData = validateState(state);
                userId = stateData.userId;
            } catch (stateError) {
                console.warn('State validation failed:', stateError.message);
            }
        }
        
        // Final check
        if (!userId) {
            return createResponse(400, {
                error: 'User identification required',
                details: 'Valid JWT token or state parameter must be provided'
            });
        }
        
        return await handleKiteCallback(userId, request_token, state);
        
    } catch (error) {
        console.error('Error handling Kite callback:', error);
        return createResponse(500, {
            error: 'Failed to complete Kite authentication',
            details: error.message
        });
    }
}

/**
 * Handle OAuth callback from Kite
 */
async function handleKiteCallback(userId, requestToken, state) {
    try {
        // Validate Kite configuration
        if (!KITE_CONFIG.apiKey || !KITE_CONFIG.apiSecret) {
            return createResponse(500, {
                error: 'Kite API configuration missing',
                details: 'Kite API key or secret is not configured'
            });
        }
        
        if (!requestToken) {
            return createResponse(400, {
                error: 'Missing request token',
                details: 'Request token is required for Kite authentication'
            });
        }
        
        // Exchange request token for access token
        const tokenData = {
            api_key: KITE_CONFIG.apiKey,
            request_token: requestToken,
            checksum: crypto
                .createHash('sha256')
                .update(KITE_CONFIG.apiKey + requestToken + KITE_CONFIG.apiSecret)
                .digest('hex')
        };
        
        const tokenResponse = await axios.post(
            `${KITE_CONFIG.baseUrl}/session/token`,
            tokenData,
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                timeout: 10000
            }
        );
        
        const { access_token, user_id, user_name, email } = tokenResponse.data.data;
        
        // Validate we got required data from Kite
        if (!access_token) {
            throw new Error('No access token received from Kite API');
        }
        
        // Check if user exists in database
        const user = await usersModel.getUserById(userId);
        if (!user) {
            throw new Error(`User ${userId} does not exist. Please create user account first.`);
        }
        
        // Encrypt and store the access token
        const encryptedToken = encrypt(access_token);
        
        await brokersModel.connectBroker(userId, 'kite', {
            accessTokenEncrypted: encryptedToken,
            brokerUserId: user_id || null,
            brokerUserName: user_name || null,
            brokerEmail: email || null
        });
        
        console.log(`Kite account connected for user ${userId}, Kite user: ${user_name}`);
        
        return createResponse(200, {
            success: true,
            brokerType: 'kite',
            message: 'Kite account connected successfully',
            broker: {
                kiteUserId: user_id || null,
                userName: user_name || null,
                email: email || null,
                connectedAt: new Date().toISOString()
            }
        });
        
    } catch (error) {
        console.error('Error handling Kite callback:', error);
        
        if (error.response) {
            const status = error.response.status;
            const responseData = error.response.data;
            
            if (status === 403) {
                return createResponse(400, {
                    error: 'Kite authentication failed',
                    details: 'Invalid API credentials or request token',
                    kiteError: responseData?.message || responseData?.error_type || 'Unknown error'
                });
            }
            
            if (status === 400) {
                return createResponse(400, {
                    error: 'Invalid Kite request',
                    details: responseData?.message || 'Bad request to Kite API'
                });
            }
        }
        
        throw error;
    }
}

/**
 * Fetch and sync holdings from Kite
 */
async function syncHoldings(event) {
    console.log('Starting holdings sync');
    
    try {
        const userId = extractUserId(event);
        
        // Get broker connection
        const brokerConnection = await brokersModel.getBrokerConnection(userId, 'kite');
        
        if (!brokerConnection || !brokerConnection.connected) {
            return createResponse(400, {
                error: 'Kite account not connected',
                message: 'Please connect your Kite account first'
            });
        }
        
        // Decrypt access token
        const accessToken = decrypt(brokerConnection.access_token_encrypted);
        
        // Fetch holdings from Kite
        const kiteResponse = await makeKiteRequest('/portfolio/holdings', accessToken);
        
        if (!kiteResponse.data || !Array.isArray(kiteResponse.data)) {
            throw new Error('Invalid response from Kite API');
        }
        
        const kiteHoldings = kiteResponse.data;
        console.log(`Retrieved ${kiteHoldings.length} holdings from Kite`);
        
        // Get or create default portfolio
        const portfolio = await portfoliosModel.getOrCreateDefaultPortfolio(userId);
        
        // Delete existing Kite holdings
        await holdingsModel.deleteHoldingsByBroker(userId, 'kite');
        
        // Transform and store holdings
        const syncedHoldings = [];
        const errors = [];
        
        for (const kiteHolding of kiteHoldings) {
            try {
                // Skip holdings with zero quantity
                if (!kiteHolding.quantity || kiteHolding.quantity <= 0) {
                    continue;
                }
                
                const holdingData = transformKiteHolding(kiteHolding);
                holdingData.portfolioId = portfolio.id;
                
                const holding = await holdingsModel.createHolding(userId, holdingData);
                syncedHoldings.push(holding);
                
                // Rate limiting
                await delay(RATE_LIMIT_DELAY);
                
            } catch (error) {
                console.error(`Error processing holding ${kiteHolding.tradingsymbol}:`, error);
                errors.push({
                    symbol: kiteHolding.tradingsymbol,
                    error: error.message
                });
            }
        }
        
        // Update last sync time
        await brokersModel.updateLastSync(userId, 'kite');
        
        console.log(`Sync completed: ${syncedHoldings.length} holdings synced`);
        
        return createResponse(200, {
            success: true,
            message: 'Holdings synced successfully',
            data: {
                totalHoldings: syncedHoldings.length,
                errors: errors.length > 0 ? errors : undefined,
                lastSyncAt: new Date().toISOString()
            }
        });
        
    } catch (error) {
        console.error('Error syncing holdings:', error);
        return createResponse(500, {
            error: 'Failed to sync holdings',
            details: error.message
        });
    }
}

/**
 * Get broker connection status
 */
async function getBrokerStatus(event) {
    try {
        const userId = extractUserId(event);
        
        // Get broker status summary
        const statusSummary = await brokersModel.getBrokerStatusSummary(userId);
        
        return createResponse(200, {
            success: true,
            ...statusSummary
        });
        
    } catch (error) {
        console.error('Error getting broker status:', error);
        return createResponse(500, {
            error: 'Failed to get broker status',
            details: error.message
        });
    }
}

/**
 * Disconnect Kite broker
 */
async function disconnectBroker(event) {
    try {
        const userId = extractUserId(event);
        
        // Check if connected
        const isConnected = await brokersModel.isBrokerConnected(userId, 'kite');
        if (!isConnected) {
            return createResponse(400, {
                error: 'No Kite account connected',
                message: 'User does not have an active Kite connection'
            });
        }
        
        // Disconnect broker
        await brokersModel.disconnectBroker(userId, 'kite');
        
        console.log(`Kite account disconnected for user ${userId}`);
        
        return createResponse(200, {
            success: true,
            message: 'Kite account disconnected successfully'
        });
        
    } catch (error) {
        console.error('Error disconnecting broker:', error);
        return createResponse(500, {
            error: 'Failed to disconnect broker',
            details: error.message
        });
    }
}

// ============================================================================
// PLACEHOLDER FUNCTIONS FOR FUTURE BROKERS
// ============================================================================

async function handleQuestradeSpecificCallback(event) {
    return createResponse(501, {
        error: 'Questrade integration not yet implemented'
    });
}

async function handleWealthsimpleSpecificCallback(event) {
    return createResponse(501, {
        error: 'Wealthsimple integration not yet implemented'
    });
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

exports.handler = async (event) => {
    console.log('Received broker integration event');
    
    try {
        const path = event.path || event.rawPath || '';
        const method = event.httpMethod || event.method || '';
        
        // Route requests to appropriate handlers
        if (method === 'POST' && path.includes('/broker/kite/auth')) {
            return await initiateAuth(event);
        }
        
        if (method === 'POST' && path.includes('/auth/kite/callback')) {
            return await handleKiteSpecificCallback(event);
        }
        
        if (method === 'POST' && path.includes('/auth/questrade/callback')) {
            return await handleQuestradeSpecificCallback(event);
        }
        
        if (method === 'POST' && path.includes('/auth/wealthsimple/callback')) {
            return await handleWealthsimpleSpecificCallback(event);
        }
        
        if (method === 'GET' && path.includes('/broker/status')) {
            return await getBrokerStatus(event);
        }
        
        if (method === 'GET' && path.includes('/broker/kite/holdings')) {
            return await syncHoldings(event);
        }
        
        if (method === 'DELETE' && path.includes('/broker/kite/disconnect')) {
            return await disconnectBroker(event);
        }
        
        if (method === 'OPTIONS') {
            return createResponse(200, { message: 'CORS preflight' });
        }
        
        // Unknown endpoint
        return createResponse(404, {
            error: 'Endpoint not found',
            path,
            method,
            availableEndpoints: [
                'POST /broker/kite/auth',
                'POST /auth/kite/callback',
                'GET /broker/status',
                'GET /broker/kite/holdings',
                'DELETE /broker/kite/disconnect'
            ]
        });
        
    } catch (error) {
        console.error('Unhandled error in broker integration:', error);
        return createResponse(500, {
            error: 'Internal server error',
            details: error.message
        });
    }
};
