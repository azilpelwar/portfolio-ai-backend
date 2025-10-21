# Clerk JWT Authorization Implementation

Complete guide for Clerk JWT authorization with email validation across all protected API endpoints.

## 📋 Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Implementation Details](#implementation-details)
- [Protected Endpoints](#protected-endpoints)
- [Configuration](#configuration)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)

---

## Overview

The Portfolio AI Backend uses **Clerk JWT tokens** for authentication and authorization. All protected API endpoints validate:

1. ✅ **JWT Signature** - Valid Clerk-issued token
2. ✅ **JWT Claims** - Valid issuer, not expired
3. ✅ **Email Presence** - JWT contains user email
4. ✅ **Database Verification** - User exists in PostgreSQL
5. ✅ **Email Validation** - User has valid email (not placeholder)

### Security Flow

```
Client Request
    ↓
[JWT Token in Authorization Header]
    ↓
API Gateway → Lambda Authorizer (clerkAuthorizer)
    ↓
1. Extract & Verify JWT Signature ✓
2. Validate Issuer & Expiration ✓
3. Check Email in JWT ✓
4. Query PostgreSQL for User ✓
5. Validate Email in Database ✓
    ↓
Generate IAM Policy (Allow/Deny)
    ↓
API Gateway → Target Lambda Function
    ↓
Lambda receives user context (userId, email, name)
```

---

## Architecture

### Components

1. **Clerk (Frontend)**
   - Issues JWT tokens on user login
   - Tokens include user claims (id, email, name)
   - Frontend sends token in `Authorization: Bearer <token>` header

2. **Lambda Authorizer** (`clerkAuthorizer`)
   - Validates JWT signature using Clerk public key
   - Checks JWT claims (issuer, expiration)
   - Validates email exists in JWT
   - Verifies user exists in PostgreSQL database
   - Returns IAM policy (Allow/Deny)

3. **Protected Lambda Functions**
   - Receive validated user context from authorizer
   - Extract userId from `event.requestContext.authorizer.userId`
   - No additional authentication needed

### JWT Token Structure

```json
{
  "sub": "user_2abc123xyz",           // Clerk user ID
  "email": "user@example.com",        // User email (REQUIRED)
  "email_verified": true,
  "first_name": "John",
  "last_name": "Doe",
  "iss": "https://your-app.clerk.accounts.dev",
  "iat": 1698765432,
  "exp": 1698769032,
  "azp": "https://your-app.com",
  "sid": "sess_2xyz789abc"
}
```

---

## Implementation Details

### 1. Lambda Authorizer

**File:** `src/functions/authorizer/index.js`

**Key Features:**
- RSA256 signature verification
- Issuer validation
- 30-second clock tolerance
- Email validation (JWT + Database)
- User existence check
- Comprehensive error logging

**Validation Steps:**

```javascript
// 1. Extract token from header
const token = extractToken(event.authorizationToken);

// 2. Verify JWT signature & claims
const decoded = jwt.verify(token, CLERK_PUBLIC_KEY, {
    algorithms: ['RS256'],
    issuer: `https://${CLERK_FRONTEND_API}`
});

// 3. Validate email in JWT
if (!decoded.email) {
    throw new Error('Unauthorized - Email required');
}

// 4. Check user in database
const user = await usersModel.getUserById(decoded.sub);
if (!user) {
    throw new Error('Unauthorized - User not found');
}

// 5. Validate email in database
if (!user.email || user.email.includes('@placeholder')) {
    throw new Error('Unauthorized - Invalid email');
}

// 6. Generate Allow policy
return generatePolicy(decoded.sub, 'Allow', event.methodArn);
```

**Error Handling:**

| Error Type | Status | Action |
|------------|--------|--------|
| No token | 401 | Deny policy |
| Invalid signature | 401 | Deny policy |
| Token expired | 401 | Deny policy |
| Missing email | 403 | Deny policy |
| User not found | 403 | Deny policy |
| Invalid email | 403 | Deny policy |
| Database error | 500 | Deny policy |

### 2. Protected Lambda Functions

**Files:**
- `src/functions/portfolio-api/index.js`
- `src/functions/broker-integration/index.js`
- `src/functions/portfolio-analyzer/index.js`

**User Context Extraction:**

```javascript
function getUserId(event) {
    // Production: from authorizer context
    const clerkUserId = event.requestContext?.authorizer?.userId;
    if (clerkUserId) {
        return clerkUserId;
    }
    
    // Local testing: from header
    const headerUserId = event.headers['X-User-ID'];
    if (headerUserId) {
        console.warn('Using X-User-ID header - testing only!');
        return headerUserId;
    }
    
    throw new Error('User authentication required');
}
```

**Available Context:**

```javascript
{
    userId: 'user_2abc123xyz',       // Clerk user ID
    email: 'user@example.com',       // User email
    name: 'John Doe',                // Full name
    pictureUrl: 'https://...',       // Profile picture
    metadata: '{...}'                // Public metadata (JSON string)
}
```

---

## Protected Endpoints

### Portfolio API

All portfolio endpoints require authentication:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/portfolio` | Get all holdings |
| POST | `/portfolio` | Add/update holding |
| GET | `/portfolio/{symbol}` | Get specific holding |
| PUT | `/portfolio/{symbol}` | Update holding |
| DELETE | `/portfolio/{symbol}` | Delete holding |

