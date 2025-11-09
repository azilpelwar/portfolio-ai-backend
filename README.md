# Portfolio AI Backend

AI-powered portfolio manager backend with AWS services and PostgreSQL database.

## 🚀 Features

- **Portfolio Management**: Track stock holdings across multiple portfolios
- **Plaid Integration**: Connect 1000+ US/Canadian brokers (TD Ameritrade, Fidelity, Questrade, Wealthsimple, etc.)
- **Kite Integration**: Direct integration with Zerodha for Indian brokers
- **Multi-Currency Support**: USD, CAD, INR with automatic conversion
- **Real-time Sync**: Automatic portfolio synchronization from brokers
- **AI Analysis**: Portfolio insights using AWS Bedrock (Claude)
- **Secure**: Clerk JWT authentication, encrypted broker credentials
- **Scalable**: PostgreSQL RDS with connection pooling

## 📋 Tech Stack

- **Runtime**: Node.js 18+
- **Database**: PostgreSQL 15+ (AWS RDS)
- **Cloud**: AWS Lambda, API Gateway, RDS
- **Framework**: Serverless Framework
- **Authentication**: Clerk JWT
- **Financial Data**: Plaid (1000+ institutions)
- **Broker APIs**: Kite Connect, Plaid Investments
- **AI**: AWS Bedrock (Claude)

## 🏗️ Architecture

```
         ┌──────────┐
         │  Clerk   │ (Authentication)
         └────┬─────┘
              │
    ┌─────────▼─────────┐
    │   API Gateway     │
    │   + Authorizer    │
    └────────┬──────────┘
             │
    ┌────────┴──────┬─────────┬──────────┐
    │               │         │          │
┌───▼────┐ ┌───────▼──┐ ┌───▼────┐ ┌──▼──────┐
│Portfolio│ │ Broker   │ │Currency│ │AI Analyze│
│  API   │ │ Int.     │ │Convert │ │          │
└───┬────┘ └──┬───────┘ └───┬────┘ └──┬───────┘
    │         │             │          │
    └─────────┴─────────────┴──────────┘
                      │
               ┌──────▼──────┐
               │ PostgreSQL  │
               │  (AWS RDS)  │
               └─────────────┘
```

## 🔧 Setup

### Prerequisites

- Node.js 18+
- PostgreSQL 15+ (AWS RDS instance)
- AWS Account with Lambda/RDS access
- Serverless Framework CLI

### 1. Clone Repository

```bash
git clone git@github.com:azilpelwar/portfolio-ai-backend.git
cd portfolio-ai-backend
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root with the following values:

```env
# Database
DB_HOST=your-rds-endpoint.region.rds.amazonaws.com
DB_PORT=5432
DB_NAME=portfolio_ai
DB_USER=postgres
DB_PASSWORD=your-password
DB_SSL=true

# Clerk Authentication
CLERK_JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
Your_Clerk_Public_Key_Here
-----END PUBLIC KEY-----"
CLERK_FRONTEND_API=your-app.clerk.accounts.dev
CLERK_WEBHOOK_SECRET=whsec_your_webhook_secret
CLERK_SECRET_KEY=sk_test_your_secret_key

# Kite (Zerodha)
KITE_API_KEY=your-kite-api-key
KITE_API_SECRET=your-kite-api-secret
KITE_REDIRECT_URL=https://your-domain.com/auth/kite/callback

# Plaid Integration
PLAID_CLIENT_ID=your-plaid-client-id
PLAID_SECRET=your-plaid-secret
PLAID_ENV=sandbox
PLAID_REDIRECT_URI=http://localhost:3000/broker/plaid/callback

# Encryption
TOKEN_ENCRYPTION_KEY=$(openssl rand -hex 32)
```

See [docs/CLERK_SETUP.md](docs/CLERK_SETUP.md) for Clerk configuration and [docs/PLAID_INTEGRATION.md](docs/PLAID_INTEGRATION.md) for Plaid setup.

### 4. Create Database and Schema

**Option 1: Two-step setup (recommended)**
```bash
# Step 1: Create database
psql -h your-rds-endpoint.region.rds.amazonaws.com \
     -U postgres \
     -f src/database/setup.sql

