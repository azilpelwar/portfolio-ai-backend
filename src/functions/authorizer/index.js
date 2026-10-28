/**
 * Clerk JWT Lambda Authorizer (stateless)
 *
 * Validates Clerk JWT tokens (signature, expiry, issuer) and generates AWS IAM policies.
 * Extracts user information from the token and passes to Lambda functions via context.
 * No DB check: user existence is assumed after login; token validity is sufficient for auth.
 */

const jwt = require('jsonwebtoken');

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
        // Extract token: API Gateway may pass as authorizationToken or in headers (casing can vary)
        let authHeader = event.authorizationToken ||
                          event.headers?.Authorization ||
                          event.headers?.authorization;
        if (!authHeader && event.headers && typeof event.headers === 'object') {
            const key = Object.keys(event.headers).find((k) => k.toLowerCase() === 'authorization');
            if (key) authHeader = event.headers[key];
        }
        if (!authHeader && event.multiValueHeaders && event.multiValueHeaders.Authorization) {
            authHeader = Array.isArray(event.multiValueHeaders.Authorization)
                ? event.multiValueHeaders.Authorization[0]
                : event.multiValueHeaders.Authorization;
        }

        if (!authHeader) {
            console.warn('No authorization header provided', {
                hasAuthorizationToken: !!event.authorizationToken,
                headerKeys: event.headers ? Object.keys(event.headers) : []
            });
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

        // Generate allow policy with user context (no DB check; token validity is sufficient)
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
    // arn:aws:execute-api:{region}:{account}:{apiId}/{stage}/{method}/{path...}
    // The authorizer result is cached per token, so the policy must cover every
    // method and path in this API stage. Replacing only the last segment leaves
    // later routes denied for the cache TTL.
    const [apiArn, stage] = resource.split('/');
    const scopedResource = `${apiArn}/${stage}/*`;
    const policy = {
        principalId,
        policyDocument: {
            Version: '2012-10-17',
            Statement: [
                {
                    Action: 'execute-api:Invoke',
                    Effect: effect,
                    Resource: scopedResource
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

