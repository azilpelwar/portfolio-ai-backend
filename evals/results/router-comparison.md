# Router comparison (M9)

The mock eval does not call Bedrock. Haiku-only, Sonnet-only, and the router therefore return the same scripted answers. Numbers below are run 2 of `evals/results/2026-10-20.md` (22/22). They are not a live model comparison.

| Mode | Pass | p50 latency ms | p95 latency ms | Cost USD |
| --- | --- | ---: | ---: | ---: |
| Haiku only | 22/22 | 0 | 1 | 0.021000 |
| Sonnet only | 22/22 | 0 | 1 | 0.021000 |
| Router | 22/22 | 0 | 1 | 0.021000 |

`ROUTER_ENABLED` stays `false`. The router pass rate is not below Sonnet on this mock, and it is not above it either. Turn it on only after a live `yarn eval` with `ROUTER_ENABLED=true` is not worse than Sonnet-only.

Prompt caching is not wired. `@aws-sdk/client-bedrock-runtime` 3.478.0 has no `cachePoint` on Converse system or tool blocks, so a cache checkpoint cannot be sent without a client upgrade. Skipped.
