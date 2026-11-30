/**
 * Safe request logging for Lambda handlers.
 * Never log the raw event: it carries the Authorization header (Clerk JWT),
 * and bodies/query strings can hold Plaid public tokens or OAuth codes.
 */
function requestSummary(event) {
    if (!event || typeof event !== 'object') return { source: typeof event };
    const ctx = event.requestContext || {};
    return {
        method: event.httpMethod || ctx.httpMethod,
        path: event.path || ctx.resourcePath,
        resource: event.resource,
        requestId: ctx.requestId,
        hasAuth: Boolean(event.headers && (event.headers.Authorization || event.headers.authorization)),
        bodyBytes: typeof event.body === 'string' ? event.body.length : 0,
    };
}

module.exports = { requestSummary };
