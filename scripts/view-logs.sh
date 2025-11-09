#!/bin/bash

# Script to view all Lambda function logs together
# Usage: ./scripts/view-logs.sh [stage] [options]
#   stage: dev, staging, prod (default: dev)
#   options: --follow (tail logs), --since <time> (e.g., 1h, 30m, 5m)

STAGE=${1:-dev}
SERVICE_NAME="portfolio-ai-backend"

# Color codes for better readability
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

echo -e "${GREEN}=== Portfolio AI Backend - Unified Logs Viewer ===${NC}"
echo -e "${BLUE}Stage: ${STAGE}${NC}"
echo ""

# All Lambda function names
FUNCTIONS=(
  "clerkAuthorizer"
  "portfolioAnalyzer"
  "dataFetcher"
  "currencyConverter"
  "portfolioApi"
  "brokerIntegration"
  "plaidIntegration"
  "userSync"
)

echo -e "${YELLOW}Viewing logs from functions:${NC}"
for func in "${FUNCTIONS[@]}"; do
  echo "  - ${func}"
done
echo ""

# Build array of log group names
LOG_GROUPS=()
for func in "${FUNCTIONS[@]}"; do
  LOG_GROUPS+=("/aws/lambda/${SERVICE_NAME}-${STAGE}-${func}")
done

# Extract --since value if present (default 1h)
SINCE_VALUE="1h"
if [[ "$*" =~ --since[[:space:]]+([^[:space:]]+) ]]; then
  SINCE_VALUE="${BASH_REMATCH[1]}"
fi

# Convert time to milliseconds for AWS API
convert_to_ms() {
  local time_str=$1
  local value=${time_str%[a-z]*}
  local unit=${time_str##*[0-9]}
  
  case $unit in
    m) echo $((value * 60 * 1000)) ;;
    h) echo $((value * 60 * 60 * 1000)) ;;
    d) echo $((value * 24 * 60 * 60 * 1000)) ;;
    *) echo $((60 * 60 * 1000)) ;; # default 1h
  esac
}

START_TIME=$(($(date +%s) * 1000 - $(convert_to_ms "$SINCE_VALUE")))

# Check if --follow flag is present
if [[ "$*" == *"--follow"* ]]; then
  echo -e "${GREEN}Tailing logs in real-time (Ctrl+C to stop)...${NC}"
  echo -e "${CYAN}Fetching new logs every 3 seconds${NC}"
  echo ""
  
  # Continuous loop for following logs
  LAST_TIMESTAMP=$START_TIME
  while true; do
    for log_group in "${LOG_GROUPS[@]}"; do
      # Check if log group exists first
      if aws logs describe-log-groups --log-group-name-prefix "$log_group" --query 'logGroups[0]' --output text &> /dev/null; then
        EVENTS=$(aws logs filter-log-events \
          --log-group-name "$log_group" \
          --start-time "$LAST_TIMESTAMP" \
          --query 'events[].[timestamp,logStreamName,message]' \
          --output text 2>/dev/null)
        
        if [ -n "$EVENTS" ]; then
          echo "$EVENTS" | while IFS=$'\t' read -r timestamp stream message; do
            # Skip empty messages or lines without content
            if [ -z "$message" ] || [ -z "$timestamp" ]; then
              continue
            fi
            
            func_name=$(echo "$log_group" | awk -F'-' '{print $NF}')
            
            # Skip if timestamp is not numeric
            if ! [[ "$timestamp" =~ ^[0-9]+$ ]]; then
              continue
            fi
            
            dt=$(date -r $((timestamp / 1000)) '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "")
            
            # Only output if we have a valid message
            if [ -n "$message" ]; then
              echo -e "${CYAN}[$dt]${NC} ${YELLOW}[$func_name]${NC} $message"
            fi
          done
        fi
      fi
    done
    
    # Update timestamp for next iteration
    LAST_TIMESTAMP=$(date +%s)000
    sleep 3
  done
else
  echo -e "${GREEN}Fetching logs from the last ${SINCE_VALUE}...${NC}"
  echo ""
  
  # Fetch logs from all groups and merge by timestamp
  TEMP_FILE=$(mktemp)
  
  for log_group in "${LOG_GROUPS[@]}"; do
    # Check if log group exists first
    if aws logs describe-log-groups --log-group-name-prefix "$log_group" --query 'logGroups[0]' --output text &> /dev/null; then
      func_name=$(echo "$log_group" | awk -F'-' '{print $NF}')
      
      aws logs filter-log-events \
        --log-group-name "$log_group" \
        --start-time "$START_TIME" \
        --query 'events[].[timestamp,message]' \
        --output text 2>/dev/null | \
        while IFS=$'\t' read -r timestamp message; do
          # Skip empty messages or invalid timestamps
          if [ -n "$timestamp" ] && [ -n "$message" ] && [[ "$timestamp" =~ ^[0-9]+$ ]]; then
            echo -e "$timestamp\t$func_name\t$message"
          fi
        done >> "$TEMP_FILE"
    fi
  done
  
  # Sort by timestamp and display
  if [ -s "$TEMP_FILE" ]; then
    sort -n "$TEMP_FILE" | while IFS=$'\t' read -r timestamp func_name message; do
      # Skip empty lines
      if [ -z "$timestamp" ] || [ -z "$message" ]; then
        continue
      fi
      
      # Check if timestamp is numeric
      if [[ "$timestamp" =~ ^[0-9]+$ ]]; then
        dt=$(date -r $((timestamp / 1000)) '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "")
        # Only output if message is not empty
        if [ -n "$message" ]; then
          echo -e "${CYAN}[$dt]${NC} ${YELLOW}[$func_name]${NC} $message"
        fi
      fi
    done
  else
    echo -e "${YELLOW}No logs found in the specified time range.${NC}"
    echo -e "${YELLOW}Tip: Try a longer time range with --since 2h or --since 1d${NC}"
  fi
  
  rm -f "$TEMP_FILE"
fi