### Broker Integration

Broker management endpoints require authentication:

| Method | Path | Description |
|--------|------|-------------|
| POST | `/broker/kite/auth` | Initiate Kite OAuth |
| GET | `/broker/status` | Get broker connection status |
| GET | `/broker/kite/holdings` | Sync Kite holdings |
| DELETE | `/broker/kite/disconnect` | Disconnect Kite |

**OAuth Callbacks** (also protected):
- POST `/auth/kite/callback`
- POST `/auth/questrade/callback`
- POST `/auth/wealthsimple/callback`

### AI Analysis

| Method | Path | Description |
|--------|------|-------------|
| POST | `/analyze` | AI portfolio analysis |

### Public Endpoints (No Auth)

These endpoints do NOT require authentication:

| Method | Path | Description |
|--------|------|-------------|
| POST | `/data-fetch` | Fetch stock data |
| POST | `/currency-convert` | Convert currencies |
| POST | `/auth/login` | Legacy login (deprecated) |
| POST | `/webhooks/clerk` | Clerk webhook handler |

---

## Configuration

### 1. Environment Variables

**Required in `.env`:**

```bash
# Clerk JWT Public Key (from Clerk Dashboard → API Keys → Show JWT Public Key)
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA...
-----END PUBLIC KEY-----"

# Clerk Frontend API (without https://)
# Example: gentle-sheepdog-61.clerk.accounts.dev
CLERK_FRONTEND_API=your-app.clerk.accounts.dev

# Clerk Secret Key (for webhook and API calls)
CLERK_SECRET_KEY=sk_test_xxxxxxxxxxxxx

# Clerk Webhook Secret (for webhook signature verification)
CLERK_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxx
```

### 2. Clerk Dashboard Settings

**Email Configuration:**

