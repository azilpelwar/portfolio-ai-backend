# Quick Deployment Guide - Clerk Authentication

Follow these steps to deploy the Clerk authentication to your backend.

## Prerequisites

✅ Backend code is ready (all files created)  
✅ Clerk account and application set up  
✅ Frontend already using Clerk  
✅ PostgreSQL database running  

## Step 1: Get Clerk Credentials (5 minutes)

### 1.1 Get JWT Public Key
1. Go to [Clerk Dashboard](https://dashboard.clerk.dev)
2. Select your application
3. Navigate to **API Keys**
4. Click **Advanced** or **Show JWT Public Key**
5. Copy the **entire PEM format** key (including headers)

```
-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA...
-----END PUBLIC KEY-----
```

### 1.2 Get Frontend API URL
1. In Clerk Dashboard → **API Keys**
2. Find **Frontend API** (e.g., `your-app.clerk.accounts.dev`)
3. Copy the value

### 1.3 Create Webhook (Skip for now, do after deploy)
We'll set this up after deploying the backend.

## Step 2: Configure Environment Variables (2 minutes)

Update your `.env` file:

```bash
# Copy from .env.example if needed
cp .env.example .env

# Edit .env and add/update:
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
[Paste your actual public key here - keep it as one line or use proper line breaks]
-----END PUBLIC KEY-----"

CLERK_FRONTEND_API=your-app.clerk.accounts.dev
CLERK_WEBHOOK_SECRET=temporary_secret  # We'll update this later
```

**Important:** The public key can be formatted as:
- Single line (escape `\n` for newlines), OR
- Multi-line with proper PEM format

Example for single line in `.env`:
```bash
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w...\n-----END PUBLIC KEY-----"
```

## Step 3: Deploy Backend (3 minutes)

```bash
# Install dependencies (if not already done)
npm install

# Deploy to development
npm run deploy:dev

# Or deploy to production
npm run deploy:prod
```

**Expected output:**
```
✔ Service deployed to stack portfolio-ai-backend-dev
✔ endpoints:
    POST - https://abc123.execute-api.us-east-1.amazonaws.com/dev/portfolio
    GET - https://abc123.execute-api.us-east-1.amazonaws.com/dev/portfolio
    ...
    POST - https://abc123.execute-api.us-east-1.amazonaws.com/dev/webhooks/clerk
```

**Save your API Gateway URL!** You'll need it for the webhook.

## Step 4: Test Authentication (5 minutes)

### 4.1 Get JWT Token from Frontend

In your frontend (browser console):

```javascript
// If using @clerk/nextjs
const { getToken } = useAuth();
const token = await getToken();
console.log('Token:', token);

// Or open DevTools → Application → Local Storage
// Look for clerk session token
```

### 4.2 Test API Call

```bash
# Set your token
export TOKEN="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..."
export API_URL="https://your-api-id.execute-api.us-east-1.amazonaws.com/dev"

# Test portfolio endpoint
curl -X GET "$API_URL/portfolio" \
  -H "Authorization: Bearer $TOKEN"

# Should return your portfolio data or empty array
# If you get 401 Unauthorized, check CloudWatch logs
```

### 4.3 Check CloudWatch Logs

```bash
# Check authorizer logs
serverless logs -f clerkAuthorizer --tail

# Look for:
# "Token validated successfully for user: user_xxxxx"
```

## Step 5: Setup Webhook (10 minutes)

### 5.1 Create Webhook in Clerk

1. Go to Clerk Dashboard → **Webhooks**
2. Click **Add Endpoint**
3. Enter URL: `https://your-api-id.execute-api.us-east-1.amazonaws.com/dev/webhooks/clerk`
4. Subscribe to events:
   - ✅ `user.created`
   - ✅ `user.updated`
   - ✅ `user.deleted`
5. Click **Create**
6. Copy the **Signing Secret** (starts with `whsec_`)

### 5.2 Update Webhook Secret

Update your `.env`:

```bash
CLERK_WEBHOOK_SECRET=whsec_abc123xyz789...
```

Redeploy:

```bash
npm run deploy:dev
```

### 5.3 Test Webhook

1. In Clerk Dashboard → Webhooks → Your endpoint
2. Click **Testing** tab
3. Send test `user.created` event
4. Check response (should be 200 OK)

Check logs:

```bash
serverless logs -f userSync --tail

# Should see:
# "Webhook received"
# "Processing webhook event: user.created"
# "User created successfully: user_xxxxx"
```

### 5.4 Verify Database

```bash
# Connect to your PostgreSQL database
psql -h your-rds-endpoint -U postgres -d portfolio_ai

# Check users table
SELECT user_id, email, name, created_at FROM users;

# You should see users synced from Clerk
```

## Step 6: Update Frontend (if needed)

Ensure your frontend sends the JWT token:

```javascript
// Example with fetch
const { getToken } = useAuth();

const response = await fetch(`${API_URL}/portfolio`, {
  headers: {
    'Authorization': `Bearer ${await getToken()}`,
    'Content-Type': 'application/json'
  }
});
```

## Step 7: Monitor (Ongoing)

### CloudWatch Dashboards

Create CloudWatch dashboard to monitor:
- `clerkAuthorizer` invocations and errors
- `userSync` invocations and errors
- API Gateway 4xx/5xx errors

### Set up Alarms

```bash
# Example: Alert on authorizer errors
aws cloudwatch put-metric-alarm \
  --alarm-name clerk-authorizer-errors \
  --alarm-description "Alert on Clerk authorizer failures" \
  --metric-name Errors \
  --namespace AWS/Lambda \
  --statistic Sum \
  --period 300 \
  --threshold 10 \
  --comparison-operator GreaterThanThreshold \
  --evaluation-periods 1
```

## Troubleshooting

### Issue: 401 Unauthorized

**Check:**
1. Token is present in Authorization header
2. Token format: `Bearer <token>` (note the space)
3. Public key matches Clerk Dashboard
4. Frontend API URL is correct

**Debug:**
```bash
# Check authorizer logs
serverless logs -f clerkAuthorizer --filter "Authorization failed" --tail

# Decode token at jwt.io to inspect claims
```

### Issue: Webhook not working

**Check:**
1. Webhook URL is correct and accessible
2. Webhook secret matches Clerk Dashboard
3. Events are subscribed (user.created, user.updated, user.deleted)

**Debug:**
```bash
# Check webhook logs
serverless logs -f userSync --tail

# Send test event from Clerk Dashboard
```

### Issue: User not in database

**Check:**
1. Webhook is set up and working
2. User was created after webhook setup
3. Check CloudWatch logs for errors

**Manual sync:**
```bash
# Manually trigger webhook from Clerk Dashboard
# Or create user via API:
curl -X POST "$API_URL/users" \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user_xxxxx",
    "email": "user@example.com",
    "name": "User Name"
  }'
```

## Rollback Plan (if needed)

If you need to rollback:

```bash
# Remove authorizer from serverless.yml
# Comment out all `authorizer:` blocks

# Redeploy
npm run deploy:dev

# APIs will work with X-User-ID header (local testing mode)
```

## Security Checklist

Before going to production:

- [ ] Clerk public key configured correctly
- [ ] Webhook secret is secure (not in git)
- [ ] Environment variables stored securely (AWS Systems Manager)
- [ ] CloudWatch logs enabled for all functions
- [ ] Alarms set up for errors
- [ ] Test with expired token (should deny)
- [ ] Test with invalid token (should deny)
- [ ] Test with missing token (should deny)
- [ ] Verify user context passed correctly
- [ ] Database backup configured
- [ ] Rate limiting considered (API Gateway throttling)

## Success Criteria

✅ Frontend can authenticate users  
✅ Backend validates JWT tokens  
✅ Invalid tokens are rejected (401)  
✅ User ID extracted correctly  
✅ Webhook syncs users to database  
✅ CloudWatch logs show successful auth  
✅ No errors in production  

## Next Steps

After successful deployment:

1. **Update documentation** - Share API docs with frontend team
2. **Monitor metrics** - Watch CloudWatch for first week
3. **User testing** - Test with real users
4. **Performance tuning** - Adjust cache TTL if needed
5. **Add features** - Implement role-based access control

## Support

- **Setup Guide**: [docs/CLERK_SETUP.md](docs/CLERK_SETUP.md)
- **Testing Guide**: [docs/TESTING_AUTH.md](docs/TESTING_AUTH.md)
- **Implementation Details**: [CLERK_IMPLEMENTATION.md](CLERK_IMPLEMENTATION.md)

---

**Estimated Total Time: 25 minutes**

Need help? Check CloudWatch logs first, then review the detailed documentation.

