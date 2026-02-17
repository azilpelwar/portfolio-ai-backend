# Environment Variables Configuration

This document lists all required and optional environment variables for the Portfolio AI Backend.

## Required Variables

### PostgreSQL Database

```bash
# RDS Endpoint
DB_HOST=your-rds-endpoint.region.rds.amazonaws.com

# Database Port (default: 5432)
DB_PORT=5432

# Database Name
DB_NAME=portfolio_ai

# Database User
DB_USER=postgres

# Database Password
DB_PASSWORD=your-secure-password

# Enable SSL for RDS (set to 'true')
DB_SSL=true
```

### Connection Pool Configuration

```bash
# Maximum number of clients in the pool
DB_POOL_MAX=20

# Minimum number of clients in the pool
DB_POOL_MIN=2

# Idle timeout in milliseconds
DB_IDLE_TIMEOUT=30000

# Connection timeout in milliseconds
DB_CONNECTION_TIMEOUT=10000
```

### AWS Configuration

```bash
# AWS Region
AWS_REGION=us-east-1

# Deployment stage (dev, staging, prod)
STAGE=dev
```

### Kite (Zerodha) Integration

```bash
# Kite API Key (from https://kite.trade/connect/login)
KITE_API_KEY=your-kite-api-key

# Kite API Secret
KITE_API_SECRET=your-kite-api-secret

# OAuth Redirect URL
KITE_REDIRECT_URL=https://your-domain.com/auth/kite/callback
```

### Encryption

```bash
# 64-character hex key for encrypting broker tokens
# Generate with: openssl rand -hex 32
TOKEN_ENCRYPTION_KEY=your-64-character-hex-encryption-key
```

### Clerk Authentication

```bash
# Clerk JWT Public Key (from Clerk Dashboard → API Keys → Show JWT Public Key)
# Must be in PEM format with BEGIN/END markers
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
Your_Clerk_Public_Key_Here
-----END PUBLIC KEY-----"

# Clerk Frontend API URL (without https://)
# Example: gentle-sheepdog-61.clerk.accounts.dev
CLERK_FRONTEND_API=your-app.clerk.accounts.dev

# Clerk Webhook Secret (from Clerk Dashboard → Webhooks)
# Starts with whsec_
CLERK_WEBHOOK_SECRET=whsec_your_webhook_secret_here

# Clerk Secret Key (from Clerk Dashboard → API Keys)
# Required for user sync webhook to fetch complete user data
# Starts with sk_test_ or sk_live_
CLERK_SECRET_KEY=sk_test_your_secret_key_here
```

### Plaid Integration

```bash
# Plaid Client ID (from https://dashboard.plaid.com → Team Settings → Keys)
PLAID_CLIENT_ID=your_plaid_client_id_here

# Plaid Secret (environment-specific)
# Sandbox: Use sandbox secret (free, test data)
# Development: Use development secret (free for 100 items, real data)
# Production: Use production secret (paid)
PLAID_SECRET=your_plaid_secret_here

# Plaid Environment
# Options: sandbox, development, production
PLAID_ENV=sandbox

# OAuth Redirect URI for Plaid Link
# Must match URL configured in Plaid Dashboard
PLAID_REDIRECT_URI=http://localhost:3000/broker/plaid/callback
```

### Gmail OAuth Integration

```bash
# Gmail OAuth Client ID (from Google Cloud Console → APIs & Services → Credentials)
# Format: xxxxxx.apps.googleusercontent.com
GMAIL_CLIENT_ID=your-gmail-client-id.apps.googleusercontent.com

# Gmail OAuth Client Secret
GMAIL_CLIENT_SECRET=your-gmail-client-secret

# Gmail OAuth Redirect URI
# Must match URL configured in Google Cloud Console
# Format: https://your-api.execute-api.us-east-1.amazonaws.com/dev/gmail/callback
GMAIL_REDIRECT_URI=https://your-api.execute-api.us-east-1.amazonaws.com/dev/gmail/callback
```

**⚠️ Security Notes:**
- Never commit `CLERK_SECRET_KEY` or `PLAID_SECRET` to version control
- Use different keys for development and production environments
- Plaid access tokens stored in database should be encrypted (production)
- The secret keys grant full API access - protect them carefully

