const {
  alarmViolations,
  BAND_OPERATORS,
} = require('../../scripts/check-cloudwatch-alarms');

function alarm(properties) {
  return {
    Resources: {
      ChatBedrockInvocationsAlarm: {
        Type: 'AWS::CloudWatch::Alarm',
        Properties: properties,
      },
    },
  };
}

describe('alarmViolations', () => {
  const metricsInsights = {
    AlarmName: 'capitalpulse-chat-bedrock-invocations-dev',
    ComparisonOperator: 'GreaterThanThreshold',
    Threshold: 200,
    Metrics: [
      {
        Id: 'invocations',
        Expression: 'SELECT SUM(Invocations) FROM SCHEMA("AWS/Bedrock", ModelId)',
        Period: 3600,
        ReturnData: true,
      },
    ],
  };

  it('accepts a threshold alarm with a Metrics Insights SELECT', () => {
    expect(alarmViolations(alarm(metricsInsights))).toEqual([]);
  });

  it('rejects ThresholdMetricId unless the operator is an anomaly band', () => {
    expect(
      alarmViolations(
        alarm({
          ...metricsInsights,
          ThresholdMetricId: 'invocations',
        }),
      ).join('\n'),
    ).toMatch(/ThresholdMetricId/);

    expect(
      alarmViolations(
        alarm({
          ComparisonOperator: 'GreaterThanUpperThreshold',
          ThresholdMetricId: 'band',
          Metrics: [{ Id: 'band', Expression: 'ANOMALY_DETECTION_BAND(m1, 2)' }],
        }),
      ),
    ).toEqual([]);
    expect(BAND_OPERATORS.has('LessThanLowerThreshold')).toBe(true);
  });

  it('rejects a SEARCH() expression', () => {
    expect(
      alarmViolations(
        alarm({
          ComparisonOperator: 'GreaterThanThreshold',
          Metrics: [
            {
              Id: 'invocations',
              Expression:
                'SUM(SEARCH(\'{AWS/Bedrock,ModelId} MetricName="Invocations"\', \'Sum\', 3600))',
              ReturnData: true,
            },
          ],
        }),
      ).join('\n'),
    ).toMatch(/SEARCH\(/);
  });
});
