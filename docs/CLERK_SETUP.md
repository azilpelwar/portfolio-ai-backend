# Clerk Authentication Setup Guide

Complete guide for integrating Clerk JWT authentication with your backend APIs.

## Overview

The backend uses Clerk JWT tokens for authentication. All protected endpoints require a valid Clerk JWT token in the Authorization header.

## Prerequisites

1. Clerk account and application set up
2. Frontend already integrated with Clerk
3. Backend deployed to AWS Lambda

## Step 1: Get Clerk Credentials

### 1.1 Get JWT Public Key

1. Go to [Clerk Dashboard](https://dashboard.clerk.dev)
2. Select your application
3. Navigate to **API Keys**
4. Click **Advanced** or **Show JWT Public Key**
5. Copy the **PEM format** public key (starts with `-----BEGIN PUBLIC KEY-----`)

### 1.2 Get Frontend API URL

1. In Clerk Dashboard, go to **API Keys**
2. Find **Frontend API** value
3. Example: `your-app.clerk.accounts.dev`

### 1.3 Create Webhook Secret

1. Go to **Webhooks** in Clerk Dashboard
2. Click **Add Endpoint**
3. Enter your webhook URL: `https://your-api.com/webhooks/clerk`
4. Subscribe to events:
   - `user.created`
   - `user.updated`
   - `user.deleted`
5. Copy the **Signing Secret** (starts with `whsec_`)

## Step 2: Configure Environment Variables

Add to your `.env` file:

```bash
# Clerk JWT Public Key (PEM format)
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA... (your actual key)
-----END PUBLIC KEY-----"

# Clerk Frontend API
CLERK_FRONTEND_API=your-app.clerk.accounts.dev

# Clerk Webhook Secret
CLERK_WEBHOOK_SECRET=whsec_abc123xyz789...
```

## Step 3: Deploy Backend

```bash
# Deploy with new Clerk configuration
npm run deploy:dev

# Or for production
npm run deploy:prod
```

## Step 4: Test Authentication

### 4.1 Get JWT Token from Frontend

In your frontend (React/Next.js with Clerk):

```javascript
import { useAuth } from '@clerk/nextjs';

function MyComponent() {
  const { getToken } = useAuth();
  
  const callBackendAPI = async () => {
    // Get JWT token
    const token = await getToken();
    
    // Call backend API
    const response = await fetch('https://your-api.com/portfolio', {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
    
    const data = await response.json();
    return data;
  };
  
  return <button onClick={callBackendAPI}>Get Portfolio</button>;
}
```

### 4.2 Test with curl

```bash
# Get token from frontend
TOKEN="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..."

# Test portfolio API
curl -X GET https://your-api.com/portfolio \
  -H "Authorization: Bearer $TOKEN"

# Test broker integration
curl -X GET https://your-api.com/broker/status \
  -H "Authorization: Bearer $TOKEN"
```

## Step 5: Setup Clerk Webhook

The webhook automatically syncs Clerk users to your PostgreSQL database.

### 5.1 Configure Webhook in Clerk

1. **Endpoint URL**: `https://your-api.com/webhooks/clerk`
2. **Events**:
   - `user.created` - Creates user in database
   - `user.updated` - Updates user in database
   - `user.deleted` - Deletes user from database

### 5.2 Test Webhook

```bash
# Test webhook endpoint (Clerk will send signature headers)
curl -X POST https://your-api.com/webhooks/clerk \
  -H "Content-Type: application/json" \
  -H "Svix-Id: msg_abc123" \
  -H "Svix-Timestamp: 1234567890" \
  -H "Svix-Signature: v1,signature_here" \
  -d '{
    "type": "user.created",
    "data": {
      "id": "user_abc123",
      "email_addresses": [{"email_address": "test@example.com"}],
      "first_name": "John",
      "last_name": "Doe",
      "profile_image_url": "https://example.com/avatar.jpg"
    }
  }'
```

## How It Works

### Authentication Flow

```
1. User logs in via Clerk (frontend)
   ↓
2. Frontend gets JWT token from Clerk
   ↓
3. Frontend sends API request with:
   Authorization: Bearer <JWT_TOKEN>
   ↓
4. API Gateway invokes Lambda Authorizer
   ↓
5. Authorizer validates JWT token:
   - Verifies signature with public key
   - Checks expiration
   - Validates issuer
   ↓
6. If valid:
   - Authorizer returns Allow policy
   - Extracts user ID from token
   - Passes to Lambda function via context
   ↓
7. Lambda function gets user ID from:
   event.requestContext.authorizer.userId
   ↓
8. Lambda executes with authenticated user
```

### Token Caching

The authorizer caches results for 5 minutes (300 seconds) to improve performance:
- First request: Validates JWT (100-200ms)
- Cached requests: Skip validation (<10ms)
- Cache key: Authorization token

## API Endpoints

### Protected Endpoints (Require JWT)

All these endpoints require `Authorization: Bearer <token>` header:

**Portfolio API:**
- `GET /portfolio` - Get all holdings
- `POST /portfolio` - Add holding
- `GET /portfolio/{symbol}` - Get specific holding
- `PUT /portfolio/{symbol}` - Update holding
- `DELETE /portfolio/{symbol}` - Delete holding

**Broker Integration:**
- `POST /broker/kite/auth` - Initiate OAuth
- `POST /auth/kite/callback` - OAuth callback
- `GET /broker/status` - Get connection status
- `GET /broker/kite/holdings` - Sync holdings
- `DELETE /broker/kite/disconnect` - Disconnect broker

**User API:**
- `GET /users/{userId}` - Get user details
- `PUT /users/{userId}` - Update user
- `DELETE /users/{userId}` - Delete user

### Public Endpoints (No Auth Required)

- `POST /users` - Create user (usually via webhook)
- `POST /webhooks/clerk` - Clerk webhook (verified via signature)

## Frontend Integration Examples

### React with Clerk

```javascript
import { useAuth } from '@clerk/nextjs';

export function useBackendAPI() {
  const { getToken } = useAuth();
  
  const callAPI = async (endpoint, options = {}) => {
    const token = await getToken();
    
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}${endpoint}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers
      }
    });
    
    if (!response.ok) {
      throw new Error(`API Error: ${response.statusText}`);
    }
    
    return response.json();
  };
  
  return { callAPI };
}

// Usage
function PortfolioComponent() {
  const { callAPI } = useBackendAPI();
  
  const loadPortfolio = async () => {
    const data = await callAPI('/portfolio?summary=true');
    console.log('Portfolio:', data);
  };
  
  return <button onClick={loadPortfolio}>Load Portfolio</button>;
}
```

### Axios Interceptor

```javascript
import axios from 'axios';
import { useAuth } from '@clerk/nextjs';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL
});

// Add token to every request
api.interceptors.request.use(async (config) => {
  const { getToken } = useAuth();
  const token = await getToken();
  
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  
  return config;
});

export default api;
```

## Local Development

For local testing without Clerk:

```javascript
// Lambda functions support X-User-ID header as fallback
curl -X GET http://localhost:3000/portfolio \
  -H "X-User-ID: user123"
```

**Note**: This fallback only works locally and logs a warning. Production always requires JWT.

## Troubleshooting

### 401 Unauthorized Error

**Symptoms**: API returns 401 Unauthorized

**Possible Causes**:
1. Missing Authorization header
2. Malformed token (not Bearer format)
3. Expired token
4. Invalid signature
5. Wrong public key

**Solutions**:
```bash
# Check token format
echo $TOKEN | cut -d'.' -f2 | base64 -d | jq

# Verify public key matches Clerk
# Check CloudWatch logs for authorizer errors
```

### 403 Forbidden Error

**Symptoms**: API returns 403 Forbidden

**Possible Causes**:
1. Token is valid but authorizer denied access
2. User ID not found in token

**Solutions**:
- Check CloudWatch logs for authorizer
- Verify token contains `sub` claim (user ID)

### Webhook Not Working

**Symptoms**: Users not syncing to database

**Possible Causes**:
1. Wrong webhook URL
2. Invalid signature secret
3. Events not subscribed
4. Webhook endpoint returning error

**Solutions**:
```bash
# Test webhook manually (get signature from Clerk logs)
curl -X POST https://your-api.com/webhooks/clerk \
  -H "Content-Type: application/json" \
  -H "Svix-Signature: v1,..." \
  -d '{"type":"user.created","data":{...}}'

# Check CloudWatch logs for userSync function
```

### Token Caching Issues

**Symptoms**: Changes not reflected immediately

**Cause**: Authorizer caches tokens for 5 minutes

**Solutions**:
- Wait 5 minutes for cache to expire
- Use different token
- Reduce `resultTtlInSeconds` in serverless.yml

## Security Best Practices

1. **Never log tokens**: Don't log full JWT tokens in production
2. **Use HTTPS**: Always use HTTPS in production
3. **Rotate keys**: Rotate Clerk JWT keys periodically
4. **Monitor logs**: Watch for authentication failures
5. **Set token expiry**: Configure appropriate token TTL in Clerk
6. **Validate issuer**: Authorizer validates token issuer matches Clerk

## Monitoring

### CloudWatch Metrics

Monitor these metrics:
- Authorizer invocations
- Authorizer errors
- Token validation failures
- Cache hit rate
- Average authorizer duration

### Logs to Watch

```bash
# Authorizer logs
serverless logs -f clerkAuthorizer --tail

# Check for auth failures
serverless logs -f clerkAuthorizer --filter "Authorization failed"

# Webhook logs
serverless logs -f userSync --tail
```

## References

- [Clerk JWT Documentation](https://clerk.dev/docs/backend-requests/handling/manual-jwt)
- [AWS Lambda Authorizers](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-use-lambda-authorizer.html)
- [Clerk Webhooks](https://clerk.dev/docs/webhooks/overview)
- [JWT.io](https://jwt.io) - Decode and inspect JWT tokens

## Support

For Clerk-specific issues:
- [Clerk Documentation](https://clerk.dev/docs)
- [Clerk Discord Community](https://clerk.dev/discord)

For backend integration issues:
- Check CloudWatch logs
- Review serverless.yml configuration
- Verify environment variables are set

