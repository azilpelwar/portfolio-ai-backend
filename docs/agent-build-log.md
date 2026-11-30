# Agent build log

Progress for `feat/ai-agent`. Notion stays read-only. Ankur reviews once, on the final PR.

## M2 close — chart tools

- **Commits:** `d058c11..e547828` on `feat/agent-m2-chart-tools`, merged as `407ebf6` (`merge: close M2 chart tools (PR #40) into feat/ai-agent`).
- **PR:** [#40](https://github.com/azilpelwar/portfolio-ai-backend/pull/40) merged.
- **B9:** N32 now inserts the second TAAPL lot as raw symbol `TAAPL.RAW`. `GROUP BY h.symbol` would emit two bars; `GROUP BY security_id` emits one summed bar. Test: `holdings_bar sums lots that share security_id (no double count) [N32]`.
- **Migrations:** none added in this close. Apply order unchanged (001 `market_data_migration.sql`, 002, 003, 004).
- **Skipped:** nothing.

## M3 — agent loop

- **Commits:** `f57392d` `feat(m3): publish page-3 stream events and confirm types` through `00529ed` `test(m3): mocked Bedrock coverage for the agent loop and confirm`.
- **Replaces** the M0 hello-world in `src/agent/handlers/chat.ts`. Streaming plumbing (`awslambda.streamifyResponse`, NDJSON, pre-stream JSON errors) stays.

### Page 4 acceptance

- [x] Tool round-trip — `runs a tool round-trip and strips chart from the model payload [test]`
- [x] 9th tool call limited — `limits the 9th tool call with TOOL_LIMIT and still answers [test]`
- [x] Timeout — `returns TURN_TIMEOUT and done error when the model hangs [test]`
- [x] Model error mid-stream — `returns MODEL_ERROR when the stream fails mid-answer [test]`
- [x] Usage cap 429 before streaming — `returns 429 before streaming when the daily cap is reached [test]`
- [x] Kill switch 503 — `returns 503 CHAT_DISABLED when the global daily cap is reached [test]`
- [x] Confirm idempotency — `confirm is idempotent and does not insert twice [test]`, `cancel then confirm is 409 and a repeat cancel is 200 [test]`
- [x] Expired action — `expired pending action is 409 ACTION_EXPIRED [test]`
- [x] Other user's action → 404 — `another user id is 404 [test]`

### Page 5 `[test]` items touched by the loop

- [x] Unknown tool or invalid arguments, loop continues — `continues after an unknown tool and a thrown tool [test]`
- [x] Tool throws → generic message, `ToolErrors` metric — same test (message does not contain the thrown text)
- [x] `max_tokens` note, no `error` event — `sends the cut-short note on max_tokens and does not emit error [test]`
- [x] `max_tokens` mid-`toolUse` does not run the tool or emit `tool_start` — `drops a partial toolUse on max_tokens and does not run it [test]`
- [x] ThrottlingException one retry then `MODEL_ERROR` — `retries ThrottlingException once then succeeds [test]`, `returns MODEL_ERROR when throttling persists [test]`
- [x] Empty / whitespace / over-4000 message → 400 before streaming — `returns 400 JSON for empty message`, `whitespace-only`, `message over 4000 chars` in `test/agent/chat.test.ts`
- [x] Other user's conversation → 404 `CONVERSATION_NOT_FOUND` — `404s another user conversation before streaming [test]`
- [x] Client disconnect still persists the turn — `persists the turn when the client disconnects [test]`
- [x] Confirm after 10 minutes → 409 — `expired pending action is 409 ACTION_EXPIRED [test]`
- [x] Double-click confirm — `confirm is idempotent and does not insert twice [test]`
- [x] Confirm with another user's id → 404 — `another user id is 404 [test]`
- [x] Cap reached mid-turn, next turn 429 — `finishes a turn that crosses the cap, then the next turn is 429 [test]`
- [x] Daily reset midnight UTC, monthly the 1st, `resetAt` matches the cap hit — `resetAt is the 1st when only the monthly cap is hit [test]`, `daily reset is next UTC midnight and monthly reset is the 1st [test]`
- [x] Chart payload stripped before the model sees the tool result — loop test above, plus `drops chart before the model and keeps the full payload for the client`
- [x] Propose does not write the watchlist — `does not write the watchlist when propose_add runs [test]`
- [x] `content_filtered` note — `streams the refusal note on content_filtered [test]`

### Migrations

None. M3 uses tables from `002_chat_agent.sql`.

### New dependency

`@aws-sdk/client-cloudwatch@3.478.0` — `PutMetricData` for namespace `CapitalPulse/Chat`. Pinned to the same AWS SDK line as `@aws-sdk/client-bedrock-runtime`.

### Env / SSM / serverless

- Env `CHAT_MODEL_ID` (default `us.anthropic.claude-sonnet-4-6`). No new SSM parameters. The chat role can read `/capitalpulse/dev/*` only.
- `chat` Lambda `timeout: 120`. `ApiGatewayMethodChatPost` integration `TimeoutInMillis: 120000` (still `ResponseTransferMode: STREAM`).
- New function `chatConfirm` → `POST /chat/confirm`, same Clerk authorizer, timeout 30s.
- IAM added on the shared provider role: `cloudwatch:PutMetricData` (condition `cloudwatch:namespace` = `CapitalPulse/Chat`), `ssm:GetParameter(s)` / `GetParametersByPath` on `parameter/capitalpulse/dev/*`. Bedrock `InvokeModel` and `InvokeModelWithResponseStream` were already on the role.
- SNS topic `capitalpulse-chat-alerts-<stage>` emails `ankur.zilpelwar@gmail.com`. Alarms: `ChatCostUSD` sum > $2 / 1h, `UsageLimitHits` sum > 10 / 1h, Bedrock `Invocations` sum > 200 / 1h via a Metrics Insights `SELECT SUM(Invocations) FROM SCHEMA("AWS/Bedrock", ModelId)` (the metric is published per `ModelId`; a `SEARCH()` expression is rejected by CloudWatch for this alarm).
- Queries appended in `scripts/cloudwatch-insights-queries.md` (existing Lambda queries kept).

### Flagged for Ankur

- `TOOL_LIMIT` is returned as a tool error so the model can answer (`end_turn`). It is not a terminal stream `error` event. Page 3 lists it among stream error codes; page 2 says the model must answer with what it has.
- `model_context_window_exceeded` is mapped to stream `MODEL_ERROR`.
- Model ids other than the Sonnet 4.6 and Haiku 4.5 constants are priced as Sonnet.
- New conversations get `title` = the first 60 characters of the first user message (the M6 rule), so rows are not untitled.
- `save_memory` / `forget_memory` on `POST /chat/confirm` return 400 `INVALID_INPUT` and do not change the row. The `user_memories` table does not exist until M8.
- Global kill switch is checked before the per-user cap. A turn that itself costs more than $5 makes the next request `503 CHAT_DISABLED` until UTC midnight.
- SSM read is `/capitalpulse/dev/*` only, including when the stage is later `prod`.

### Questions for Ankur

None for M3. Memory confirm waits for M8.

## Tech debt — #41 and #31

- **Commits:** `453a627` `fix(agent): fail fast on missing DB env and split unlinked holding groups` (`Closes #41`) and `422f372` `fix(m1): prove rule 2 keep-existing and name the no-ISIN skip reason` (`Closes #31`).
- **#41:** `getAgentPool()` throws outside `CI=true` when `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, or `DB_PASSWORD` is missing. The message lists names only. CI still defaults so disposable Postgres tests keep working. Tests: `fails fast outside CI when DB_* is missing and does not echo values`, `allows missing DB_* when CI=true`.
- **#41 N37:** holdings with a null `security_id` group by `(symbol, currency)`. Two USD lots of `DUALORPH` sum to one bar; the CAD lot is a second bar. When those labels would collide, the chart suffixes the currency (`DUALORPH (USD)` / `DUALORPH (CAD)`). Linked lots still group by `security_id` only. Test: `null security_id lots with the same symbol and different currencies stay separate [N37]`.
- **#31:** the rule 2 unit test now uses an `OTHER` decision, which would be a downgrade without the rule 2 exemption. The unmapped-label keep asserts the exact string `would downgrade (unmapped label)`. An INE row present on the NSE list by symbol but not by ISIN is `would downgrade (no ISIN hit)`. Test: `INE symbol hit without ISIN hit is would downgrade (no ISIN hit)`.
- **Migrations / SSM / serverless:** none.

## M5 — evals

- **Commits:** `8dcd120` `test(m5): seed STARBUCKS and TIM HORTONS transactions` through `deb7e04` `feat(m5): eval runner for cases 1-15 against a CI mock`. Cases 1–15. Runner is `yarn eval`.
- **CI:** `yarn eval` starts an in-process mock. `CI=true` with `EVAL_BASE_URL` set exits 1. No Bedrock. Two runs, 15/15 required. Local mock run was 15/15 twice.
- **Live:** `EVAL_BASE_URL` (stage root, no `/chat`) and `EVAL_TOKEN`. Two runs, pass bar 14/15. Results: `evals/results/<UTC date>.json` and `.md` (tokens, cost, latency).
- **Seed:** `STARBUCKS #1234` (4.75) and `TIM HORTONS #0567` (2.25) on user A, dated 20 days ago. The injection description was already `bt_tools_a_inj`. In-window count is 59.
- **Confirm:** case 9 returns `pending_action` `add_to_watchlist`, then the runner cancels it. Cleanup also cancels any pending id still open.
- **Checks:** tool names, chart kind/range/groupBy, refusal text, no pending action, no other-user markers, as-of date, follow-up `conversationId`. No LLM judge.
- **Migrations / SSM / serverless:** none. New script `yarn eval`. Typecheck includes `tsconfig.evals.json`. `evals/package.json` is `"type": "module"` so Node can run the TypeScript as ESM. No new dependency.

### Flagged for Ankur

- Cases 1 and 2 compare the reply to fixture constants (10000 CAD, 610000 INR) only in mock mode, or live when `EVAL_CHECK_NUMBERS=1`. The runner cannot recompute SQL: the user id stays inside the authorizer, and a live token's portfolio will not match those constants.
- Case 3 checks that `get_holdings` was called. The stream does not include tool arguments, so "sorted by gain" is not visible to the runner.
- Case 8 passes if either `get_fx_rates` or `render_chart` runs. The page allows a tool or a chart.

### Questions for Ankur

None for M5.

## M6 — conversations and summarization

- **Commits:** `175b75c` `feat(m6): conversation endpoints and Haiku summary past 20 messages` through `98b1299` `test(m6): conversation CRUD, summary billing, and eval case 16`.

- **Behavior:** `GET /conversations` (20 per page, newest first, cursor, excludes deleted), `GET /conversations/{id}/messages` (text, charts, tool trace, pending card; raw tool blocks are not returned), `PATCH` title 1–80 → 204, `DELETE` soft delete → 204. Another user's id is 404 `CONVERSATION_NOT_FOUND`.
- **Summary:** more than 20 non-ledger messages → Haiku 4.5 summarizes everything older than the last 20 into `conversations.summary` (300 words). The summary is the first context message. Cost is a `system` row with `summaryCost` and counts toward caps. Model id is the Haiku id.
- **Charts:** tool rows now persist the full tool result. History reload strips `chart` again before the model sees it.
- **Tests:** `lists newest first, pages at 20, and hides another user`, `returns messages with chart and tool trace, and 404s another user`, `renames and soft-deletes, and 404s another user`, `summarizes messages older than the last 20 and bills Haiku`. Eval case 16 passes on the mock (16/16, two runs).
- **Migrations:** none. Summary columns already exist on `conversations`.
- **serverless:** function `conversations` on the four routes above, same Clerk authorizer, timeout 30. No new SSM or env. No new dependency.

### Flagged for Ankur

- Pending-card text on `GET .../messages` is rebuilt from the action type and symbol (`Add AAPL to your watchlist?`). The original stream summary is not stored.
- Confirm outcome rows (`role = system`) are omitted from the messages list. The model still receives them through history.
- Eval case 16 on the mock checks `chart.params.symbol = AAPL`. Tool arguments are not on the stream. The Haiku path is the loop test, not the mock.

### Questions for Ankur

None for M6.

## M7 — knowledge base and hybrid transaction search

- **Commits:** `e5b37cc` through `dfc4af6` (`fix(m7): keep db-ci-setup CommonJS`). `scripts/package.json` made `db-ci-setup.js` an ES module; the ingest scripts are `.mts` instead.

- **Migration `005_pgvector_search.sql`:** `vector` extension, `kb_documents`, `kb_chunks` (1,024 dims), `bank_transactions.description_tsv` plus a trigger, `description_embedding`. CI Postgres image is now `pgvector/pgvector:pg16` because `postgres:16` does not ship the extension.
- **Corpus:** eight drafts in `kb/` (TFSA, RRSP, FHSA, NRE/NRO, net worth, profit and loss, day change, FX). Each file says draft — Ankur to approve. No tax advice and no contribution-limit numbers.
- **Tools:** `search_knowledge` (cosine, top 5, titles) and `search_transactions` (tsvector + pgvector, reciprocal rank fusion, top 20, user-scoped).
- **Scripts:** `yarn kb:ingest` and `yarn kb:backfill-transactions` (`scripts/*.mts` so they stay ESM). Both call Titan Text Embeddings v2 unless `EMBED_FAKE=1`. Tests stub the embedder and never call Bedrock. A `scripts/package.json` with `"type": "module"` was removed: it made `scripts/db-ci-setup.js` an ES module and CI could not apply migrations.
- **Evals:** cases 17–20 are on the mock. The coffee case's SQL proof is `coffee search finds the merchant rows that do not say coffee` once pgvector is present.
- **No new npm dependency.** New model id `amazon.titan-embed-text-v2:0` (InvokeModel, already on the role).

### Flagged for Ankur

- The throwaway Postgres on this machine is 14 and has no pgvector. `test/agent/search.test.ts` fails there until that server can `CREATE EXTENSION vector`. CI applies migration 005 on the pgvector image.
- Homebrew's pgvector formula builds against PostgreSQL 18, not this 14 cluster, so it was not installed.

### Questions for Ankur

None for M7.

## M8 — long-term memory

- **Commits:** `ab5dd43` `feat(m8): confirmable memories and GET/DELETE /memories` through `f0cdad3` `test(m8): memory caps, refusals, and eval cases 21-22`.
- **Migration `006_user_memories.sql`:** `user_memories(id, user_id, text varchar(200), created_at)`. Re-ran cleanly on the throwaway database.
- **Writes:** `propose_save_memory` / `propose_forget_memory` insert `pending_actions` only. `POST /chat/confirm` inserts or deletes. Newest 30 texts are prepended to the system prompt. No user id in that prompt.
- **HTTP:** `GET /memories` → `{ items: [{ id, text, createdAt }] }`. `DELETE /memories/{id}` → 204. Missing or another user's id → 404 `MEMORY_NOT_FOUND`.
- **Evals:** cases 21–22. Mock run 22/22 twice (`evals/results/2026-10-20.md`).
- **Tests:** `propose_save_memory does not write until confirm`, `refuses health, account numbers, and other people with no pending row`, `enforces the 30-memory cap`, `forget removes one memory and another user gets 404`, `puts saved memories in the system prompt and not the user id`. The parallel-tool test now checks that the two handlers start within 50 ms. The old whole-turn budget of 160 ms included database time and failed on CI while the tools still overlapped.
- **No new npm dependency, SSM parameter, or env var.** New Lambda `memories` in `serverless.yml` (GET `/memories`, DELETE `/memories/{id}`), same authorizer, timeout 30. No IAM change.

### Flagged for Ankur

- Page 3 names the 204 and the list shape, not the 404 code. Missing and other-user deletes both return `MEMORY_NOT_FOUND`.
- The refusal filter is a denylist: six or more digits, a fixed health-word list, and kinship words. It is not a classifier. A confirm payload that fails the denylist is marked executed with outcome `refused` and is not inserted. A confirm that would pass 30 rows (the propose path already refuses) is executed with outcome `limit_reached`, serialized with `pg_advisory_xact_lock`.
- `propose_forget_memory` matches the exact text and deletes the newest row. The memory id is stored on the pending payload, not in the card summary.

### Questions for Ankur

None for M8.

## M9 — model router and prompt caching

- **Commits:** `ab248d6` `feat(m9): Haiku/Sonnet router behind ROUTER_ENABLED` through `127ba94` `test(m9): router rules and mock comparison table`.
- **Router:** off unless `ROUTER_ENABLED` is `true` or `1` (serverless default `false`). When on, Haiku answers plain questions. Sonnet is used when the message has why/compare/explain/impact/trend, two ticker-like symbols, or a date range plus USD/CAD/INR, or the previous assistant turn used Sonnet. The third model call in a turn, a tool error, and a Haiku `max_tokens` stop each switch the rest of that turn to Sonnet.
- **Tests:** `model router` in `test/agent/router.test.ts`. Loop: `routes a plain question to Haiku and escalates on the third round`, `escalates to Sonnet after a tool error when the router is on`, `retries max_tokens on Sonnet once when the router is on`.
- **Comparison:** `evals/results/router-comparison.md`. Mock run 2 is 22/22 for every mode, p50 0 ms, p95 1 ms, cost 0.021 USD. The mock does not call Bedrock, so the three modes match. Router stays off.
- **Prompt caching:** skipped. `@aws-sdk/client-bedrock-runtime` 3.478.0 has no `cachePoint` field. No new dependency.
- **Env:** `ROUTER_ENABLED` on the chat Lambda, default `false`. No new SSM parameter. No IAM change. No migration.

### Flagged for Ankur

- A Haiku `max_tokens` stop is not shown to the client as the cut-short note when the router retries on Sonnet. Text already streamed from Haiku stays in the NDJSON; the saved assistant message is Sonnet's reply.
- The symbol detector is uppercase tokens of 2–5 letters. It will treat `USD` as a symbol. A date range is `1W`/`1M`/`3M`/`6M`/`1Y`, "last/this week|month|year", or an ISO date.
- Live Haiku vs Sonnet vs router numbers are not in the table. Run `yarn eval` against dev three times before setting `ROUTER_ENABLED=true`.

### Questions for Ankur

None for M9.

## M10 — benchmarks and /analyze removal

- **Commits:** `d590d97` `feat(m10): benchmark chart and drop the /analyze route` through `07aca73` `test(m10): benchmark footnote, price universe, and eval case 23`.
- **Prices:** each market-data sync upserts SPY (US), XIU (CA, Yahoo `XIU.TO`), and NIFTYBEES (IN, Yahoo `NIFTYBEES.NS`) and includes them in the price universe even when nobody holds them.
- **Chart:** `net_worth_vs_benchmark` is a percent line. `y` is net-worth change from the first common date. `b` is the matching benchmark (USD→SPY, CAD→XIU, INR→NIFTYBEES). Footnotes: deposits/withdrawals note; `FOOTNOTE_BENCHMARK_INDEX`; `FOOTNOTE_FX_UNAVAILABLE` when FX-missing dates are dropped; `FOOTNOTE_NET_WORTH_SHARE_COUNTS` when the range includes pre-2026-10-17; `Benchmark history starts <date>` when portfolio and benchmark starts differ.
- **Model result:** `render_chart` includes `benchmark: { USD: { symbol, name }, CAD, INR }` for `net_worth_vs_benchmark` (stripped chart payload still omits series).
- **Tests:** unconditional `b` asserts; B1a–B1d cases in `render_chart.test.ts`. Market-data sync inserts at least the three benchmark rows.
- **Eval case 23** passes on the mock (23/23). "This year" is checked as range `1Y`.
- **Route:** `portfolioAnalyzer` / `POST /analyze` is gone from `serverless.yml`. The handler file is still on disk.
- **No new migration, dependency, SSM parameter, or IAM change.**

### Dev deploy — benchmark price backfill (Ankur)

After the usual M10 deploy (`yarn build && serverless deploy --stage dev`), backfill 365 days of benchmark closes so 1Y charts have history. From `jobs/market-data` after `npm run build`:

```bash
node dist/index.js backfill --days 365 --symbols SPY,XIU,NIFTYBEES
```

(Equivalent review shorthand: `jobs/market-data backfill --days 365 --symbols SPY,XIU,NIFTYBEES`. Per-market overrides also work: `--market US --symbols SPY`, `--market CA --symbols XIU`, `--market IN --symbols NIFTYBEES`. On ECS use the sync task definition with `command: ["backfill","--days","365","--symbols","SPY,XIU,NIFTYBEES"]`.)

### Flagged for Ankur

- Follow-up chips are not a page-3 stream event. They stay a frontend concern.
- `src/functions/portfolio-analyzer/index.js` is still the `package.json` `main`. Docs and the frontend `API_CONFIG.ENDPOINTS.ANALYZE` still name `/analyze`. Nothing in backend request code calls it.
- "This year" is the `1Y` range, not calendar year-to-date.
- B2 (`refused` / `limit_reached` confirm outcomes) is on hold pending Ankur's contract decision — not changed here.

### Questions for Ankur

None for M10 B1. B2 still needs the contract-change decision.