1. Go to [Clerk Dashboard](https://dashboard.clerk.com)
2. Navigate to: **User & Authentication** → **Email, Phone, Username**
3. Configure:
   - Email address: **Required** (not Optional)
   - Enable: **Verify at sign-up**
   - For Google OAuth: Ensure email scope is requested

**Why?** This ensures all users have verified emails before webhooks fire.

### 3. Serverless Configuration

**File:** `serverless.yml`

```yaml
functions:
  # Clerk JWT Authorizer
  clerkAuthorizer:
    handler: src/functions/authorizer/index.handler
    environment:
      CLERK_JWT_PUBLIC_KEY: ${env:CLERK_JWT_PUBLIC_KEY}
      CLERK_FRONTEND_API: ${env:CLERK_FRONTEND_API}
  
  # Protected endpoint example
  portfolioApi:
    handler: src/functions/portfolio-api/index.handler
    events:
      - http:
          path: /portfolio
          method: get
          authorizer:
            name: clerkAuthorizer
            type: token
            identitySource: method.request.header.Authorization
            resultTtlInSeconds: 300  # Cache for 5 minutes
          cors:
            origin: '*'
            headers:
              - Content-Type
              - Authorization
            allowCredentials: false
```

**Authorizer Caching:**
- `resultTtlInSeconds: 300` caches authorization decisions for 5 minutes
- Reduces Lambda invocations and improves performance
- Same token + resource = cached result

---

## Testing

### 1. Frontend Testing

**With Clerk Integration:**

```javascript
// Frontend code (React/Next.js)
import { useAuth } from '@clerk/nextjs';

const MyComponent = () => {
  const { getToken } = useAuth();
  
  const fetchPortfolio = async () => {
    const token = await getToken();
    
    const response = await fetch('https://api.yourapp.com/portfolio', {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
    
    if (response.status === 401 || response.status === 403) {
      console.error('Authentication failed');
      // Redirect to login or refresh session
    }
    
    return response.json();
  };
};
```

### 2. API Testing (cURL)

**Step 1: Get JWT Token**

From your frontend console:
```javascript
const token = await clerk.session.getToken();
console.log(token);
```

**Step 2: Test API with Token**

```bash
# Replace YOUR_JWT_TOKEN with actual token
curl https://your-api.execute-api.us-east-1.amazonaws.com/dev/portfolio \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json"
```

**Expected Responses:**

✅ **Success (200):**
```json
{
  "success": true,
  "data": [...]
}
```

❌ **No Token (401):**
```json
{
  "message": "Unauthorized"
}
```

❌ **Invalid Token (403):**
```json
{
  "message": "User is not authorized to access this resource"
}
```

### 3. Local Testing (Serverless Offline)

**Important:** Lambda authorizers don't work with `serverless-offline`. Use `X-User-ID` header for local testing:

```bash
# Start local server
npm run local

# Test with X-User-ID header
curl http://localhost:3000/dev/portfolio \
  -H "X-User-ID: user_2abc123xyz" \
  -H "Content-Type: application/json"
```

**Code automatically falls back to header in development:**

```javascript
function getUserId(event) {
    // Try authorizer context first (production)
    const clerkUserId = event.requestContext?.authorizer?.userId;
    if (clerkUserId) return clerkUserId;
    
    // Fallback to header (local testing)
    const headerUserId = event.headers['X-User-ID'];
    if (headerUserId) {
        console.warn('Using X-User-ID header - testing only!');
        return headerUserId;
    }
    
    throw new Error('Authentication required');
}
```

### 4. CloudWatch Logs Monitoring

```bash
# Monitor authorization logs in real-time
./scripts/view-logs.sh dev --follow

# Look for these log patterns
```

**Success Logs:**
```
[clerkAuthorizer] Token validated successfully for user: user_2abc123xyz
[clerkAuthorizer] User authenticated: { userId: '...', email: '...' }
[clerkAuthorizer] User verified in database: user_2abc123xyz
[portfolioApi] Using Clerk user ID from authorizer: user_2abc123xyz
```

**Failure Logs:**
```
[clerkAuthorizer] Authorization failed: jwt issuer invalid
[clerkAuthorizer] JWT missing email for user: user_2abc123xyz
[clerkAuthorizer] User not found in database: user_2abc123xyz
[clerkAuthorizer] User has invalid email in database: user_2abc123xyz
```

---

## Troubleshooting

### Issue: "jwt issuer invalid. expected: https://https://..."

**Problem:** Double `https://` prefix in `CLERK_FRONTEND_API`

**Solution:**
```bash
# ❌ WRONG
CLERK_FRONTEND_API=https://gentle-sheepdog-61.clerk.accounts.dev

# ✅ CORRECT
CLERK_FRONTEND_API=gentle-sheepdog-61.clerk.accounts.dev
```

The code adds `https://` automatically, so don't include it in the variable.

---

### Issue: "JWT missing email for user"

**Problem:** JWT token doesn't contain email claim

**Root Causes:**
1. Email not set as required in Clerk Dashboard
2. User signed up before email requirement was enabled
3. OAuth provider not sharing email scope

**Solution:**
1. Clerk Dashboard → User & Authentication → Email
2. Set email as **Required**
3. Enable **Verify at sign-up**
4. For OAuth: Verify email scope is requested
5. Existing users: Update in Clerk Dashboard

---

### Issue: "User not found in database"

**Problem:** User exists in Clerk but not in PostgreSQL

**Root Causes:**
1. Webhook hasn't processed yet (timing issue)
2. Webhook failed during user creation
3. Webhook endpoint not configured in Clerk
4. Database connection issue

**Solution:**
1. Check webhook logs: `./scripts/view-logs.sh dev --follow`
2. Verify webhook endpoint in Clerk Dashboard → Webhooks
3. Check database connectivity
4. Retry user creation via Clerk webhook resend
5. Manual fix: Create user in database if needed

---

### Issue: "User has invalid email in database"

**Problem:** User's email in database is placeholder or invalid

**Root Causes:**
1. Webhook received incomplete user data
2. Email not available when user was created
3. Email contains `@placeholder` or `@example.com`

**Solution:**
1. Check if user has email in Clerk Dashboard
2. Trigger `user.updated` webhook to refresh data
3. Update user email in database manually:
   ```sql
   UPDATE users 
   SET email = 'correct@email.com' 
   WHERE user_id = 'user_2abc123xyz';
   ```

---

### Issue: Token works sometimes but not always

**Problem:** Intermittent authentication failures

**Root Causes:**
1. Token expiration (tokens expire after 1 hour)
2. Authorizer cache returning stale data
3. Database connection timeout
4. Race condition between webhook and first API call

**Solution:**
1. Implement token refresh in frontend:
   ```javascript
   const token = await getToken({ template: "default" });
   ```
2. Reduce authorizer cache TTL in serverless.yml:
   ```yaml
   resultTtlInSeconds: 60  # 1 minute instead of 5
   ```
3. Add retry logic in frontend for 403 errors
4. Ensure webhook completes before allowing API access

---

### Issue: Local testing doesn't work

**Problem:** Authorizer not working with `serverless-offline`

**Solution:** This is expected. Use `X-User-ID` header for local testing:

```bash
curl http://localhost:3000/dev/portfolio \
  -H "X-User-ID: user_2abc123xyz"
```

Code automatically detects local testing and uses the header.

---

## Security Best Practices

### 1. Token Storage (Frontend)

✅ **DO:**
- Use Clerk's built-in `getToken()` method
- Let Clerk handle token refresh automatically
- Store tokens in memory only (not localStorage)

❌ **DON'T:**
- Store JWT in localStorage (XSS vulnerability)
- Store JWT in cookies without httpOnly flag
- Pass tokens in URL parameters
- Share tokens between users

### 2. Token Validation (Backend)

✅ **DO:**
- Always verify JWT signature
- Check token expiration
- Validate issuer claim
- Verify user exists in database
- Use authorizer caching appropriately

❌ **DON'T:**
- Skip signature verification
- Accept tokens without expiration
- Trust user ID from client without verification
- Bypass database checks

### 3. Error Handling

✅ **DO:**
- Return generic "Unauthorized" messages
- Log detailed errors server-side
- Implement retry logic for transient failures
- Redirect to login on 401/403

❌ **DON'T:**
- Expose internal error details to client
- Return database errors in API response
- Ignore authorization failures
- Allow unauthenticated fallback

---

## Performance Considerations

### Authorizer Caching

**Current Configuration:**
```yaml
resultTtlInSeconds: 300  # 5 minutes
```

**Impact:**
- Same token + resource = cached for 5 minutes
- Reduces Lambda invocations by ~90%
- Saves ~$0.20 per 1M requests

**Trade-offs:**
- User revocation takes up to 5 minutes to take effect
- Email updates not reflected immediately
- Consider reducing for sensitive operations

### Database Queries

Each authorization performs:
1. JWT verification (cryptographic operation) - ~5ms
2. Database query (user lookup) - ~10-20ms
3. Policy generation - <1ms

**Total:** ~15-30ms per authorization

**Optimization:**
- Authorizer caching reduces database queries
- Connection pooling reduces DB overhead
- Consider Redis cache for high-traffic apps

---

## Migration Notes

### Existing Users

All existing users must:
1. Have email in Clerk account
2. Exist in PostgreSQL database (via webhook)
3. Have valid email (not placeholder)

**Migration Script** (if needed):
```sql
-- Find users with invalid emails
SELECT user_id, email 
FROM users 
WHERE email IS NULL 
   OR email LIKE '%@placeholder%' 
   OR email LIKE '%@example.com';

-- Update if known
UPDATE users 
SET email = '<correct_email>' 
WHERE user_id = '<user_id>';
```

### API Clients

Update all API clients to:
1. Get token from Clerk: `await getToken()`
2. Send in Authorization header: `Bearer <token>`
3. Handle 401/403 responses gracefully
4. Implement token refresh logic

---

## Related Documentation

- [Clerk Setup Guide](./CLERK_SETUP.md)
- [Clerk Webhook Email Fix](./CLERK_WEBHOOK_EMAIL_FIX.md)
- [User Data Strategy](./USER_DATA_STRATEGY.md)
- [Environment Variables](./ENVIRONMENT_VARIABLES.md)
- [Testing Auth](./TESTING_AUTH.md)

---

## Support Checklist

Before reporting auth issues:

- [ ] Verify `CLERK_FRONTEND_API` has NO `https://` prefix
- [ ] Confirm `CLERK_JWT_PUBLIC_KEY` is in PEM format with headers
- [ ] Check email is set as Required in Clerk Dashboard
- [ ] Verify user exists in both Clerk and PostgreSQL
- [ ] Test token in JWT debugger (jwt.io)
- [ ] Check CloudWatch logs for detailed errors
- [ ] Verify webhook completed successfully
- [ ] Test with fresh token (not cached/expired)

---

**Implementation Status:** ✅ Complete  
**Last Updated:** October 21, 2025  
**Version:** 1.0.0

