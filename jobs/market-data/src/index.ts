import { parseArgs } from './cli.js';
import { log, safeError } from './logger.js';
import { run } from './run.js';
import { runPortfolioSnapshot } from './snapshot/run.js';

const parsed = parseArgs(process.argv.slice(2));
if (!parsed.ok) {
  log('error', { event: 'cli', message: parsed.message });
  process.exit(1);
}

const pending =
  parsed.command === 'portfolio-snapshot'
    ? runPortfolioSnapshot(parsed.options)
    : run(parsed.command, parsed.options);

pending
  .then((code) => {
    process.exit(code);
  })
  .catch((err: unknown) => {
    log('error', { event: 'uncaught', message: safeError(err) });
    process.exit(1);
  });
