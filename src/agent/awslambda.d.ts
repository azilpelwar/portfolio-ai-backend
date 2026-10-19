/**
 * Ambient types for the AWS Lambda Node.js response-streaming helpers.
 * Provided at runtime by the Lambda execution environment (nodejs22.x).
 */
import type { APIGatewayProxyEvent, Context } from 'aws-lambda';
import type { Writable } from 'node:stream';

export interface HttpResponseStreamMetadata {
  statusCode: number;
  headers?: Record<string, string>;
}

export interface AwsLambdaStreaming {
  streamifyResponse(
    handler: (
      event: APIGatewayProxyEvent,
      responseStream: Writable,
      context: Context,
    ) => Promise<void> | void,
  ): (event: APIGatewayProxyEvent, context: Context) => Promise<void>;
  HttpResponseStream: {
    from(
      responseStream: Writable,
      metadata: HttpResponseStreamMetadata,
    ): Writable;
  };
}

declare global {
  // eslint-disable-next-line no-var
  var awslambda: AwsLambdaStreaming;
}

export {};