# Step 2: Create tables, indexes, triggers
psql -h your-rds-endpoint.region.rds.amazonaws.com \
     -U postgres \
     -d portfolio_ai \
     -f src/database/schema.sql

# Step 3 (Optional): Add test data for development only
psql -h your-rds-endpoint.region.rds.amazonaws.com \
     -U postgres \
     -d portfolio_ai \
     -f src/database/seed.sql
```

**Option 2: Manual database creation**
```bash
# Step 1: Create database manually
psql -h your-rds-endpoint.region.rds.amazonaws.com \
     -U postgres \
     -c "CREATE DATABASE portfolio_ai;"

# Step 2: Create tables
psql -h your-rds-endpoint.region.rds.amazonaws.com \
     -U postgres \
     -d portfolio_ai \
     -f src/database/schema.sql
```

**Option 3: Using PostgreSQL client (pgAdmin, DBeaver, etc.)**
1. Connect to PostgreSQL server
2. Create new database: `portfolio_ai`
3. Connect to `portfolio_ai` database
4. Run `src/database/schema.sql`
5. (Optional) Run `src/database/seed.sql` for test data

**Note:** 
- `setup.sql` creates the database (run once)
- `schema.sql` creates tables, indexes, triggers, views, functions
- `seed.sql` is for development/testing only. In production, create users via the API.

### 5. Test Locally

```bash
# Test database connection
node -e "require('./src/database/connection').healthCheck()"

# Run serverless offline
npm run local
```

### 6. Deploy to AWS

```bash
# Install dependencies
npm install

# Deploy to development
npm run deploy:dev

# Deploy to production
npm run deploy:prod
```

After deployment:
1. Save your API Gateway URL from the output
2. Set up Clerk webhook in Dashboard (see [Clerk Setup](docs/CLERK_SETUP.md))
3. Update webhook secret in `.env` and redeploy
4. Test with frontend

**Detailed deployment guide:** [docs/DEPLOYMENT_STEPS.md](docs/DEPLOYMENT_STEPS.md)

## 📚 API Documentation

**Authentication**: All protected endpoints require `Authorization: Bearer <clerk-jwt-token>` header.

See [docs/CLERK_SETUP.md](docs/CLERK_SETUP.md) for authentication setup.

### Portfolio API

#### Get All Holdings
```bash
GET /portfolio
Headers: Authorization: Bearer eyJhbGciOiJSUzI1NiIs...

Response:
{
  "success": true,
  "data": [
    {
      "symbol": "AAPL",
      "shares": 10,
      "averagePurchasePrice": 150.00,
      "currentPrice": 180.00,
      "currency": "USD",
      "totalInvested": 1500.00,
      "currentValue": 1800.00,
      "pnl": 300.00
    }
  ]
}
```

#### Add/Update Holding
```bash
POST /portfolio
Headers: Authorization: Bearer eyJhbGciOiJSUzI1NiIs...
Body:
{
  "symbol": "AAPL",
  "shares": 10,
  "averagePurchasePrice": 150.00,
  "currentPrice": 180.00,
  "currency": "USD",
  "broker": "manual"
}
```

#### Get Portfolio Summary
```bash
GET /portfolio?summary=true
Headers: Authorization: Bearer eyJhbGciOiJSUzI1NiIs...

Response:
{
  "holdings": [...],
  "summary": {
    "totalHoldings": 5,
    "totalInvested": 50000,
    "totalValue": 55000,
    "totalPnl": 5000,
    "pnlPercentage": 10.0,
    "currencies": {
      "USD": { ... },
      "CAD": { ... }
    }
  }
}
```

### Broker Integration API

#### Connect Kite Account
```bash
POST /broker/kite/auth
Headers: Authorization: Bearer eyJhbGciOiJSUzI1NiIs...

