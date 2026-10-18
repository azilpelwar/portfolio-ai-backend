#!/usr/bin/env bash
# Build jobs/market-data for linux/arm64 and push :<git short sha> and :latest.
# The ECR repository must already exist (infrastructure/deploy-market-data-jobs.sh).
set -euo pipefail

AWS_REGION="${1:-${AWS_REGION:-us-east-1}}"
AWS_ACCOUNT_ID="${2:-${AWS_ACCOUNT_ID:-}}"

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "${SCRIPT_DIR}/../../.." && pwd)
cd "$ROOT"

if [[ ! -f jobs/market-data/Dockerfile ]]; then
  echo "error: ${ROOT}/jobs/market-data/Dockerfile not found" >&2
  exit 1
fi

dirty=$(git status --porcelain jobs/market-data)
if [[ -n "$dirty" ]]; then
  echo "error: refusing to push; jobs/market-data has uncommitted changes, so the image tag would not match a commit:" >&2
  echo "$dirty" >&2
  exit 1
fi

if [[ -z "$AWS_ACCOUNT_ID" ]]; then
  AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
fi

sha=$(git rev-parse --short HEAD)
registry="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
repo="${registry}/capitalpulse-market-data"

aws ecr get-login-password --region "$AWS_REGION" \
  | docker login --username AWS --password-stdin "$registry"

docker buildx build \
  --platform linux/arm64 \
  -t "${repo}:${sha}" \
  -t "${repo}:latest" \
  --push \
  jobs/market-data

echo "pushed ${repo}:${sha}"
echo "pushed ${repo}:latest"
