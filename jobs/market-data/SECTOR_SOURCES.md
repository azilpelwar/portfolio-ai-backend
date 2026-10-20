# Sector sources

Snapshots land in S3 as:

```text
s3://$SECTOR_SNAPSHOT_BUCKET/sector-sources/<source>/<YYYY-MM>.<ext>
```

`SECTOR_SNAPSHOT_BUCKET` is the CloudFormation bucket
`capitalpulse-market-data-${AWS::AccountId}` (see `infrastructure/market-data-jobs.yml`).
Classification (`--classify`) **always** reads the latest snapshot per source; it never hits live URLs.

## Sources

| Source id | Kind | URL / notes | Laptop fetch? |
|-----------|------|-------------|----------------|
| `nse` | Stock list (NSE Nifty Total Market CSV) | `https://www.niftyindices.com/IndexConstituent/ind_niftytotalmarket_list.csv` | No (try from AWS first; mark laptop if checkpoint 1b fails) |
| `tmx` | Stock list (TMX listed-company directory) | No stable public machine URL in-repo. Set `SECTOR_SOURCE_TMX_URL` to a CSV export, or upload `sector-sources/tmx/<YYYY-MM>.csv` by hand. Columns: `Company Name,Symbol,Exchange,Sector`. | **Yes** — laptop fetch until a reachable URL is confirmed |
| `tmx_etp` | ETF list (TMX listed-ETP) | Same as TMX: set `SECTOR_SOURCE_TMX_ETP_URL` or upload manually. Feeds asset-type rule 5. | **Yes** |
| `nasdaq` | Stock list (Nasdaq stock screener) | `https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true` (JSON normalized to CSV on fetch) | No |
| `nasdaq_etf` | ETF list (Nasdaq ETF screener) | `https://api.nasdaq.com/api/screener/etf?tableonly=true&limit=25&offset=0&download=true` (JSON normalized to CSV). Feeds asset-type rule 5. | No |

If an ETF list (`tmx_etp` / `nasdaq_etf`) is missing, **rule 5 is skipped** for that provider (documented in the classify PR).

Alpha Vantage and Yahoo are **not** used for sectors.

## Commands

From repo root (laptop fallback uses the local AWS profile):

```bash
yarn classify:fetch -- --dry-run
yarn classify:fetch
```

From `jobs/market-data` after `npm run build`:

```bash
node dist/index.js fetch-sources --dry-run
node dist/index.js fetch-sources
node dist/index.js classify --dry-run --mode all
node dist/index.js classify --mode unclassified
```

Required env: `SECTOR_SNAPSHOT_BUCKET`, plus the usual `DB_*` vars (see `README.md`).