**Where to Find These Values:**
1. **Clerk JWT Public Key & Secret Key:** [Clerk Dashboard](https://dashboard.clerk.com) → API Keys
2. **Clerk Frontend API:** Your Clerk application URL (visible in dashboard)
3. **Clerk Webhook Secret:** Clerk Dashboard → Webhooks → Your Endpoint → Signing Secret
4. **Plaid Client ID & Secrets:** [Plaid Dashboard](https://dashboard.plaid.com) → Team Settings → Keys
5. **Gmail OAuth Credentials:** [Google Cloud Console](https://console.cloud.google.com) → APIs & Services → Credentials → Create OAuth 2.0 Client ID

## Optional Variables

### Future Broker Integrations

```bash
# Questrade (coming soon)
QUESTRADE_CLIENT_ID=your-questrade-client-id
QUESTRADE_CLIENT_SECRET=your-questrade-client-secret

# Wealthsimple (coming soon)
WEALTHSIMPLE_CLIENT_ID=your-wealthsimple-client-id
WEALTHSIMPLE_CLIENT_SECRET=your-wealthsimple-client-secret
```

## Example Configuration File

Create a `.env` file in your project root:

```bash
# ============================================================================
# Portfolio AI Backend - Environment Variables
# ============================================================================

# PostgreSQL Database
DB_HOST=portfolio-db.abc123.us-east-1.rds.amazonaws.com
DB_PORT=5432
DB_NAME=portfolio_ai
DB_USER=postgres
DB_PASSWORD=MySecurePassword123!
DB_SSL=true

# Connection Pool
DB_POOL_MAX=20
DB_POOL_MIN=2
DB_IDLE_TIMEOUT=30000
DB_CONNECTION_TIMEOUT=10000

# AWS
AWS_REGION=us-east-1
STAGE=dev

# Kite Integration
KITE_API_KEY=abc123xyz789
KITE_API_SECRET=def456uvw012
KITE_REDIRECT_URL=https://myapp.com/auth/kite/callback

# Encryption
TOKEN_ENCRYPTION_KEY=a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6a7b8c9d0

# Clerk Authentication
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1234567890abcdef...
-----END PUBLIC KEY-----"
CLERK_FRONTEND_API=geg-61.clerk.accounts.dev
CLERK_WEBHOOK_SECRET=whsec_1234567890abcdefghijklmnopqrstuvwxyz
CLERK_SECRET_KEY=sk_test_1234567890abcdefghijklmnopqrstuvwxyz

# Plaid Integration
PLAID_CLIENT_ID=5fhjvjhv1c4jhvjhhtdht9c0d1e
PLAID_SECRET=1234567890abcdef1234567890abcdef
PLAID_ENV=sandbox
PLAID_REDIRECT_URI=http://localhost:3000/broker/plaid/callback

# Gmail OAuth Integration
GMAIL_CLIENT_ID=123456789-abcdefghijklmnop.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=GOCSPX-abcdefghijklmnopqrstuvwxyz
GMAIL_REDIRECT_URI=https://abc123.execute-api.us-east-1.amazonaws.com/dev/gmail/callback
```

## Serverless Framework Integration

Update `serverless.yml` to use environment variables:

```yaml
provider:
  name: aws
  runtime: nodejs18.x
  region: ${env:AWS_REGION, 'us-east-1'}
  stage: ${env:STAGE, 'dev'}
  
  environment:
    # Database
    DB_HOST: ${env:DB_HOST}
    DB_PORT: ${env:DB_PORT}
    DB_NAME: ${env:DB_NAME}
    DB_USER: ${env:DB_USER}
    DB_PASSWORD: ${env:DB_PASSWORD}
    DB_SSL: ${env:DB_SSL}
    DB_POOL_MAX: ${env:DB_POOL_MAX}
    DB_POOL_MIN: ${env:DB_POOL_MIN}
    DB_IDLE_TIMEOUT: ${env:DB_IDLE_TIMEOUT}
    DB_CONNECTION_TIMEOUT: ${env:DB_CONNECTION_TIMEOUT}
    
    # Kite
    KITE_API_KEY: ${env:KITE_API_KEY}
    KITE_API_SECRET: ${env:KITE_API_SECRET}
    KITE_REDIRECT_URL: ${env:KITE_REDIRECT_URL}
    
    # Encryption
    TOKEN_ENCRYPTION_KEY: ${env:TOKEN_ENCRYPTION_KEY}
    
    # Plaid
    PLAID_CLIENT_ID: ${env:PLAID_CLIENT_ID}
    PLAID_SECRET: ${env:PLAID_SECRET}
    PLAID_ENV: ${env:PLAID_ENV}
    PLAID_REDIRECT_URI: ${env:PLAID_REDIRECT_URI}
    
    # Gmail OAuth
    GMAIL_CLIENT_ID: ${env:GMAIL_CLIENT_ID}
    GMAIL_CLIENT_SECRET: ${env:GMAIL_CLIENT_SECRET}
    GMAIL_REDIRECT_URI: ${env:GMAIL_REDIRECT_URI}
```

## AWS Systems Manager Parameter Store (Recommended)

For production, store secrets in AWS Systems Manager Parameter Store:

```bash
# Store database password
aws ssm put-parameter \
  --name "/portfolio-ai/prod/db/password" \
  --value "your-password" \
  --type "SecureString"

# Store Kite API secret
aws ssm put-parameter \
  --name "/portfolio-ai/prod/kite/api-secret" \
  --value "your-kite-secret" \
  --type "SecureString"

# Store encryption key
aws ssm put-parameter \
  --name "/portfolio-ai/prod/encryption-key" \
  --value "your-encryption-key" \
  --type "SecureString"
```

Then reference in `serverless.yml`:

```yaml
provider:
  environment:
    DB_PASSWORD: ${ssm:/portfolio-ai/${self:provider.stage}/db/password~true}
    KITE_API_SECRET: ${ssm:/portfolio-ai/${self:provider.stage}/kite/api-secret~true}
    TOKEN_ENCRYPTION_KEY: ${ssm:/portfolio-ai/${self:provider.stage}/encryption-key~true}
```

## AWS Secrets Manager (Alternative)

For more complex secret management:

```bash
# Create secret
aws secretsmanager create-secret \
  --name portfolio-ai/prod/database \
  --secret-string '{
    "host": "your-rds-endpoint.rds.amazonaws.com",
    "port": "5432",
    "database": "portfolio_ai",
    "username": "postgres",
    "password": "your-password"
  }'
```

## Validation

Test your configuration:

```bash
# Check database connection
node -e "require('./src/database/connection').healthCheck()"

# Verify all required variables are set
node -e "
const required = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const missing = required.filter(v => !process.env[v]);
if (missing.length) {
  console.error('Missing variables:', missing);
  process.exit(1);
}
console.log('All required variables are set');
"
```

## Security Best Practices

1. **Never commit `.env` to version control**
   - Add `.env` to `.gitignore`
   - Use `.env.example` as a template

2. **Use strong passwords**
   - Minimum 16 characters
   - Mix of uppercase, lowercase, numbers, symbols

3. **Rotate credentials regularly**
   - Change database passwords quarterly
   - Regenerate API keys annually

4. **Limit access**
   - Use IAM roles for Lambda access
   - Restrict database access to Lambda security group

5. **Use AWS Secrets Manager for production**
   - Automatic rotation
   - Audit logging
   - Fine-grained access control

## Troubleshooting

### Database Connection Failed

```
Error: connect ECONNREFUSED
```

**Solution**: Check `DB_HOST` and security group rules

### SSL Certificate Error

```
Error: self signed certificate
```

**Solution**: Set `DB_SSL=true` and ensure `rejectUnauthorized: false` in connection config

### Missing Environment Variable

```
Error: DB_HOST is not defined
```

**Solution**: Ensure `.env` file exists and variables are loaded

### Invalid Encryption Key

```
Error: Invalid key length
```

**Solution**: Generate new key with `openssl rand -hex 32` (64 characters)

## References

- [AWS RDS Security](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.html)
- [Serverless Variables](https://www.serverless.com/framework/docs/providers/aws/guide/variables)
- [AWS Systems Manager Parameter Store](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-parameter-store.html)
- [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html)

