/**
 * Clerk JWT Lambda Authorizer
 * 
 * Validates Clerk JWT tokens and generates AWS IAM policies
 * Extracts user information and passes to Lambda functions via context
 * Validates user email and checks database for user existence
 */

const jwt = require('jsonwebtoken');
const usersModel = require('../../database/models/users');

// Clerk configuration from environment
const CLERK_JWT_PUBLIC_KEY = process.env.CLERK_JWT_PUBLIC_KEY;
const CLERK_FRONTEND_API = process.env.CLERK_FRONTEND_API;

/**
 * Lambda Authorizer Handler
 * Validates Clerk JWT tokens and generates IAM policy
 */
exports.handler = async (event) => {
    console.log('Clerk Authorizer invoked for:', event.methodArn);
    
    try {
        // Extract token from Authorization header
        const authHeader = event.authorizationToken || 
                          event.headers?.Authorization || 
                          event.headers?.authorization;
        
        if (!authHeader) {
            console.warn('No authorization header provided');
            throw new Error('No authorization token provided');
        }
        
        // Support both "Bearer token" and "token" formats
        const token = authHeader.replace(/^Bearer\s+/i, '').trim();
        
        if (!token) {
            console.warn('Authorization token is empty');
            throw new Error('Authorization token is empty');
        }
        
        // Validate Clerk configuration
        if (!CLERK_JWT_PUBLIC_KEY) {
            console.error('CLERK_JWT_PUBLIC_KEY not configured');
            throw new Error('Clerk authentication not configured');
        }
        
        if (!CLERK_FRONTEND_API) {
            console.error('CLERK_FRONTEND_API not configured');
            throw new Error('Clerk authentication not configured');
        }
        
        // Format public key (ensure proper PEM format)
        const publicKey = formatPublicKey(CLERK_JWT_PUBLIC_KEY);
        
        // Verify JWT token with Clerk's public key
        const decoded = jwt.verify(token, publicKey, {
            algorithms: ['RS256'],
            issuer: `https://${CLERK_FRONTEND_API}`,
            clockTolerance: 30 // Allow 30 seconds clock skew
        });
        
        console.log('Token validated successfully for user:', decoded.sub);
        
        // Extract user information from JWT claims
        const userId = decoded.sub; // Clerk user ID
        const email = decoded.email || decoded.email_address || '';
        const firstName = decoded.first_name || decoded.given_name || '';
        const lastName = decoded.last_name || decoded.family_name || '';
        const name = `${firstName} ${lastName}`.trim() || email?.split('@')[0] || 'User';
        const pictureUrl = decoded.picture || decoded.profile_image_url || '';
        
        // Public metadata (if available)
        const publicMetadata = decoded.public_metadata || {};
        
        console.log('User authenticated:', {
            userId,
            email: email || '(not provided)',
            name
        });
        
        // VALIDATE USER EXISTS IN DATABASE
        try {
            const user = await usersModel.getUserById(userId);
            
            if (!user) {
                console.error('User not found in database:', userId);
                console.error('User may not have completed signup webhook');
                console.warn('This could be a timing issue - webhook may be processing');
                throw new Error('Unauthorized - User not found');
            }
            
            console.log('User verified in database:', user.user_id);
            
        } catch (dbError) {
            if (dbError.message.includes('Unauthorized')) {
                // Re-throw authorization errors
                throw dbError;
            }
            console.error('Database error during authorization:', dbError.message);
            console.error('Denying access due to database error');
            throw new Error('Unauthorized - Database error');
        }
        
        // Generate allow policy with user context
        return generatePolicy(userId, 'Allow', event.methodArn, {
            userId,
            email: email || '',
            firstName: firstName || '',
            lastName: lastName || '',
            pictureUrl: pictureUrl || '',
            metadata: JSON.stringify(publicMetadata)
        });
        
    } catch (error) {
        console.error('Authorization failed:', error.message);
        console.error('Error type:', error.name);
        console.error('Error stack:', error.stack);
        console.error('Method ARN:', event.methodArn);
        console.error('Authorization token present:', !!event.authorizationToken);
        
        // Handle specific JWT errors
        if (error.name === 'JsonWebTokenError') {
            console.error('Invalid JWT token format or signature');
            console.error('Token details:', {
                hasToken: !!event.authorizationToken,
                tokenLength: event.authorizationToken?.length || 0,
                tokenPrefix: event.authorizationToken?.substring(0, 20) || 'N/A'
            });
            return generatePolicy('unauthorized', 'Deny', event.methodArn);
        }
        
        if (error.name === 'TokenExpiredError') {
            console.error('JWT token has expired');
            return generatePolicy('unauthorized', 'Deny', event.methodArn);
        }
        
        if (error.name === 'NotBeforeError') {
            console.error('JWT token not yet valid');
            return generatePolicy('unauthorized', 'Deny', event.methodArn);
        }
        
        // Log database-related errors specifically
        if (error.message.includes('User not found') || error.message.includes('Unauthorized')) {
            console.error('Database/user validation error:', error.message);
            console.error('This usually means:');
            console.error('1. User does not exist in database');
            console.error('2. User webhook has not been processed yet');
            console.error('3. User was deleted from database');
        }
        
        // For configuration errors or other issues, deny access
        return generatePolicy('unauthorized', 'Deny', event.methodArn);
    }
};

/**
 * Generate AWS IAM policy for API Gateway
 * @param {string} principalId - User identifier
 * @param {string} effect - Allow or Deny
 * @param {string} resource - ARN of the API Gateway resource
 * @param {Object} context - Additional context to pass to Lambda
 * @returns {Object} IAM policy document
 */
function generatePolicy(principalId, effect, resource, context = {}) {
    const policy = {
        principalId,
        policyDocument: {
            Version: '2012-10-17',
            Statement: [
                {
                    Action: 'execute-api:Invoke',
                    Effect: effect,
                    Resource: resource.replace(/\/[^/]+$/, '/*') // Allow all methods in the same API
                }
            ]
        }
    };
    
    // Add context if allowing access
    if (effect === 'Allow' && context) {
        policy.context = context;
    }
    
    return policy;
}

/**
 * Format public key to ensure proper PEM format
 * @param {string} key - Public key (may or may not have headers)
 * @returns {string} Properly formatted PEM public key
 */
function formatPublicKey(key) {
    // Remove any whitespace
    let formattedKey = key.trim();
    
    // If key already has headers, return as-is
    if (formattedKey.includes('BEGIN PUBLIC KEY')) {
        return formattedKey;
    }
    
    // Add headers if missing
    if (!formattedKey.startsWith('-----BEGIN')) {
        formattedKey = `-----BEGIN PUBLIC KEY-----\n${formattedKey}\n-----END PUBLIC KEY-----`;
    }
    
    return formattedKey;
}

