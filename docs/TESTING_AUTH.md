# Testing Clerk Authentication

Quick guide for testing the Clerk JWT authentication in your backend.

## Local Development

### Option 1: Use X-User-ID Header (Local Testing Only)

For local testing without Clerk integration:

```bash
# Start local server
npm run local

# Test with X-User-ID header
curl http://localhost:3000/portfolio \
  -H "X-User-ID: user_test123"
```

**Note**: This fallback only works locally and logs a warning. The authorizer is bypassed in local mode.

### Option 2: Use Real Clerk Token

Get a real JWT token from your frontend and test locally:

```bash
# Get token from frontend (in browser console)
const { getToken } = useAuth();
const token = await getToken();
console.log(token);

# Test with real token
curl http://localhost:3000/portfolio \
  -H "Authorization: Bearer YOUR_TOKEN_HERE"
```

## Production Testing

### Step 1: Get JWT Token from Frontend

```javascript
// In your React/Next.js app
import { useAuth } from '@clerk/nextjs';

function TestAuth() {
  const { getToken, userId } = useAuth();
  
  const testAPI = async () => {
    const token = await getToken();
    console.log('Token:', token);
    console.log('User ID:', userId);
    
    // Decode token to inspect claims
    const parts = token.split('.');
    const payload = JSON.parse(atob(parts[1]));
    console.log('Token payload:', payload);
    
    // Test backend API
    const response = await fetch('https://your-api.com/portfolio', {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    
    console.log('Status:', response.status);
    const data = await response.json();
    console.log('Response:', data);
  };
  
  return <button onClick={testAPI}>Test Auth</button>;
}
```

### Step 2: Test with curl

```bash
# Get token from frontend (copy from console)
TOKEN="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..."

# Test portfolio endpoints
curl -X GET https://your-api.com/portfolio \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json"

# Test with query params
curl -X GET "https://your-api.com/portfolio?summary=true" \
  -H "Authorization: Bearer $TOKEN"

# Test POST endpoint
curl -X POST https://your-api.com/portfolio \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "symbol": "AAPL",
    "shares": 10,
    "averagePurchasePrice": 150.00,
    "currentPrice": 180.00,
    "currency": "USD",
    "broker": "manual"
  }'

# Test broker integration
curl -X POST https://your-api.com/broker/kite/auth \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json"
```

## Testing Authorizer Specifically

### Test Valid Token

```bash
# Should return 200 OK
curl -v https://your-api.com/portfolio \
  -H "Authorization: Bearer YOUR_VALID_TOKEN"
```

### Test Missing Token

```bash
# Should return 401 Unauthorized
curl -v https://your-api.com/portfolio
```

### Test Malformed Token

```bash
# Should return 401 Unauthorized
curl -v https://your-api.com/portfolio \
  -H "Authorization: Bearer invalid_token"
```

### Test Expired Token

```bash
# Use an old token from Clerk
# Should return 401 Unauthorized
curl -v https://your-api.com/portfolio \
  -H "Authorization: Bearer EXPIRED_TOKEN"
```

## Testing User Sync Webhook

### Manual Webhook Test

```bash
# Note: This will fail signature validation without real Clerk signature
# Use for testing webhook endpoint availability only
curl -X POST https://your-api.com/webhooks/clerk \
  -H "Content-Type: application/json" \
  -H "Svix-Id: msg_test123" \
  -H "Svix-Timestamp: $(date +%s)" \
  -H "Svix-Signature: v1,test_signature" \
  -d '{
    "type": "user.created",
    "data": {
      "id": "user_test123",
      "email_addresses": [
        {"email_address": "test@example.com"}
      ],
      "first_name": "Test",
      "last_name": "User",
      "profile_image_url": ""
    }
  }'
```

### Test Webhook with Clerk Dashboard

1. Go to Clerk Dashboard → Webhooks
2. Select your webhook endpoint
3. Click **Test** button
4. Send test `user.created` event
5. Check CloudWatch logs for processing:

```bash
serverless logs -f userSync --tail
```

## Monitoring Authentication

### Check Authorizer Logs

```bash
# Tail authorizer logs
serverless logs -f clerkAuthorizer --tail

# Filter for errors
serverless logs -f clerkAuthorizer --filter "Authorization failed"

# Check specific time range
serverless logs -f clerkAuthorizer --startTime 1h
```

### Check Metrics

```bash
# CloudWatch metrics to monitor:
# - clerkAuthorizer invocations
# - clerkAuthorizer errors
# - clerkAuthorizer duration
# - Cache hit rate

# View metrics in AWS Console:
# CloudWatch → Metrics → Lambda → By Function Name
```

## Common Issues and Solutions

### Issue: "No authorization token provided"

**Cause**: Missing Authorization header

