/**
 * Authorizer helpers shared by chat / chart HTTP handlers.
 */
import type { APIGatewayProxyEvent } from 'aws-lambda';

/**
 * Extract Clerk userId from the API Gateway authorizer context only.
 * Never log or echo this value.
 */
export function getAuthorizerUserId(
  event: APIGatewayProxyEvent,
): string | undefined {
  const authorizer = event.requestContext?.authorizer;
  if (!authorizer || typeof authorizer !== 'object') {
    return undefined;
  }
  const userId = authorizer['userId'];
  if (typeof userId === 'string' && userId.length > 0) {
    return userId;
  }
  return undefined;
}
