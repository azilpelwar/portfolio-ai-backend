# ADR 001: Plaid Integration for Investment Account Connectivity

## Status
**Accepted** - October 26, 2025

## Context

Users need to connect their investment accounts from various brokers (US, Canadian, and potentially other regions) to automatically sync their portfolio holdings. Manual entry is error-prone and time-consuming. We need a reliable, secure, and scalable solution to connect to multiple financial institutions.

### Problem Statement
- Manual portfolio entry creates friction and errors
- Building individual integrations for each broker (TD Ameritrade, Questrade, Wealthsimple, Fidelity, etc.) would be prohibitively time-consuming
- Need to support multiple regions (US, Canada) with varying broker APIs
- Security and compliance requirements for handling financial credentials
- Need real-time or near-real-time holdings synchronization

### Constraints
- Must support investment/brokerage accounts specifically
- Must work with existing PostgreSQL database
- Must integrate with existing Clerk authentication
- Must be cost-effective for early-stage users
- Must handle multiple currencies (USD, CAD, etc.)

## Decision

We will use **Plaid** as our financial data aggregation platform for investment account connectivity.

### Why Plaid?

1. **Broad Institution Coverage**
   - 1000+ financial institutions supported
   - Covers US brokers: TD Ameritrade, Fidelity, Schwab, Robinhood, E*TRADE, etc.
   - Covers Canadian brokers: Questrade, Wealthsimple, RBC, TD Canada, etc.
   - Continuously expanding coverage

2. **Investment-Specific Product**
   - `investments` product provides holdings data with detailed security information
   - Includes ticker symbols, quantities, prices, account types (brokerage, IRA, 401k)
   - Supports multiple account types within same institution

3. **Cost-Effective**
   - Sandbox: FREE forever (testing)
   - Development: FREE for up to 100 connections (real data testing)
   - Production: $0.20-$0.60 per connection/month
   - No upfront costs or minimum commitments

4. **Security & Compliance**
   - SOC 2 Type II certified
   - PCI DSS compliant
   - Never stores user credentials
   - Encryption in transit and at rest
   - OAuth-based authentication flow

5. **Developer Experience**
   - Well-documented REST API
   - Official Node.js SDK
   - Pre-built Link UI component for institution connection
   - Webhook support for real-time updates
   - Excellent error handling and status codes

6. **Scalability**
   - Enterprise-grade infrastructure
   - 99.9% uptime SLA
   - Handles millions of connections
   - Automatic retry and error recovery

### Alternatives Considered

#### Option 1: Direct Broker APIs
- **Pros**: No third-party dependency, potentially lower cost
- **Cons**: 
  - Each broker has different API (50+ integrations needed)
  - Many require broker approval/partnership
  - Maintenance burden is extremely high
  - No standardized data format
  - Many brokers don't offer APIs to retail apps
- **Verdict**: Not feasible for early stage

#### Option 2: Yodlee
- **Pros**: Mature platform, extensive coverage
- **Cons**:
  - More expensive ($1-2 per connection)
  - Older technology stack
  - Less developer-friendly
  - Slower innovation cycle
- **Verdict**: Cost prohibitive

#### Option 3: MX
- **Pros**: Good coverage, modern platform
- **Cons**:
  - Higher minimum commitments
  - Less transparent pricing
  - Smaller community
- **Verdict**: Too expensive for early stage

#### Option 4: Screen Scraping Libraries
- **Pros**: Full control, no ongoing costs
- **Cons**:
  - Breaks frequently with broker UI changes
  - Legal gray area
  - Security concerns
  - No support for MFA
  - Extremely high maintenance
- **Verdict**: Not viable

## Implementation Details

### Architecture

```
┌──────────────┐
│   Frontend   │
│  (React)     │
└──────┬───────┘
       │
       │ 1. Request link_token
       ▼
┌──────────────────────────┐
│  Plaid Integration       │
│  Lambda Function         │
│  /plaid endpoint         │
└──────┬───────────────────┘
       │
       │ 2. Create link token
       ▼
┌──────────────────────────┐
│  Plaid API               │
│  (plaidClient)           │
└──────┬───────────────────┘
       │
       │ 3. Return link_token
       ▼
┌──────────────┐
│   Frontend   │
│  Opens Plaid │
│  Link Modal  │
└──────┬───────┘
       │
       │ 4. User connects institution
       │    Returns public_token
       ▼
┌──────────────────────────┐
│  Plaid Integration       │
│  Lambda                  │
└──────┬───────────────────┘
       │
       │ 5. Exchange for access_token
       │    Store in database
       │    Fetch accounts & holdings
       ▼
┌──────────────────────────┐
│  PostgreSQL Database     │
│  - plaid_items           │
│  - plaid_accounts        │
│  - holdings              │
└──────────────────────────┘
```

### Database Schema

**New Tables:**
- `plaid_items`: Stores institution connections (access tokens)
- `plaid_accounts`: Stores individual investment accounts
- `holdings`: Extended to include `plaid_account_id` and `broker_source = 'plaid'`

### API Endpoints

Single endpoint with action-based routing:
- `POST /plaid` with `action` parameter:
  - `create_link_token`: Initialize Plaid Link
  - `exchange_token`: Connect institution after user auth
  - `sync_holdings`: Sync holdings for one institution
  - `sync_all`: Sync all connected institutions
  - `get_institutions`: List user's connections
  - `disconnect`: Remove connection
  - `get_accounts`: List accounts for institution

