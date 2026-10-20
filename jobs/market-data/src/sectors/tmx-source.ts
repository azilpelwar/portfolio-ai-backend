/**
 * Limits for every sector-source HTTP download (NSE / TMX / Nasdaq).
 * Enforced in `http.ts` with AbortSignal + streamed byte counting (no full
 * buffer-then-check). Exceeding either fails that source cleanly and keeps
 * the previous S3 snapshot.
 *
 * - 60s: exchange CSVs/xlsx normally finish in a few seconds; long enough for
 *   slow AWS egress, short enough to fail before the 900s task timeout.
 * - 50 MiB: live TMX listed-issuers xlsx is ~0.5–1 MiB; Nasdaq screener JSON
 *   downloads are typically well under 10 MiB. 50 MiB leaves headroom without
 *   allowing multi-GB DoS into exceljs/csv-parse.
 */
export const DOWNLOAD_TIMEOUT_MS = 60_000;
export const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

/**
 * TMX listed-issuer workbook discovery.
 *
 * Equities and ETP rows share one spreadsheet (Sector === "ETP" marks ETPs).
 * There is no separate ETP download on the directory page, so this constant
 * has a single { directoryPageUrl, linkPattern } pair — not per-sheet entries.
 *
 * Verified 2026-10-20 against the live MIG page: the "TSX & TSXV Listed Companies"
 * link is permanently `/en/resource/571` and serves the current monthly xlsx
 * (Content-Disposition filename like
 * `tsx-and-amp-tsxv-listed-companies-YYYY-MM-DD-en.xlsx`).
 */
export const TMX_SOURCE = {
  directoryPageUrl: 'https://www.tsx.com/en/listings/current-market-statistics',
  /**
   * Matches the stable Listed Companies href on the MIG directory page.
   * Capture group 1 is the href (absolute `https://www.tsx.com/...` or root-relative).
   */
  linkPattern:
    /href=["']((?:https?:\/\/(?:www\.)?tsx\.com)?\/en\/resource\/571(?:\/[^"'#?\s]*)?)["']/i,
} as const;

/** Primary equities sheet name prefix (month/year suffix changes each release). */
export const TMX_SHEET_NAME_PATTERN = /^TSX Issuers /i;

/** Headers required on the equities sheet (after whitespace/newline normalization). */
export const TMX_REQUIRED_HEADERS = ['Exchange', 'Name', 'Root Ticker', 'Sector'] as const;

/** Minimum data rows (below header) before a snapshot may be written. */
export const TMX_MIN_DATA_ROWS = 1000;

export type TmxSnapshotOrigin = 'discovered' | 'manual';

/** S3 object metadata key recording how the snapshot was produced. */
export const TMX_ORIGIN_META_KEY = 'tmx-origin';

/** Manual `--file` TMX snapshots warn at 100 days; discovered TMX stays at 45. */
export const STALE_TMX_MANUAL_DAYS = 100;

export function staleThresholdDays(
  source: 'tmx' | 'tmx_etp' | string,
  origin: TmxSnapshotOrigin | undefined,
  defaultDays: number,
): number {
  if ((source === 'tmx' || source === 'tmx_etp') && origin === 'manual') {
    return STALE_TMX_MANUAL_DAYS;
  }
  return defaultDays;
}

export type TmxSourceConfig = {
  directoryPageUrl: string;
  linkPattern: RegExp;
};

/** Resolve a discovered href against the TMX directory page origin. */
export function resolveTmxHref(
  href: string,
  directoryPageUrl: string = TMX_SOURCE.directoryPageUrl,
): string {
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const base = new URL(directoryPageUrl);
  return new URL(trimmed, `${base.protocol}//${base.host}`).toString();
}

/**
 * Find the current spreadsheet URL in a directory-page HTML body.
 * Throws with a clear message when no link matches (caller must not write a snapshot).
 */
export function discoverTmxSpreadsheetUrl(
  html: string,
  config: TmxSourceConfig = TMX_SOURCE,
): string {
  const match = config.linkPattern.exec(html);
  const href = match?.[1];
  if (!href) {
    throw new Error(
      `tmx: no spreadsheet link matched ${String(config.linkPattern)} on ${config.directoryPageUrl}`,
    );
  }
  return resolveTmxHref(href, config.directoryPageUrl);
}
