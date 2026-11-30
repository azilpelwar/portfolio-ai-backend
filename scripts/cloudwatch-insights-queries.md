# CloudWatch Logs Insights Queries

Use these queries in AWS CloudWatch Logs Insights to view all Lambda function logs together.

## Setup

1. Go to AWS Console → CloudWatch → Logs → Insights
2. Select all log groups matching pattern: `/aws/lambda/portfolio-ai-backend-*`
3. Paste one of the queries below
4. Set your time range and click "Run query"

---

## Query 1: All Logs (Most Recent First)

```
fields @timestamp, @logStream, @message
| filter @message like /.*/
| sort @timestamp desc
| limit 1000
```

**Use case:** General debugging, see all activity across all functions

---

## Query 2: Errors Only

```
fields @timestamp, @logStream, @message
| filter @message like /ERROR/ or @message like /Error/ or level = "error"
| sort @timestamp desc
| limit 500
```

**Use case:** Quickly identify errors across all functions

---

## Query 3: Specific Function Logs

```
fields @timestamp, @logStream, @message
| filter @logStream like /portfolio-analyzer/
| sort @timestamp desc
| limit 500
```

**Use case:** Focus on a specific function
**Tip:** Replace `portfolio-analyzer` with any function name

---

## Query 4: API Request Tracking

```
fields @timestamp, @logStream, @message
| filter @message like /POST/ or @message like /GET/ or @message like /PUT/ or @message like /DELETE/
| sort @timestamp desc
| limit 500
```

**Use case:** Track all API requests across all endpoints

---

## Query 5: Slow Requests (Duration > 1000ms)

```
fields @timestamp, @logStream, @duration, @message
| filter @duration > 1000
| sort @duration desc
| limit 100
```

**Use case:** Performance monitoring

---

## Query 6: User-Specific Activity

```
fields @timestamp, @logStream, @message
| filter @message like /userId/ or @message like /user_id/
| parse @message /userId[:\s]+["']?(?<userId>[^"'\s,}]+)/
| display @timestamp, userId, @logStream, @message
| sort @timestamp desc
| limit 500
```

**Use case:** Track activity for specific users

---

## Query 7: Database Query Monitoring

```
fields @timestamp, @logStream, @message
| filter @message like /query/ or @message like /SQL/ or @message like /postgres/
| sort @timestamp desc
| limit 300
```

**Use case:** Monitor database operations

---

## Query 8: Cold Start Analysis

```
fields @timestamp, @logStream, @initDuration, @duration
| filter @type = "REPORT"
| filter ispresent(@initDuration)
| stats count() as coldStarts, avg(@initDuration) as avgInitDuration, max(@initDuration) as maxInitDuration by @logStream
| sort coldStarts desc
```

**Use case:** Identify functions with frequent cold starts

---

## Query 9: Request Count by Function (Last Hour)

```
fields @timestamp, @logStream
| filter @type = "REPORT"
| stats count() as requestCount by @logStream
| sort requestCount desc
```

**Use case:** See which functions are most active

---

## Query 10: Custom Log Level Filtering

```
fields @timestamp, @logStream, level, @message
| filter level in ["error", "warn"]
| sort @timestamp desc
| limit 500
```

**Use case:** View warnings and errors only (requires structured logging)

---

## Tips

1. **Save Queries**: Click "Save" in CloudWatch Logs Insights to reuse queries
2. **Time Range**: Adjust the time range in the top-right for different periods
3. **Export**: Click "Export results" to download query results as CSV
4. **Visualize**: Click "Visualization" tab to create charts from query results
5. **Auto-refresh**: Enable auto-refresh for real-time monitoring

---

## Function Names Reference

- `clerkAuthorizer` - JWT authentication
- `portfolioAnalyzer` - AI portfolio analysis
- `dataFetcher` - Stock data fetching
- `currencyConverter` - Currency conversion
- `portfolioApi` - Portfolio CRUD operations
- `auth` - User authentication
- `brokerIntegration` - Broker integrations (Kite, etc.)
- `userSync` - Clerk webhook sync
- `chat` - Streaming chat agent
- `chatConfirm` - Confirm or cancel a pending action

---

## Chat turn logs (M3)

Log group: `/aws/lambda/portfolio-ai-backend-<stage>-chat`.

Each turn is one JSON line. `userIdHash` is the sha256 of the authorizer user id. The raw user id is not logged. Custom metrics use namespace `CapitalPulse/Chat`.

### Cost by hour

```
fields @timestamp, costUsd, modelId, stopReason, errorCode
| filter ispresent(costUsd)
| stats sum(costUsd) as usd, count(*) as turns by bin(1h)
```

### Turns with a tool error

```
fields @timestamp, conversationId, tools, errorCode, stopReason
| filter tools.0.status = "error" or errorCode = "TOOL_LIMIT"
| sort @timestamp desc
| limit 50
```

### Usage-limit and kill-switch rejections

```
fields @timestamp, errorCode, userIdHash, costUsd
| filter errorCode = "USAGE_LIMIT" or errorCode = "CHAT_DISABLED"
| stats count(*) as hits by errorCode, bin(1h)
```

### Slow turns

```
fields @timestamp, latencyMs, modelId, inputTokens, outputTokens, costUsd, stopReason
| filter latencyMs > 30000
| sort latencyMs desc
| limit 20
```

### Model errors and timeouts

```
fields @timestamp, errorCode, stopReason, latencyMs, conversationId
| filter errorCode = "MODEL_ERROR" or errorCode = "TURN_TIMEOUT" or errorCode = "INTERNAL"
| sort @timestamp desc
| limit 50
```


