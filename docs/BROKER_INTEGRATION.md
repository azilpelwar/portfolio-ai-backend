# Broker Integration Guide

Complete guide for integrating brokerage accounts with the Portfolio AI Backend using OAuth 2.0 and PostgreSQL.

## Overview

The broker integration system allows users to securely connect their brokerage accounts and automatically sync portfolio holdings. All broker credentials are encrypted and stored in PostgreSQL.

## Supported Brokers

| Broker | Status | Region | OAuth | Auto-Sync |
|--------|--------|--------|-------|-----------|
| **Kite (Zerodha)** | ✅ Active | India | OAuth 2.0 | ✅ Yes |
| Questrade | 🚧 Planned | Canada | OAuth 2.0 | 🚧 Planned |
| Wealthsimple | 🚧 Planned | Canada | OAuth 2.0 | 🚧 Planned |
| Interactive Brokers | 🚧 Planned | Global | OAuth 2.0 | 🚧 Planned |

## Architecture

### Database Schema

Broker connections are stored in PostgreSQL:

```sql
CREATE TABLE broker_connections (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL,
    broker_type VARCHAR(50) NOT NULL,
    connected BOOLEAN DEFAULT FALSE,
    connected_at TIMESTAMP,
    last_sync_at TIMESTAMP,
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,
    broker_user_id VARCHAR(255),
    broker_user_name VARCHAR(255),
    broker_email VARCHAR(255),
    UNIQUE(user_id, broker_type)
);
```

### Security Features

1. **AES-256 Encryption**: All OAuth tokens encrypted before storage
2. **State Parameter Validation**: CSRF protection with 10-minute expiry
3. **User Verification**: User must exist in database before connecting
4. **Secure Token Storage**: No plaintext credentials in database
5. **Connection Logging**: All connections tracked with timestamps

## Kite (Zerodha) Integration

### Prerequisites