### Security Measures

1. **Access Token Storage**
   - Stored in PostgreSQL (encrypted in future enhancement)
   - Only accessible via authenticated Lambda functions
   - User can only access their own tokens

2. **Authentication**
   - All endpoints protected by Clerk JWT authorizer
   - User ID extracted from JWT
   - Row-level security (user can only access their data)

3. **Token Management**
   - Public tokens are ephemeral (short-lived)
   - Access tokens rotated on Plaid's side
   - Webhook support for token refresh notifications

## Consequences

### Positive

1. **Rapid Development**
   - Implemented in 1 day vs months for direct integrations
   - Pre-built UI reduces frontend work
   - Comprehensive documentation

2. **User Experience**
   - Professional, trusted UI (Plaid Link)
   - Support for 1000+ institutions
   - Automatic credential validation
   - MFA support built-in

3. **Maintenance**
   - Plaid handles institution API changes
   - No need to monitor broker updates
   - Automatic error recovery
   - Webhook notifications for issues

4. **Scalability**
   - Can support unlimited users
   - Multi-region support ready
   - Performance handled by Plaid infrastructure

5. **Cost Efficiency**
   - Free during development/testing
   - Low variable cost in production
   - No fixed costs or minimums

### Negative

1. **Third-Party Dependency**
   - Reliant on Plaid's uptime and service
   - **Mitigation**: Plaid has 99.9% SLA, widely trusted by major fintech companies

2. **Cost Scaling**
   - $0.20-$0.60 per connection/month adds up
   - Example: 10,000 users × 2 brokers avg = $4,000-$12,000/month
   - **Mitigation**: Revenue should cover costs; can negotiate volume discounts

3. **Data Access Limitations**
   - Limited to what Plaid provides
   - Some brokers may have incomplete data
   - **Mitigation**: Most major brokers fully supported; can supplement with manual entry

4. **Institution Coverage Gaps**
   - Some smaller brokers not supported
   - International coverage varies
   - **Mitigation**: Covers 95%+ of user needs; can add manual fallback

5. **Token Management**
   - Access tokens can expire or require re-authentication
   - **Mitigation**: Webhook support for proactive re-auth requests

### Technical Debt

1. **Access Token Encryption**: Currently stored in plaintext, should encrypt in database
2. **Webhook Implementation**: Not yet implemented for real-time updates
3. **Automatic Daily Sync**: Manual trigger only, should add scheduled job
4. **Error Recovery UI**: Need better user messaging for auth failures
5. **Rate Limiting**: Should add rate limiting on Plaid endpoints

## Migration Path

### Phase 1: Initial Implementation (Completed)
- ✅ Database migration (002_plaid_integration.sql)
- ✅ Plaid models (plaidItems, plaidAccounts)
- ✅ Lambda function with 7 actions
- ✅ Serverless.yml configuration
- ✅ Sandbox testing

### Phase 2: Production Readiness (Next)
- [ ] Encrypt access tokens in database
- [ ] Add Plaid webhooks endpoint
- [ ] Implement daily sync schedule (EventBridge)
- [ ] Add rate limiting
- [ ] Production Plaid credentials
- [ ] Load testing

### Phase 3: Enhancements (Future)
- [ ] Transaction history sync
- [ ] Real-time balance updates
- [ ] Cost basis tracking
- [ ] Dividend tracking
- [ ] Portfolio auto-creation per account
- [ ] Multi-factor re-authentication UI

## Rollback Strategy

If Plaid integration needs to be disabled:

1. **Disable Function**: Comment out `plaidIntegration` in serverless.yml
2. **Keep Data**: Don't drop tables, just mark items as inactive
3. **Manual Entry**: Users fall back to manual portfolio entry
4. **Re-enable**: Can re-enable anytime, data preserved

## Monitoring & Success Metrics

### Key Metrics
- Number of connected institutions
- Connection success rate
- Sync success rate
- Average holdings per user
- Time to first sync
- Token expiration rate
- User adoption rate

### Alerts
- Plaid API errors > 5% 
- Token expiration rate > 10%
- Sync failures > 3 consecutive attempts
- Lambda function errors
- Database connection issues

### Logs
- CloudWatch logs for all Plaid operations
- User connection events
- Sync operations and results
- Error details for debugging

## References

- [Plaid Documentation](https://plaid.com/docs/)
- [Plaid Investments Product](https://plaid.com/docs/investments/)
- [Plaid Pricing](https://plaid.com/pricing/)
- [Plaid Security](https://plaid.com/security/)
- [Node.js SDK](https://github.com/plaid/plaid-node)

## Decision Makers

- **Architecture**: Technical Lead
- **Security Review**: Security Team
- **Cost Approval**: Finance Team
- **Product Approval**: Product Manager

## Related Documents

- `/docs/PLAID_INTEGRATION.md` - Setup and usage guide
- `/docs/ENVIRONMENT_VARIABLES.md` - Configuration
- `/docs/BROKER_INTEGRATION.md` - Overall broker strategy
- `/src/database/migrations/002_plaid_integration.sql` - Database schema
- `/src/functions/plaid-integration/index.js` - Implementation

---

**Last Updated**: October 26, 2025
**Author**: Development Team
**Reviewers**: Architecture Review Board

