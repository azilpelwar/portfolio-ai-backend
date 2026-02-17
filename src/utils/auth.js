const jwt = require('jsonwebtoken');

const CLERK_JWT_PUBLIC_KEY = process.env.CLERK_JWT_PUBLIC_KEY;
const CLERK_FRONTEND_API = process.env.CLERK_FRONTEND_API;

/**
 * Format public key to ensure proper PEM format
 */
function formatPublicKey(key) {
  let formattedKey = key.trim();

  if (formattedKey.includes('BEGIN PUBLIC KEY')) {
    return formattedKey;
  }

  if (!formattedKey.startsWith('-----BEGIN')) {
    formattedKey = `-----BEGIN PUBLIC KEY-----\n${formattedKey}\n-----END PUBLIC KEY-----`;
  }

  return formattedKey;
}

/**
 * Validate Clerk JWT token and extract user info
 * Returns { userId, email, firstName, lastName, ... } on success
 * Throws error with statusCode property on invalid token
 */
function validateToken(authHeader) {
  if (!authHeader) {
    const error = new Error('No authorization token provided');
    error.statusCode = 401;
    throw error;
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    const error = new Error('Authorization token is empty');
    error.statusCode = 401;
    throw error;
  }

  if (!CLERK_JWT_PUBLIC_KEY || !CLERK_FRONTEND_API) {
    const error = new Error('Clerk authentication not configured');
    error.statusCode = 500;
    throw error;
  }

  const publicKey = formatPublicKey(CLERK_JWT_PUBLIC_KEY);

  try {
    const decoded = jwt.verify(token, publicKey, {
      algorithms: ['RS256'],
      issuer: `https://${CLERK_FRONTEND_API}`,
      clockTolerance: 30
    });

    return {
      userId: decoded.sub,
      email: decoded.email || decoded.email_address || '',
      firstName: decoded.first_name || decoded.given_name || '',
      lastName: decoded.last_name || decoded.family_name || '',
      name: `${decoded.first_name || ''} ${decoded.last_name || ''}`.trim() ||
            decoded.email?.split('@')[0] || 'User',
      pictureUrl: decoded.picture || decoded.profile_image_url || '',
      metadata: decoded.public_metadata || {}
    };
  } catch (error) {
    console.error('JWT validation failed:', error.message);
    const authError = new Error('Invalid or expired token');
    authError.statusCode = 401;
    throw authError;
  }
}

/**
 * Create CORS headers for responses
 */
function getCorsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Credentials': 'false'
  };
}

/**
 * Create error response with CORS headers
 */
function errorResponse(statusCode, message) {
  return {
    statusCode,
    headers: getCorsHeaders(),
    body: JSON.stringify({ error: message })
  };
}

module.exports = { validateToken, getCorsHeaders, errorResponse };
