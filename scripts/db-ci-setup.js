#!/usr/bin/env node
/**
 * Disposable-Postgres only: apply base schema.sql, then migrations in the
 * order listed in src/database/migrations/README.md (never filename sort).
 *
 * Never point this at a real/dev/prod database. CI and local throwaway
 * containers only.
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

function dbConfigFromEnv() {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'portfolio_ai',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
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
  if (process.env.ALLOW_DB_CI_SETUP !== '1' && process.env.CI !== 'true') {
    console.error(
      'Refusing to run: set CI=true or ALLOW_DB_CI_SETUP=1 for a disposable Postgres only.',
    );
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
    for (const file of migrationFiles) {
      await runSqlFile(
        client,
        path.join(MIGRATIONS_DIR, file),
        `migrations/${file}`,
      );
    }
    process.stdout.write(
      `Done. Applied base schema + ${migrationFiles.length} migration(s).\n`,
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
