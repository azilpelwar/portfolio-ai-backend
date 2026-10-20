#!/usr/bin/env node
/**
 * Disposable-Postgres only: apply base schema.sql, then migrations in the
 * order listed in src/database/migrations/README.md (never filename sort).
 *
 * Never point this at a real/dev/prod database. GitHub Actions service
 * container (and local throwaway Postgres bound to loopback) only.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const ROOT = path.resolve(__dirname, '..');
const SCHEMA_PATH = path.join(ROOT, 'src/database/schema.sql');
const MIGRATIONS_DIR = path.join(ROOT, 'src/database/migrations');
const README_PATH = path.join(MIGRATIONS_DIR, 'README.md');

const MARKER_START = '<!-- migration-apply-order:start -->';
const MARKER_END = '<!-- migration-apply-order:end -->';

/**
 * Explicit allowlist for DB_HOST. The CI workflow maps the Postgres service
 * to localhost via ports; we do not use a Docker-network service hostname.
 */
const ALLOWED_DB_HOSTS = Object.freeze(['localhost', '127.0.0.1', '::1']);

function dbConfigFromEnv(env = process.env) {
  return {
    host: env.DB_HOST || 'localhost',
    port: parseInt(env.DB_PORT || '5432', 10),
    database: env.DB_NAME || 'portfolio_ai',
    user: env.DB_USER || 'postgres',
    password: env.DB_PASSWORD || 'postgres',
    ssl: env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
}

/**
 * Refuse anything that is not clearly a disposable local/CI Postgres.
 * Requires ALL of: CI=true, loopback host allowlist, DB_SSL !== 'true'.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ ok: true } | { ok: false, message: string }}
 */
function assertSafeCiDbTarget(env = process.env) {
  const problems = [];

  if (env.CI !== 'true') {
    problems.push('CI must be exactly "true" (GitHub Actions disposable runner)');
  }

  const hostRaw = env.DB_HOST || 'localhost';
  const host = hostRaw.trim().toLowerCase();
  if (!ALLOWED_DB_HOSTS.includes(host)) {
    problems.push(
      `DB_HOST must be one of [${ALLOWED_DB_HOSTS.join(', ')}] (got ${JSON.stringify(hostRaw)})`,
    );
  }

  if (env.DB_SSL === 'true') {
    problems.push(
      'DB_SSL must not be "true" (refusing SSL targets that look like real databases)',
    );
  }

  if (problems.length > 0) {
    return {
      ok: false,
      message:
        'Refusing to run db:ci-setup — schema.sql starts with DROP TABLE … CASCADE and must never hit a real DB:\n' +
        problems.map((p) => `- ${p}`).join('\n'),
    };
  }

  return { ok: true };
}

/**
 * Parse migration filenames from the README apply-order table.
 * @param {string} readme
 * @returns {string[]}
 */
function parseMigrationOrder(readme) {
  const start = readme.indexOf(MARKER_START);
  const end = readme.indexOf(MARKER_END);
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(
      `migrations README missing ${MARKER_START} / ${MARKER_END} markers`,
    );
  }

  const section = readme.slice(start + MARKER_START.length, end);
  const files = [];
  for (const line of section.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    // Match: | 1 | `market_data_migration.sql` | 001 | |
    const match = trimmed.match(
      /^\|\s*\d+\s*\|\s*`?([A-Za-z0-9_./-]+\.sql)`?\s*\|/,
    );
    if (!match) continue;
    files.push(match[1]);
  }

  if (files.length === 0) {
    throw new Error('No migration files found in README apply-order table');
  }

  return files;
}

async function runSqlFile(client, filePath, label) {
  const sql = fs.readFileSync(filePath, 'utf8');
  process.stdout.write(`Applying ${label}...\n`);
  await client.query(sql);
  process.stdout.write(`OK ${label}\n`);
}

async function main() {
  const safety = assertSafeCiDbTarget(process.env);
  if (!safety.ok) {
    console.error(safety.message);
    process.exit(1);
  }

  const readme = fs.readFileSync(README_PATH, 'utf8');
  const migrationFiles = parseMigrationOrder(readme);

  for (const file of migrationFiles) {
    const full = path.join(MIGRATIONS_DIR, file);
    if (!fs.existsSync(full)) {
      throw new Error(`Migration listed in README but missing on disk: ${file}`);
    }
  }

  if (!fs.existsSync(SCHEMA_PATH)) {
    throw new Error(`Base schema not found: ${SCHEMA_PATH}`);
  }

  const config = dbConfigFromEnv();
  const client = new Client(config);

  process.stdout.write(
    `Connecting to ${config.user}@${config.host}:${config.port}/${config.database}\n`,
  );
  await client.connect();

  try {
    await runSqlFile(client, SCHEMA_PATH, 'src/database/schema.sql (base)');

    // Pass 1: every file in apply order (including 001 / market_data_migration.sql).
    process.stdout.write(
      `Migration pass 1/2 — all ${migrationFiles.length} file(s)...\n`,
    );
    for (const file of migrationFiles) {
      await runSqlFile(
        client,
        path.join(MIGRATIONS_DIR, file),
        `migrations/${file} (pass 1)`,
      );
    }

    // Pass 2: re-run only migrations after 001. market_data_migration.sql is
    // already applied on the live DB and is intentionally not edited to become
    // idempotent; CI proves 002+ re-run cleanly.
    const rerunnable = migrationFiles.slice(1);
    process.stdout.write(
      `Migration pass 2/2 — re-run ${rerunnable.length} file(s) after 001...\n`,
    );
    for (const file of rerunnable) {
      await runSqlFile(
        client,
        path.join(MIGRATIONS_DIR, file),
        `migrations/${file} (pass 2)`,
      );
    }

    process.stdout.write(
      `Done. Applied base schema + ${migrationFiles.length} migration(s); re-ran ${rerunnable.length} after 001.\n`,
    );
  } finally {
    await client.end();
  }
}

module.exports = {
  ALLOWED_DB_HOSTS,
  assertSafeCiDbTarget,
  parseMigrationOrder,
  dbConfigFromEnv,
};

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
