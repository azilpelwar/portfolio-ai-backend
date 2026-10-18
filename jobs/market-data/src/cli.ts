import type { SnapshotOptions } from './snapshot/run.js';
import type { Market, RunOptions } from './types.js';

const USAGE =
  'usage: sync | backfill --days N [--market IN|US|CA] [--symbols A,B] [--fx-only] [--prices-only] [--dry-run] | portfolio-snapshot [--force] [--dry-run]';

export type ParsedArgs =
  | { ok: true; command: 'sync' | 'backfill'; options: RunOptions }
  | { ok: true; command: 'portfolio-snapshot'; options: SnapshotOptions }
  | { ok: false; message: string };

function isMarket(value: string): value is Market {
  return value === 'IN' || value === 'US' || value === 'CA';
}

export function parseArgs(argv: string[]): ParsedArgs {
  const [command, ...rest] = argv;
  if (command === 'portfolio-snapshot') {
    return parseSnapshot(rest);
  }
  if (command !== 'sync' && command !== 'backfill') {
    return { ok: false, message: USAGE };
  }

  const options: RunOptions = { fxOnly: false, pricesOnly: false, dryRun: false };
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    switch (flag) {
      case '--days': {
        const raw = rest[i + 1];
        i += 1;
        const days = Number(raw);
        if (!raw || !Number.isInteger(days) || days <= 0) {
          return { ok: false, message: '--days requires a positive integer' };
        }
        options.days = days;
        break;
      }
      case '--market': {
        const raw = rest[i + 1];
        i += 1;
        if (!raw || !isMarket(raw)) {
          return { ok: false, message: '--market must be IN, US, or CA' };
        }
        options.market = raw;
        break;
      }
      case '--symbols': {
        const raw = rest[i + 1];
        i += 1;
        if (!raw) {
          return { ok: false, message: '--symbols requires a comma-separated list' };
        }
        options.symbols = raw.split(',').map((symbol) => symbol.trim().toUpperCase()).filter(Boolean);
        break;
      }
      case '--fx-only':
        options.fxOnly = true;
        break;
      case '--prices-only':
        options.pricesOnly = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      default:
        return { ok: false, message: `unknown argument ${flag ?? ''}` };
    }
  }

  if (command === 'backfill' && options.days == null) {
    return { ok: false, message: 'backfill requires --days' };
  }
  if (options.fxOnly && options.pricesOnly) {
    return { ok: false, message: '--fx-only and --prices-only cannot be combined' };
  }
  return { ok: true, command, options };
}

function parseSnapshot(rest: string[]): ParsedArgs {
  const options: SnapshotOptions = { force: false, dryRun: false };
  for (const flag of rest) {
    switch (flag) {
      case '--force':
        options.force = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      default:
        return { ok: false, message: `unknown argument ${flag}` };
    }
  }
  return { ok: true, command: 'portfolio-snapshot', options };
}
