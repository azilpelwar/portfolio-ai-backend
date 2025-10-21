# Scripts Directory

Utility scripts for development, deployment, and operations.

## 🔧 Available Scripts

### `view-logs.sh`

View all Lambda function logs together in one unified stream.

**Usage:**
```bash
# View logs from the last hour (dev stage)
./scripts/view-logs.sh

# View logs from a specific stage
./scripts/view-logs.sh prod

# Tail logs in real-time
./scripts/view-logs.sh dev --follow

# View logs from the last 30 minutes
./scripts/view-logs.sh dev --since 30m

# View logs from the last 2 hours
./scripts/view-logs.sh dev --since 2h
```

**Examples:**
```bash
# Debug production issues
./scripts/view-logs.sh prod --since 4h

# Monitor staging deployment
./scripts/view-logs.sh staging --follow

# Quick check of recent dev activity
./scripts/view-logs.sh dev --since 15m
```

---

### `deploy.sh`

Deploy the backend to AWS.

**Usage:**
```bash
# Deploy to dev (default)
./scripts/deploy.sh

# Deploy to specific stage
./scripts/deploy.sh staging
./scripts/deploy.sh prod
```

---

### `test-local.sh`

Test Lambda functions locally before deployment.

**Usage:**
```bash
# Run local tests
./scripts/test-local.sh
```

---

### `cleanup.sh`

Clean up temporary files, logs, and build artifacts.

**Usage:**
```bash
./scripts/cleanup.sh
```

---

## 📋 CloudWatch Queries Reference

See `cloudwatch-insights-queries.md` for ready-to-use CloudWatch Logs Insights queries:

1. **All Logs** - General debugging
2. **Errors Only** - Quick error identification
3. **Specific Function** - Focus on one Lambda
4. **API Requests** - Track all HTTP requests
5. **Slow Requests** - Performance monitoring
6. **User Activity** - Track user-specific actions
7. **Database Queries** - Monitor DB operations
8. **Cold Starts** - Analyze initialization times
9. **Request Counts** - See function usage stats
10. **Custom Filtering** - Filter by log level

---

## 💡 Tips

### Log Viewing Best Practices

1. **Start broad, then narrow down**
   ```bash
   # First, see all recent activity
   ./scripts/view-logs.sh dev --since 1h
   
   # Then use CloudWatch Insights for specific queries
   # (errors, specific users, slow requests, etc.)
   ```

2. **Use real-time tailing during development**
   ```bash
   # In one terminal: tail logs
   ./scripts/view-logs.sh dev --follow
   
   # In another terminal: test your API
   curl -X POST https://your-api.com/analyze
   ```

3. **Set up CloudWatch alarms** for production
   - Error rate > threshold
   - P99 latency > threshold
   - 5xx responses > threshold

### Debugging Workflow

1. **Check recent logs**
   ```bash
   ./scripts/view-logs.sh prod --since 1h
   ```

2. **Look for errors**
   Use CloudWatch Insights Query #2 (Errors Only)

3. **Track specific request**
   Use CloudWatch Insights Query #6 (User Activity)
   - Filter by request ID or user ID

4. **Check performance**
   Use CloudWatch Insights Query #5 (Slow Requests)

---

## 🔗 Related Documentation

- [Main README](../README.md) - Full project documentation
- [Deployment Guide](../docs/DEPLOYMENT_STEPS.md) - Deployment instructions
- [Environment Variables](../docs/ENVIRONMENT_VARIABLES.md) - Configuration reference

---

## 📞 Troubleshooting

### Script Permission Issues
```bash
chmod +x scripts/*.sh
```

### AWS CLI Not Found
```bash
# Install AWS CLI v2
# macOS
brew install awscli

# Linux
curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o "awscliv2.zip"
unzip awscliv2.zip
sudo ./aws/install
```

### No Logs Showing
- Verify you're using the correct stage name
- Check AWS credentials: `aws sts get-caller-identity`
- Ensure Lambda functions have been invoked recently
- Verify log retention hasn't expired (default: 14 days)