Response:
{
  "authUrl": "https://kite.trade/connect/login?...",
  "state": "encoded-state"
}
```

#### Get Broker Status
```bash
GET /broker/status
Headers: Authorization: Bearer eyJhbGciOiJSUzI1NiIs...

Response:
{
  "brokers": {
    "kite": {
      "connected": true,
      "connectedAt": "2024-01-01T00:00:00Z",
      "lastSyncAt": "2024-01-15T12:00:00Z"
    }
  }
}
```

#### Sync Holdings
```bash
GET /broker/kite/holdings
Headers: Authorization: Bearer eyJhbGciOiJSUzI1NiIs...

Response:
{
  "success": true,
  "totalHoldings": 15,
  "lastSyncAt": "2024-01-15T12:00:00Z"
}
```

## 🗄️ Database Schema

### Tables

- **users** - User accounts (Clerk integration ready)
- **portfolios** - User portfolios (supports multiple)
- **holdings** - Stock holdings in portfolios
- **broker_connections** - Connected broker accounts (Kite, etc.)
- **plaid_items** - Plaid institution connections
- **plaid_accounts** - Investment accounts from Plaid

### Key Features

- Normalized design with foreign keys
- Automatic timestamp updates via triggers
- Pre-built views for common queries
- Helper functions for portfolio summaries
- Optimized indexes for performance

See `src/database/schema.sql` for detailed schema definition.

## 🔐 Security

- **Authentication**: Clerk JWT with Lambda Authorizer
- **Authorization**: Token-based API access control
- **Token Caching**: 5-minute authorizer cache for performance
- **Encryption**: AES-256 for broker tokens
- **SSL/TLS**: Encrypted database connections
- **SQL Injection Prevention**: Parameterized queries
- **CORS**: Configurable cross-origin policies
- **Webhook Verification**: Svix signature validation

## 🧪 Testing

```bash
# Run tests
npm test

# Test specific function
npm run invoke:local -- -f portfolioApi

# Check database connection
node -e "require('./src/database/connection').healthCheck()"
```

## 📊 Monitoring & Logging

All Lambda functions are configured with centralized logging to CloudWatch for easy debugging and monitoring.

### View All Logs Together

**Option 1: Using the Helper Script** (Recommended)
```bash
# View logs from the last hour
./scripts/view-logs.sh dev

# Tail logs in real-time
./scripts/view-logs.sh dev --follow

# View logs from the last 30 minutes
./scripts/view-logs.sh dev --since 30m
```

**Option 2: AWS CLI**
```bash
# View all function logs together
aws logs tail \
  /aws/lambda/portfolio-ai-backend-dev-* \
  --follow --since 1h --format short
```

**Option 3: CloudWatch Logs Insights**
1. Go to AWS Console → CloudWatch → Logs → Insights
2. Select all log groups matching: `/aws/lambda/portfolio-ai-backend-*`
3. Use one of the pre-built queries in `scripts/cloudwatch-insights-queries.md`

### Pre-Built CloudWatch Queries

See `scripts/cloudwatch-insights-queries.md` for ready-to-use queries:
- All logs (most recent first)
- Errors only
- Specific function logs
- API request tracking
- Performance monitoring (slow requests)
- User activity tracking
- Database query monitoring
- Cold start analysis

### Log Retention

Logs are retained for **14 days** by default. Adjust this in `serverless.yml`:
```yaml
provider:
  logRetentionInDays: 14  # Change to 7, 30, 60, etc.
