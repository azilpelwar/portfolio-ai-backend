#!/usr/bin/env node
/**
 * Fail if a packaged CloudFormation template has a CloudWatch alarm that
 * cannot deploy: ThresholdMetricId with a non-band operator, or an Expression
 * that uses SEARCH(). No AWS credentials. Run after `npx serverless package`.
 */
const fs = require('fs');
const path = require('path');

const BAND_OPERATORS = new Set([
  'GreaterThanUpperThreshold',
  'LessThanLowerOrGreaterThanUpperThreshold',
  'LessThanLowerThreshold',
]);

/**
 * @param {unknown} template
 * @returns {string[]}
 */
function alarmViolations(template) {
  const errors = [];
  if (!template || typeof template !== 'object') return errors;
  const resources = /** @type {{ Resources?: Record<string, unknown> }} */ (template)
    .Resources;
  if (!resources || typeof resources !== 'object') return errors;

  for (const [name, resource] of Object.entries(resources)) {
    if (!resource || typeof resource !== 'object') continue;
    const alarm = /** @type {{ Type?: string, Properties?: Record<string, unknown> }} */ (
      resource
    );
    if (alarm.Type !== 'AWS::CloudWatch::Alarm') continue;
    const props = alarm.Properties ?? {};
    const operator = props.ComparisonOperator;
    if (props.ThresholdMetricId != null && !BAND_OPERATORS.has(String(operator))) {
      errors.push(
        `${name}: ThresholdMetricId requires an anomaly-detection ComparisonOperator, got ${String(operator)}`,
      );
    }
    const metrics = Array.isArray(props.Metrics) ? props.Metrics : [];
    for (const metric of metrics) {
      if (!metric || typeof metric !== 'object') continue;
      const expression = /** @type {{ Expression?: unknown }} */ (metric).Expression;
      if (typeof expression === 'string' && expression.includes('SEARCH(')) {
        errors.push(`${name}: Expression contains SEARCH(`);
      }
    }
  }
  return errors;
}

function main() {
  const dir = path.join(__dirname, '..', '.serverless');
  if (!fs.existsSync(dir)) {
    console.error(
      'No .serverless directory. Run: npx serverless package --stage dev',
    );
    process.exit(1);
  }
  const files = fs
    .readdirSync(dir)
    .filter(
      (name) =>
        name.startsWith('cloudformation-template-') && name.endsWith('.json'),
    );
  if (files.length === 0) {
    console.error(
      'No packaged CloudFormation template. Run: npx serverless package --stage dev',
    );
    process.exit(1);
  }

  const errors = [];
  for (const file of files) {
    const template = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const violation of alarmViolations(template)) {
      errors.push(`${file}: ${violation}`);
    }
  }
  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  process.stdout.write(`CloudWatch alarms OK (${files.length} template(s))\n`);
}

if (require.main === module) {
  main();
}

module.exports = { alarmViolations, BAND_OPERATORS };