**Solution**:
```bash
# Ensure header is present
curl https://your-api.com/portfolio \
  -H "Authorization: Bearer YOUR_TOKEN"  # ✅
  
# Not this:
curl https://your-api.com/portfolio  # ❌
```

### Issue: "Authorization token is empty"

**Cause**: Empty Bearer token

**Solution**:
```javascript
// Frontend: Ensure token is valid
const token = await getToken();
if (!token) {
  console.error('No token available - user not logged in?');
  return;
}
```

### Issue: "Invalid JWT token format or signature"

**Cause**: Wrong public key or malformed token

**Solutions**:
1. Verify public key in .env matches Clerk Dashboard
2. Ensure token is not truncated
3. Check token hasn't been manually modified

```bash
# Decode token to inspect (use jwt.io)
echo "YOUR_TOKEN" | cut -d'.' -f2 | base64 -d | jq
```

### Issue: "JWT token has expired"

**Cause**: Token TTL exceeded

**Solution**:
```javascript
// Frontend: Get fresh token
const token = await getToken({ template: 'default' });
```

### Issue: "Clerk public key not configured"

**Cause**: Missing CLERK_JWT_PUBLIC_KEY environment variable

**Solution**:
```bash
# Check environment variables
serverless info --stage dev --verbose

# Redeploy with correct env vars
serverless deploy --stage dev
```

### Issue: User context not available in Lambda

**Cause**: Trying to access authorizer context incorrectly

**Solution**:
```javascript
// ✅ Correct
const userId = event.requestContext?.authorizer?.userId;

// ❌ Wrong
const userId = event.authorizer.userId;
```

## Testing Checklist

Before deploying to production, verify:

- [ ] Clerk JWT public key configured correctly
- [ ] Frontend API URL matches environment
- [ ] Webhook secret configured
- [ ] Webhook endpoint created in Clerk Dashboard
- [ ] All protected endpoints have authorizer attached
- [ ] Authorizer caching configured (300 seconds)
- [ ] Frontend can get JWT tokens
- [ ] Valid tokens pass authentication
- [ ] Invalid tokens are rejected
- [ ] Expired tokens are rejected
- [ ] Missing tokens are rejected
- [ ] User ID correctly extracted from token
- [ ] Webhook creates users in database
- [ ] Webhook updates existing users
- [ ] CloudWatch logs show successful auth

## Performance Testing

### Test Authorizer Cache

```bash
# First request (cold - validates JWT)
time curl https://your-api.com/portfolio \
  -H "Authorization: Bearer YOUR_TOKEN"

# Subsequent requests (cached - ~10ms)
time curl https://your-api.com/portfolio \
  -H "Authorization: Bearer YOUR_TOKEN"

# After 5 minutes, cache expires
sleep 300
time curl https://your-api.com/portfolio \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### Load Testing

```bash
# Using Apache Bench
ab -n 1000 -c 10 \
  -H "Authorization: Bearer YOUR_TOKEN" \
  https://your-api.com/portfolio

# Using wrk
wrk -t10 -c100 -d30s \
  -H "Authorization: Bearer YOUR_TOKEN" \
  https://your-api.com/portfolio
```

## Debugging Tips

### Enable Verbose Logging

In authorizer/index.js, add more logging:

```javascript
console.log('Event:', JSON.stringify(event, null, 2));
console.log('Token claims:', JSON.stringify(decoded, null, 2));
console.log('Generated policy:', JSON.stringify(policy, null, 2));
```

### Inspect JWT Token

```bash
# Use jwt.io or decode manually
TOKEN="eyJhbG..."

# Header
echo $TOKEN | cut -d'.' -f1 | base64 -d | jq

# Payload
echo $TOKEN | cut -d'.' -f2 | base64 -d | jq

# Check expiration
echo $TOKEN | cut -d'.' -f2 | base64 -d | jq '.exp'
date -r $(echo $TOKEN | cut -d'.' -f2 | base64 -d | jq -r '.exp')
```

### Test Locally with serverless-offline

```bash
# Note: serverless-offline doesn't fully support authorizers
# Test with direct Lambda invocation instead

# Create test event
cat > test-event.json << 'EOF'
{
  "type": "TOKEN",
  "authorizationToken": "Bearer YOUR_TOKEN",
  "methodArn": "arn:aws:execute-api:us-east-1:123456789012:abcdef123/dev/GET/portfolio"
}
EOF

# Invoke authorizer locally
serverless invoke local -f clerkAuthorizer --path test-event.json
```

## References

- [Clerk JWT Documentation](https://clerk.dev/docs/backend-requests/handling/manual-jwt)
- [AWS Lambda Authorizer Testing](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-use-lambda-authorizer.html)
- [JWT.io Token Debugger](https://jwt.io)
- [Serverless Offline Documentation](https://github.com/dherault/serverless-offline)