```

## 📦 Project Structure

```
portfolio-ai-backend/
├── src/
│   ├── database/
│   │   ├── setup.sql               # Database creation
│   │   ├── schema.sql              # Tables, indexes, views
│   │   ├── seed.sql                # Test data (dev only)
│   │   ├── connection.js           # DB connection pool
│   │   ├── migrations/             # Database migrations
│   │   │   └── 002_plaid_integration.sql
│   │   └── models/                 # Data models
│   │       ├── users.js
│   │       ├── portfolios.js
│   │       ├── holdings.js
│   │       ├── brokers.js
│   │       ├── plaidItems.js
│   │       └── plaidAccounts.js
│   ├── functions/
│   │   ├── authorizer/             # Clerk JWT authorizer
│   │   ├── user-sync/              # Clerk webhook handler
│   │   ├── portfolio-api/          # Portfolio CRUD
│   │   ├── broker-integration/     # Kite OAuth & sync
│   │   ├── plaid-integration/      # Plaid connection & sync
│   │   ├── currency-converter/     # Multi-currency support
│   │   ├── data-fetcher/           # Stock data fetching
│   │   └── portfolio-analyzer/     # AI-powered analysis
│   └── shared/
│       ├── constants/
│       ├── models/
│       └── utils/
├── scripts/
│   ├── view-logs.sh                # Unified log viewer
│   ├── cloudwatch-insights-queries.md # Pre-built queries
│   └── README.md                   # Scripts documentation
├── docs/
│   ├── adr/                        # Architecture Decision Records
│   │   ├── README.md               # ADR index
│   │   └── 001-plaid-integration.md
│   ├── API_EXAMPLES.md             # API usage examples
│   ├── BROKER_INTEGRATION.md       # Broker setup guide
│   ├── CLERK_SETUP.md              # Auth setup guide
│   ├── CLERK_JWT_AUTHORIZATION.md  # JWT auth implementation
│   ├── DEPLOYMENT_STEPS.md         # Deployment guide
│   ├── ENVIRONMENT_VARIABLES.md    # Configuration guide
│   ├── PLAID_INTEGRATION.md        # Plaid setup & usage
│   └── TESTING_AUTH.md             # Auth testing guide
├── tests/
├── .gitignore
├── package.json
└── serverless.yml
```

## 🚧 Roadmap

- [x] PostgreSQL migration
- [x] Kite (Zerodha) integration
- [x] Plaid integration (1000+ brokers)
- [x] Clerk JWT authentication
- [x] User sync webhook
- [ ] Plaid webhooks for real-time updates
- [ ] Automatic daily sync
- [ ] Real-time price updates
- [ ] Portfolio performance analytics
- [ ] Tax loss harvesting suggestions
- [ ] Mobile app API endpoints

## 📖 Documentation

### Getting Started
- [Deployment Steps](docs/DEPLOYMENT_STEPS.md) - Quick deployment guide
- [Clerk Setup](docs/CLERK_SETUP.md) - Complete authentication setup
- [Testing Auth](docs/TESTING_AUTH.md) - Authentication testing procedures

### API & Integration
- [API Examples](docs/API_EXAMPLES.md) - Complete API usage examples
- [Broker Integration](docs/BROKER_INTEGRATION.md) - Broker connection guide
- [Plaid Integration](docs/PLAID_INTEGRATION.md) - Plaid setup and usage
- [Environment Variables](docs/ENVIRONMENT_VARIABLES.md) - Configuration reference
- [Clerk JWT Authorization](docs/CLERK_JWT_AUTHORIZATION.md) - JWT authentication implementation

### Architecture
- [ADR Index](docs/adr/README.md) - Architecture Decision Records
- [ADR 001: Plaid Integration](docs/adr/001-plaid-integration.md) - Plaid integration decision

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

MIT License - see LICENSE file for details

## 👤 Author

**Ankur Zilpelwar**
- GitHub: [@azilpelwar](https://github.com/azilpelwar)
- Repository: [portfolio-ai-backend](https://github.com/azilpelwar/portfolio-ai-backend)

## 🙏 Acknowledgments

- AWS Bedrock for AI capabilities
- Kite Connect API documentation
- PostgreSQL community
- Serverless Framework team

## 📞 Support

For issues, questions, or contributions:
- Open an issue on GitHub
- Check existing documentation
- Review CloudWatch logs for errors

---

**Ready to deploy?** Follow [docs/DEPLOYMENT_STEPS.md](docs/DEPLOYMENT_STEPS.md) for a quick 25-minute setup guide.