1. **Kite Connect App**: Create app at [kite.trade/apps](https://kite.trade/apps/)
2. **User Account**: User must exist in database
3. **Environment Variables**: Configure API credentials

### Environment Setup

```bash
# Kite API Credentials
KITE_API_KEY=your_kite_api_key
KITE_API_SECRET=your_kite_api_secret
KITE_REDIRECT_URL=https://your-domain.com/auth/kite/callback

# Token Encryption (32 bytes = 64 hex characters)
TOKEN_ENCRYPTION_KEY=$(openssl rand -hex 32)
```

### OAuth Flow

#### 1. Initiate Connection

**Request:**
```bash
POST /broker/kite/auth
Content-Type: application/json
X-User-ID: user_abc123

{}
```

**Response:**
```json
{
  "success": true,
  "brokerType": "kite",
  "authUrl": "https://kite.trade/connect/login?api_key=xxx&state=yyy",
  "state": "encoded_state_string",
  "redirectUrl": "https://your-domain.com/auth/kite/callback",
  "message": "Redirect user to authUrl to complete Kite authorization"
}
```

**What happens:**
- System generates secure state parameter with user ID and timestamp
- Creates Kite OAuth URL with API key and state
- Returns URL for user to authorize

#### 2. User Authorization

User clicks the `authUrl` and:
1. Logs into their Kite account
2. Authorizes the application
3. Gets redirected back with `request_token`

#### 3. Complete Connection

**Request:**
```bash
POST /auth/kite/callback
Content-Type: application/json
X-User-ID: user_abc123

{
  "request_token": "token_from_kite_redirect",
  "state": "encoded_state_string"
}
```

**Response:**
```json
{
  "success": true,
  "brokerType": "kite",
  "message": "Kite account connected successfully",
  "broker": {
    "kiteUserId": "AB1234",
    "userName": "John Doe",
    "email": "john@example.com",
    "connectedAt": "2024-01-15T10:30:00Z"
  }
}
```

**What happens:**
- Validates state parameter (expires after 10 minutes)
- Verifies user exists in database
- Exchanges request token for access token with Kite
- Encrypts access token using AES-256
- Stores connection in `broker_connections` table
- Saves broker user details (no hardcoded values)

**Important: Token Expiry**
- **Kite access tokens expire daily** around **7:30-8:30 AM IST**
- Tokens are valid for one trading day only
- **Users must reconnect daily** after market open to get a new token
- There is **no automatic token refresh** - manual reconnection is required
- If sync fails with 403 error, the token has likely expired and reconnection is needed

### Sync Holdings

**Request:**
```bash
GET /broker/kite/holdings
X-User-ID: user_abc123
```

**Response:**
```json
{
  "success": true,
  "message": "Holdings synced successfully",
  "data": {
    "totalHoldings": 15,
    "lastSyncAt": "2024-01-15T12:00:00Z"
  }
}
```

**What happens:**
1. Verifies user has active Kite connection
2. Checks if token might be expired (tokens expire daily at 7:30-8:30 AM IST)
3. Decrypts access token from database
4. Fetches holdings from Kite API
5. Transforms Kite data to our schema
6. Deletes existing Kite holdings for user
7. Inserts new holdings into `holdings` table
8. Updates `last_sync_at` timestamp

**Error Handling:**
- If token expired: Returns 400 error with message to reconnect
- If 403 error from Kite API: Token has expired, requires reconnection
- If connection not found: Returns 400 error with message to connect first

### Data Transformation

Kite holdings are transformed to our PostgreSQL schema:

**From Kite API:**
```json
{
  "tradingsymbol": "RELIANCE",
  "exchange": "NSE",
  "quantity": 10,
  "average_price": 2500.50,
  "last_price": 2550.00,
  "pnl": 495.00,
  "instrument_token": 738561,
  "isin": "INE002A01018"
}
```

**To PostgreSQL:**
```sql
INSERT INTO holdings (
  user_id, symbol, shares, average_price, current_price,
  currency, broker_source, exchange, instrument_token, isin,
  total_invested, current_value, pnl
) VALUES (
  'user_abc123', 'RELIANCE.NS', 10, 2500.50, 2550.00,
  'INR', 'kite', 'NSE', '738561', 'INE002A01018',
  25005.00, 25500.00, 495.00
);
```

### Check Connection Status

**Request:**
```bash
GET /broker/status
X-User-ID: user_abc123
```

**Response:**
```json
{
  "success": true,
  "userId": "user_abc123",
  "totalConnections": 1,
  "activeConnections": 1,
  "brokers": {
    "kite": {
      "connected": true,
      "connectedAt": "2024-01-15T10:30:00Z",
      "lastSyncAt": "2024-01-15T12:00:00Z",
      "userName": "John Doe",
      "email": "john@example.com"
    }
  }
}
```

### Disconnect Broker

**Request:**
```bash
DELETE /broker/kite/disconnect
X-User-ID: user_abc123
```

**Response:**
```json
{
  "success": true,
  "message": "Kite account disconnected successfully"
}
```

**What happens:**
- Sets `connected = false` in database
- Nullifies encrypted tokens
- Sets `disconnected_at` timestamp
- Holdings remain in database (not deleted)

## Rate Limiting

### Kite API Limits

- **Rate Limit**: 3 requests per second
- **Implementation**: 100ms delay between requests
- **Retry Logic**: 3 attempts with exponential backoff
- **Timeout**: 10 seconds per request

```javascript
// Rate limiting configuration
const RATE_LIMIT_DELAY = 100; // 100ms between requests
const MAX_RETRIES = 3;
const RETRY_DELAY = 2000; // 2 seconds base delay
```

## Error Handling

### Common Errors

#### 1. User Not Found
```json
{
  "error": "User user_abc123 does not exist. Please create user account first."
}
```
**Solution**: Create user via `POST /users` before connecting broker

#### 2. Invalid State Parameter
```json
{
  "error": "State parameter expired (session timeout)"
}
```
**Solution**: Complete OAuth flow within 10 minutes

#### 3. Authentication Failed
```json
{
  "error": "Authentication failed. Please reconnect your Kite account."
}
```
**Solution**: Token expired, reconnect broker

#### 4. Broker Not Connected
```json
{
  "error": "Kite account not connected",
  "message": "Please connect your Kite account first"
}
```
**Solution**: Complete OAuth flow first

#### 5. Missing Configuration
```json
{
  "error": "Kite API configuration missing",
  "details": "Kite API key or secret is not configured"
}
```
**Solution**: Set `KITE_API_KEY` and `KITE_API_SECRET` environment variables

## Security Best Practices

### 1. Token Encryption

All OAuth tokens are encrypted using AES-256:

```javascript
// Encryption
const iv = crypto.randomBytes(16);
const cipher = crypto.createCipheriv('aes-256-cbc', ENCRYPTION_KEY, iv);
let encrypted = cipher.update(accessToken, 'utf8', 'hex');
encrypted += cipher.final('hex');
const encryptedToken = iv.toString('hex') + ':' + encrypted;

// Decryption
const [ivHex, encryptedText] = encryptedToken.split(':');
const iv = Buffer.from(ivHex, 'hex');
const decipher = crypto.createDecipheriv('aes-256-cbc', ENCRYPTION_KEY, iv);
let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
decrypted += decipher.final('utf8');
```

### 2. State Parameter

OAuth state includes:
- User ID
- Timestamp (expires in 10 minutes)
- Random string (16 bytes)
- Broker type

Encoded as base64: `Base64(userId:timestamp:random:brokerType)`

### 3. User Validation

Before any broker operation:
```javascript
const user = await usersModel.getUserById(userId);
if (!user) {
  throw new Error('User does not exist. Please create user account first.');
}
```

### 4. Database Constraints

```sql
-- Prevent duplicate connections
UNIQUE(user_id, broker_type)

-- Cascade delete on user removal
ON DELETE CASCADE
```

## Testing

### Local Testing

1. **Setup environment:**
```bash
cp .env.example .env
# Add your Kite credentials
```

2. **Create test user:**
```bash
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "test_user",
    "email": "test@example.com",
    "name": "Test User"
  }'
```

3. **Initiate OAuth:**
```bash
curl -X POST http://localhost:3000/broker/kite/auth \
  -H "X-User-ID: test_user"
```

4. **Complete OAuth** (use returned authUrl in browser)

5. **Sync holdings:**
```bash
curl -X GET http://localhost:3000/broker/kite/holdings \
  -H "X-User-ID: test_user"
```

### Integration Tests

```bash
# Test connection flow
npm run test:integration -- broker-integration

# Test with mock Kite API
MOCK_KITE_API=true npm test
```

## Adding New Brokers

### 1. Add Configuration

```javascript
const QUESTRADE_CONFIG = {
    baseUrl: 'https://api.questrade.com',
    loginUrl: 'https://login.questrade.com',
    apiKey: process.env.QUESTRADE_API_KEY,
    apiSecret: process.env.QUESTRADE_API_SECRET
};
```

### 2. Implement OAuth Functions

```javascript
async function initiateQuestradeAuth(userId, state) {
    const authUrl = new URL(QUESTRADE_CONFIG.loginUrl);
    authUrl.searchParams.set('client_id', QUESTRADE_CONFIG.apiKey);
    authUrl.searchParams.set('state', state);
    // ... implementation
}

async function handleQuestradeCallback(userId, requestToken, state) {
    // Exchange token
    // Validate user exists
    // Encrypt and store
    // ... implementation
}
```

### 3. Add Data Transformation

```javascript
function transformQuestradeHolding(questradeHolding) {
    return {
        symbol: questradeHolding.symbol,
        shares: questradeHolding.totalQuantity,
        averagePrice: questradeHolding.averageEntryPrice,
        currentPrice: questradeHolding.currentMarketValue / questradeHolding.totalQuantity,
        currency: 'CAD',
        brokerSource: 'questrade',
        // ... more fields
    };
}
```

### 4. Update Routes

```javascript
if (method === 'POST' && path.includes('/broker/questrade/auth')) {
    return await initiateAuth(event);
}

if (method === 'POST' && path.includes('/auth/questrade/callback')) {
    return await handleQuestradeCallback(event);
}
```

## Monitoring

### CloudWatch Metrics

Monitor these metrics:
- Connection success/failure rate
- Sync duration
- API error rates
- Token refresh frequency

### Logs

Key events logged:
- OAuth initiation
- Connection success/failure
- Holdings sync start/complete
- API errors
- Rate limit hits

### Alerts

Set up alerts for:
- Connection failure rate > 10%
- Sync duration > 30 seconds
- API error rate > 5%

## Troubleshooting

### Debug OAuth Flow

```javascript
// Enable debug logging
console.log('OAuth state:', state);
console.log('Request token:', requestToken);
console.log('API response:', tokenResponse.data);
```

### Check Database Connection

```sql
-- View all broker connections
SELECT user_id, broker_type, connected, connected_at, last_sync_at
FROM broker_connections;

-- Check for specific user
SELECT * FROM broker_connections 
WHERE user_id = 'user_abc123';
```

### Verify Token Encryption

```bash
# Generate test encryption key
openssl rand -hex 32

# Test encryption/decryption
node -e "
const crypto = require('crypto');
const key = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY, 'hex');
// Test encrypt/decrypt
"
```

## FAQ

**Q: How long do tokens last?**
A: Kite access tokens are valid for the trading day. Refresh daily.

**Q: Can users connect multiple brokers?**
A: Yes, one connection per broker type per user.

**Q: What happens to holdings on disconnect?**
A: Holdings remain in database, new syncs won't happen until reconnected.

**Q: Are partial holdings syncs supported?**
A: No, each sync replaces all broker holdings to ensure consistency.

**Q: How are currency conversions handled?**
A: Each holding stores its native currency. Use currency-converter API for conversions.

## Resources

- [Kite Connect API Documentation](https://kite.trade/docs/connect/v3/)
- [OAuth 2.0 Specification](https://oauth.net/2/)
- [PostgreSQL Encryption Best Practices](https://www.postgresql.org/docs/current/encryption-options.html)
- [AWS Lambda Environment Variables](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html)

## Support

For broker integration issues:
1. Check CloudWatch logs for error details
2. Verify environment variables are set
3. Test OAuth flow with debug logging
4. Review database connection status
5. Contact broker API support if needed

