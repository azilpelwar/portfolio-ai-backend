#!/usr/bin/env bash
# Deploy infrastructure/market-data-jobs.yml.
# Does not create the SSM parameters or push the image. See MARKET_DATA_JOBS_RUNBOOK.md.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
TEMPLATE="${SCRIPT_DIR}/market-data-jobs.yml"
STACK_NAME=capitalpulse-market-data-jobs
AWS_REGION="${AWS_REGION:-us-east-1}"

if [[ -z "${IMAGE_TAG:-}" ]]; then
  IMAGE_TAG=latest
fi
if [[ -z "${SCHEDULE_STATE:-}" ]]; then
  SCHEDULE_STATE=DISABLED
fi

missing=()
for name in VPC_ID SUBNET_IDS DB_HOST POSTGRES_SG_ID ALERT_EMAIL; do
  if [[ -z "${!name:-}" ]]; then
    missing+=("$name")
  fi
done
if ((${#missing[@]} > 0)); then
  echo "error: missing required environment: ${missing[*]}" >&2
  echo "required: VPC_ID, SUBNET_IDS (comma-separated, at least two), DB_HOST, POSTGRES_SG_ID, ALERT_EMAIL" >&2
  echo "optional: IMAGE_TAG (default latest), SCHEDULE_STATE (default DISABLED), AWS_REGION (default us-east-1)" >&2
  exit 1
fi

case "$SCHEDULE_STATE" in
  ENABLED|DISABLED) ;;
  *)
    echo "error: SCHEDULE_STATE must be ENABLED or DISABLED (got ${SCHEDULE_STATE})" >&2
    exit 1
    ;;
esac

if [[ "$SUBNET_IDS" == *",,"* || "$SUBNET_IDS" == ,* || "$SUBNET_IDS" == *, ]]; then
  echo "error: SUBNET_IDS has an empty entry: ${SUBNET_IDS}" >&2
  exit 1
fi
subnet_count=$(awk -F',' '{print NF}' <<< "$SUBNET_IDS")
if ((subnet_count < 2)); then
  echo "error: SUBNET_IDS must list at least two subnet ids (got ${subnet_count})" >&2
  exit 1
fi

export VPC_ID SUBNET_IDS DB_HOST POSTGRES_SG_ID ALERT_EMAIL IMAGE_TAG SCHEDULE_STATE

params_file=$(mktemp)
trap 'rm -f "$params_file"' EXIT
python3 - "$params_file" <<'PY'
import json
import os
import sys

path = sys.argv[1]
keys = [
    ("VpcId", "VPC_ID"),
    ("SubnetIds", "SUBNET_IDS"),
    ("DbHost", "DB_HOST"),
    ("PostgresSecurityGroupId", "POSTGRES_SG_ID"),
    ("AlertEmail", "ALERT_EMAIL"),
    ("ImageTag", "IMAGE_TAG"),
    ("ScheduleState", "SCHEDULE_STATE"),
]
params = [
    {"ParameterKey": key, "ParameterValue": os.environ[env]}
    for key, env in keys
]
with open(path, "w", encoding="utf-8") as handle:
    json.dump(params, handle)
PY

aws cloudformation deploy \
  --region "$AWS_REGION" \
  --template-file "$TEMPLATE" \
  --stack-name "$STACK_NAME" \
  --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset \
  --parameter-overrides "file://${params_file}"
