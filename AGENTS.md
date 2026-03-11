# AGENTS.md

## Cursor Cloud specific instructions

### Overview
Serverless Node.js backend (Serverless Framework v3) for an AI-powered portfolio manager. Single service with 11 Lambda functions behind API Gateway, backed by PostgreSQL. Local dev uses `serverless-offline`.

### Services
| Service | Start Command | Port | Notes |
|---------|--------------|------|-------|
| PostgreSQL | `sudo pg_ctlcluster 16 main start` | 5432 | Must be running before the API |
| API (serverless-offline) | `npm run local` | 3000 | All Lambda functions exposed locally |

### Key Caveats
- **No ESLint config**: `npm run lint` fails because no `.eslintrc*` file exists in the repo. This is a pre-existing issue.
- **Tests are script-based**: `npm test` (Jest) fails because the two test files (`src/shared/constants/currencies.test.js`, `src/shared/models/portfolio.test.js`) use `console.log` assertions, not Jest `describe/it/expect`. Run them directly with `node <file>`.
- **Unauthenticated endpoints**: Only `/dev/data-fetch`, `/dev/currency-convert`, and `/dev/webhooks/clerk` work without Clerk JWT. All other endpoints require a valid `Authorization: Bearer <clerk-jwt>` header.
- **DB defaults**: When no `.env` is present, `src/database/connection.js` falls back to `localhost:5432`, user `postgres`, password `postgres`, database `portfolio_ai`.
- **Seed data partial index**: The `seed.sql` `ON CONFLICT (user_id, symbol, broker_source) DO NOTHING` clause fails because holdings uses partial unique indexes, not standard unique constraints. Insert holdings directly without `ON CONFLICT`, or delete and re-insert.
- **Package manager**: Use `yarn` (repo has `yarn.lock`).

### Quick Reference
- Dev server: `npm run local` (see README for full API docs)
- DB health check: `node -e "require('dotenv').config(); const db = require('./src/database/connection'); db.healthCheck().then(console.log).then(() => db.closePool())"`
- Environment variables: see `docs/ENVIRONMENT_VARIABLES.md`
- API examples: see `docs/API_EXAMPLES.md`
