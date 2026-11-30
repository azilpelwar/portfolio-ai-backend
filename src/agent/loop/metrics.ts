/**
 * CloudWatch metrics, namespace CapitalPulse/Chat (page 2).
 * Failures are swallowed so a metric outage cannot fail a chat turn.
 */
import {
  CloudWatchClient,
  PutMetricDataCommand,
} from '@aws-sdk/client-cloudwatch';
import type { MetricName, MetricsClient } from './types.js';

export const METRIC_NAMESPACE = 'CapitalPulse/Chat';

let override: MetricsClient | null = null;
let sdk: CloudWatchClient | null = null;

export function setMetricsClientForTests(client: MetricsClient | null): void {
  override = client;
}

function createRealClient(): MetricsClient {
  return {
    async put(name: MetricName, value: number): Promise<void> {
      try {
        if (!sdk) {
          sdk = new CloudWatchClient({
            region: process.env.REGION || process.env.AWS_REGION || 'us-east-1',
          });
        }
        await sdk.send(
          new PutMetricDataCommand({
            Namespace: METRIC_NAMESPACE,
            MetricData: [
              {
                MetricName: name,
                Value: value,
                Unit: name === 'ChatCostUSD' ? 'None' : 'Count',
              },
            ],
          }),
        );
      } catch {
        // Observability must not break the turn.
      }
    },
  };
}

export function getMetricsClient(): MetricsClient {
  if (override) return override;
  if (process.env.NODE_ENV === 'test') {
    return { async put() { /* tests that care inject a recorder */ } };
  }
  return createRealClient();
}
