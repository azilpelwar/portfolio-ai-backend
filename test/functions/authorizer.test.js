/**
 * Cached authorizer policies must allow the whole API stage, not one path.
 * jwt.verify is stubbed; these tests never call Clerk.
 */
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn()
}));

const API_ARN = 'arn:aws:execute-api:us-east-1:123456789012:apiId';
const SCOPED = `${API_ARN}/dev/*`;

const METHOD_ARNS = [
    `${API_ARN}/dev/GET/conversations/conv-1/messages`,
    `${API_ARN}/dev/POST/chat`,
    `${API_ARN}/dev/POST/chat/confirm`,
    `${API_ARN}/dev/GET/memories`,
    `${API_ARN}/dev/DELETE/memories/mem-1`,
    `${API_ARN}/dev/GET/portfolio`
];

describe('clerk authorizer policy scope', () => {
    let handler;
    let jwt;

    beforeEach(() => {
        jest.resetModules();
        process.env.CLERK_JWT_PUBLIC_KEY = 'test-public-key';
        process.env.CLERK_FRONTEND_API = 'clerk.example.test';
        jwt = require('jsonwebtoken');
        jwt.verify.mockReset();
        handler = require('../../src/functions/authorizer/index').handler;
    });

    function eventFor(methodArn, token = 'Bearer test-token') {
        return {
            methodArn,
            authorizationToken: token
        };
    }

    function resourceOf(policy) {
        return policy.policyDocument.Statement[0].Resource;
    }

    it.each(METHOD_ARNS)(
        'allows every route in this stage after %s',
        async (methodArn) => {
            jwt.verify.mockReturnValue({
                sub: 'user_abc',
                email: 'user@example.com',
                first_name: 'Ada',
                last_name: 'Lovelace'
            });

            const policy = await handler(eventFor(methodArn));

            expect(policy.policyDocument.Statement[0].Effect).toBe('Allow');
            expect(policy.policyDocument.Statement[0].Action).toBe('execute-api:Invoke');
            expect(resourceOf(policy)).toBe(SCOPED);
            expect(policy.context.userId).toBe('user_abc');
        }
    );

    it.each(METHOD_ARNS)(
        'denies with the same stage-wide resource for %s',
        async (methodArn) => {
            const error = new Error('invalid signature');
            error.name = 'JsonWebTokenError';
            jwt.verify.mockImplementation(() => {
                throw error;
            });

            const policy = await handler(eventFor(methodArn));

            expect(policy.policyDocument.Statement[0].Effect).toBe('Deny');
            expect(resourceOf(policy)).toBe(SCOPED);
            expect(policy.context).toBeUndefined();
        }
    );

    it('uses the stage-wide resource when the token is expired', async () => {
        const error = new Error('jwt expired');
        error.name = 'TokenExpiredError';
        jwt.verify.mockImplementation(() => {
            throw error;
        });

        const policy = await handler(eventFor(METHOD_ARNS[0]));

        expect(policy.policyDocument.Statement[0].Effect).toBe('Deny');
        expect(resourceOf(policy)).toBe(SCOPED);
    });
});
