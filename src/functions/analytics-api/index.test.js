/**
 * Analytics history query validation and point shaping.
 */

jest.mock('../../database/models/analytics', () => ({
    getNetWorthHistory: jest.fn(),
    getOverallSummary: jest.fn(),
    getCurrencies: jest.fn(),
    getBrokers: jest.fn(),
    getDataFreshness: jest.fn(),
    getPerformanceSummary: jest.fn(),
    getTopWinners: jest.fn(),
    getTopLosers: jest.fn(),
    getPnlByCurrency: jest.fn(),
    getCurrencyAllocation: jest.fn(),
    getBrokerAllocation: jest.fn(),
    getAccountTypeAllocation: jest.fn(),
    getTopHoldings: jest.fn()
}));

const analyticsModel = require('../../database/models/analytics');
const { handler } = require('./index');

function authed(query) {
    return {
        httpMethod: 'GET',
        queryStringParameters: query,
        requestContext: { authorizer: { userId: 'user_123' } }
    };
}

describe('analytics history', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects an unknown range', async () => {
        const response = await handler(authed({ action: 'history', range: 'bad' }));
        const body = JSON.parse(response.body);

        expect(response.statusCode).toBe(400);
        expect(body.error).toBe('Invalid parameters');
        expect(analyticsModel.getNetWorthHistory).not.toHaveBeenCalled();
    });

    test('rejects a currency outside USD, CAD, INR, EUR, GBP', async () => {
        const response = await handler(authed({
            action: 'history',
            range: '1Y',
            currency: 'JPY'
        }));

        expect(response.statusCode).toBe(400);
        expect(analyticsModel.getNetWorthHistory).not.toHaveBeenCalled();
    });

    test('defaults to 1Y and USD and returns an empty series', async () => {
        analyticsModel.getNetWorthHistory.mockResolvedValue([]);

        const response = await handler(authed({ action: 'history' }));
        const body = JSON.parse(response.body);
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Toronto',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());

        expect(response.statusCode).toBe(200);
        expect(body.currency).toBe('USD');
        expect(body.range).toBe('1Y');
        expect(body.points).toEqual([]);
        expect(body.firstActualDate).toBeNull();
        expect(analyticsModel.getNetWorthHistory).toHaveBeenCalledWith(
            'user_123',
            expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            'USD'
        );
        const startDate = analyticsModel.getNetWorthHistory.mock.calls[0][1];
        expect(startDate < today).toBe(true);
        expect(startDate.slice(0, 4)).toBe(String(Number(today.slice(0, 4)) - 1));
    });

    test('drops points with missing FX and reports the first actual snapshot', async () => {
        analyticsModel.getNetWorthHistory.mockResolvedValue([
            { date: '2025-10-20', value: '100.50', estimated: true, missing_fx: '0' },
            { date: '2025-10-21', value: '10.00', estimated: true, missing_fx: '2' },
            { date: new Date('2026-10-17T00:00:00.000Z'), value: '200.25', estimated: false, missing_fx: 0 }
        ]);

        const response = await handler(authed({
            action: 'history',
            range: '3M',
            currency: 'cad'
        }));
        const body = JSON.parse(response.body);

        expect(response.statusCode).toBe(200);
        expect(body.currency).toBe('CAD');
        expect(body.range).toBe('3M');
        expect(body.points).toEqual([
            { date: '2025-10-20', value: 100.5, estimated: true },
            { date: '2026-10-17', value: 200.25, estimated: false }
        ]);
        expect(body.firstActualDate).toBe('2026-10-17');
        expect(typeof body.points[0].value).toBe('number');
        expect(analyticsModel.getNetWorthHistory).toHaveBeenCalledWith(
            'user_123',
            expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            'CAD'
        );
    });
});
