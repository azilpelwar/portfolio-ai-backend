#!/usr/bin/env bash
# =============================================================================
# migrate-db.sh – Dump RDS PostgreSQL → restore to EC2 PostgreSQL
#
# Usage:
#   ./infrastructure/migrate-db.sh
#
# Reads credentials from .env (or exports them before running):
#   RDS  : DB_HOST  DB_NAME  DB_USER  DB_PASSWORD
#   EC2  : EC2_HOST EC2_DB_NAME EC2_DB_USER EC2_DB_PASSWORD
# =============================================================================
set -euo pipefail

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
info()    { echo "[INFO]  $*"; }
success() { echo "[OK]    $*"; }
die()     { echo "[ERROR] $*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# Load .env if present (project root, one level up from infrastructure/)
# ---------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/../.env"

if [[ -f "$ENV_FILE" ]]; then
  info "Loading credentials from $ENV_FILE"
  # Export only KEY=VALUE lines; skip comments and blanks
  set -o allexport
  # shellcheck disable=SC1090
  source <(grep -E '^[A-Z_]+=.+' "$ENV_FILE")
  set +o allexport
else
  info ".env not found – expecting variables already exported in environment."
fi

# ---------------------------------------------------------------------------
# Validate required variables
# ---------------------------------------------------------------------------
REQUIRED_VARS=(DB_HOST DB_NAME DB_USER DB_PASSWORD EC2_HOST EC2_DB_NAME EC2_DB_USER EC2_DB_PASSWORD)
MISSING=()
for VAR in "${REQUIRED_VARS[@]}"; do
  [[ -z "${!VAR:-}" ]] && MISSING+=("$VAR")
done
if [[ ${#MISSING[@]} -gt 0 ]]; then
  die "Missing required environment variables: ${MISSING[*]}"
fi

# ---------------------------------------------------------------------------
# Prepare backup directory
# ---------------------------------------------------------------------------
BACKUP_DIR="$SCRIPT_DIR/../backup"
mkdir -p "$BACKUP_DIR"

DUMP_FILE="$BACKUP_DIR/rds_backup_$(date +%Y%m%d_%H%M%S).dump"

# ---------------------------------------------------------------------------
# Step 1 – Dump from RDS (custom format)
# ---------------------------------------------------------------------------
echo
info "============================================================"
info "STEP 1: Dumping RDS database"
info "  Host     : $DB_HOST"
info "  Database : $DB_NAME"
info "  User     : $DB_USER"
info "  Dump file: $DUMP_FILE"
info "============================================================"

export PGPASSWORD="$DB_PASSWORD"

pg_dump \
  --host="$DB_HOST" \
  --username="$DB_USER" \
  --dbname="$DB_NAME" \
  --format=custom \
  --no-owner \
  --no-acl \
  --verbose \
  --file="$DUMP_FILE"

unset PGPASSWORD

DUMP_SIZE=$(du -sh "$DUMP_FILE" | cut -f1)
success "Dump complete – $DUMP_FILE ($DUMP_SIZE)"

# ---------------------------------------------------------------------------
# Step 2 – Restore to EC2
# ---------------------------------------------------------------------------
echo
info "============================================================"
info "STEP 2: Restoring to EC2 PostgreSQL"
info "  Host     : $EC2_HOST"
info "  Database : $EC2_DB_NAME"
info "  User     : $EC2_DB_USER"
info "============================================================"

export PGPASSWORD="$EC2_DB_PASSWORD"

# Drop all existing objects in the target database before restore so that
# re-running the script on a non-empty DB doesn't leave orphaned objects.
info "Cleaning target database before restore..."
psql \
  --host="$EC2_HOST" \
  --username="$EC2_DB_USER" \
  --dbname="$EC2_DB_NAME" \
  --command="DROP SCHEMA public CASCADE; CREATE SCHEMA public;" \
  --quiet

pg_restore \
  --host="$EC2_HOST" \
  --username="$EC2_DB_USER" \
  --dbname="$EC2_DB_NAME" \
  --no-owner \
  --no-acl \
  --verbose \
  "$DUMP_FILE"

success "Restore complete."

# ---------------------------------------------------------------------------
# Step 3 – Verification queries on EC2
# ---------------------------------------------------------------------------
echo
info "============================================================"
info "STEP 3: Verification – row counts on EC2"
info "============================================================"

VERIFY_SQL="
SELECT 'users'    AS table_name, COUNT(*) AS row_count FROM users
UNION ALL
SELECT 'holdings' AS table_name, COUNT(*) AS row_count FROM holdings
ORDER BY table_name;
"

psql \
  --host="$EC2_HOST" \
  --username="$EC2_DB_USER" \
  --dbname="$EC2_DB_NAME" \
  --command="$VERIFY_SQL" \
  --expanded

unset PGPASSWORD

echo
success "============================================================"
success "Migration finished successfully."
success "Dump saved at: $DUMP_FILE"
success "============================================================"
