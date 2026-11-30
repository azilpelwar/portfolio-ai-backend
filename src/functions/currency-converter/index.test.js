/**
 * getRates: stored USD fx_rates, cross rates, and the 4-day live fallback.
 */

describe('currency getRates', () => {
    let handler;
    let db;
    let axios;
    let buildRatesFromUsdRows;
    let isFxAsOfStale;
    let torontoToday;
    let addCalendarDays;

    beforeEach(() => {
        jest.resetModules();
        jest.doMock('axios', () => ({ get: jest.fn() }));
        jest.doMock('../../database/connection', () => ({
            queryRows: jest.fn(),
            queryOne: jest.fn()
        }));

        axios = require('axios');
        db = require('../../database/connection');
        const api = require('./index');
        handler = api.handler;
        buildRatesFromUsdRows = api.buildRatesFromUsdRows;
        isFxAsOfStale = api.isFxAsOfStale;
        torontoToday = api.torontoToday;
        addCalendarDays = api.addCalendarDays;
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    function ratesEvent(baseCurrency) {
        return {
            body: JSON.stringify({ action: 'getRates', baseCurrency })
        };
    }

    function storedRows(dates) {
        return [
            { quote: 'CAD', rate: '1.36000000', rate_date: dates.CAD },
            { quote: 'INR', rate: '83.50000000', rate_date: dates.INR },
            { quote: 'EUR', rate: '0.92000000', rate_date: dates.EUR },
            { quote: 'GBP', rate: '0.78000000', rate_date: dates.GBP }
        ];
    }

    function liveRates() {
        axios.get.mockResolvedValue({
            data: {
                rates: { USD: 1, CAD: 1.25, INR: 80, EUR: 0.9, GBP: 0.8 }
            }
        });
    }

    test('cross-rates a non-USD base from USD quotes and keeps asOf/source off data', async () => {
        const today = torontoToday();
        const oldest = addCalendarDays(today, -2);
        const newer = addCalendarDays(today, -1);
        db.queryRows.mockResolvedValue(storedRows({
            CAD: newer,
            INR: oldest,
            EUR: newer,
            GBP: newer
        }));

        const response = await handler(ratesEvent('CAD'));
        const body = JSON.parse(response.body);

        expect(response.statusCode).toBe(200);
        expect(body.source).toBe('db');
        expect(body.asOf).toBe(oldest);
        expect(body.data.CAD).toBe(1);
        expect(body.data.USD).toBeCloseTo(1 / 1.36, 10);
        expect(body.data.INR).toBeCloseTo(83.5 / 1.36, 10);
        expect(body.data.EUR).toBeCloseTo(0.92 / 1.36, 10);
        expect(body.data.GBP).toBeCloseTo(0.78 / 1.36, 10);
        expect(body.data.asOf).toBeUndefined();
        expect(body.data.source).toBeUndefined();
        expect(axios.get).not.toHaveBeenCalled();
    });

    test('buildRatesFromUsdRows divides by the USD rate of the requested base', () => {
        const built = buildRatesFromUsdRows([
            { quote: 'CAD', rate: '1.25', rate_date: '2026-10-16' },
            { quote: 'INR', rate: '80', rate_date: '2026-10-10' }
        ], 'INR');

        expect(built.asOf).toBe('2026-10-10');
        expect(built.rates.INR).toBe(1);
        expect(built.rates.USD).toBeCloseTo(1 / 80, 10);
        expect(built.rates.CAD).toBeCloseTo(1.25 / 80, 10);
    });

    test('uses stored rates when asOf is exactly 4 calendar days ago', () => {
        const today = torontoToday();
        const asOf = addCalendarDays(today, -4);

        expect(isFxAsOfStale(asOf, today)).toBe(false);
        expect(isFxAsOfStale(addCalendarDays(today, -5), today)).toBe(true);
        expect(isFxAsOfStale(null, today)).toBe(true);
    });

    test('does not call the live API when the oldest quote is exactly 4 days old', async () => {
        const today = torontoToday();
        liveRates();
        db.queryRows.mockResolvedValue(storedRows({
            CAD: addCalendarDays(today, -4),
            INR: addCalendarDays(today, -4),
            EUR: addCalendarDays(today, -1),
            GBP: addCalendarDays(today, -1)
        }));

        const body = JSON.parse((await handler(ratesEvent('USD'))).body);

        expect(body.source).toBe('db');
        expect(body.asOf).toBe(addCalendarDays(today, -4));
        expect(body.data.USD).toBe(1);
        expect(body.data.CAD).toBeCloseTo(1.36, 10);
        expect(axios.get).not.toHaveBeenCalled();
    });

    test('falls back to live rates when stored quotes are more than 4 days old', async () => {
        const today = torontoToday();
        liveRates();
        db.queryRows.mockResolvedValue(storedRows({
            CAD: addCalendarDays(today, -5),
            INR: addCalendarDays(today, -1),
            EUR: addCalendarDays(today, -1),
            GBP: addCalendarDays(today, -1)
        }));

        const body = JSON.parse((await handler(ratesEvent('USD'))).body);

        expect(body.source).toBe('live');
        expect(body.asOf).toBe(today);
        expect(body.data).toEqual({ USD: 1, CAD: 1.25, INR: 80, EUR: 0.9, GBP: 0.8 });
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('falls back to live rates when fx_rates has no rows', async () => {
        liveRates();
        db.queryRows.mockResolvedValue([]);

        const body = JSON.parse((await handler(ratesEvent('USD'))).body);

        expect(body.source).toBe('live');
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test('does not fall back to live or leak the database error when the query fails', async () => {
        liveRates();
        db.queryRows.mockRejectedValue(new Error('connection refused db-secret-host'));

        const response = await handler(ratesEvent('USD'));
        const body = JSON.parse(response.body);

        expect(response.statusCode).toBe(500);
        expect(JSON.stringify(body)).not.toContain('db-secret-host');
        expect(body.error).toBe('Failed to perform currency conversion');
        expect(body.details).toBeUndefined();
        expect(axios.get).not.toHaveBeenCalled();
    });

    test('re-reads fx_rates after the 10 minute cache window', async () => {
        jest.useFakeTimers();
        const today = torontoToday();
        db.queryRows.mockResolvedValue(storedRows({
            CAD: today,
            INR: today,
            EUR: today,
            GBP: today
        }));

        await handler(ratesEvent('USD'));
        jest.advanceTimersByTime(9 * 60 * 1000);
        await handler(ratesEvent('USD'));
        expect(db.queryRows).toHaveBeenCalledTimes(1);

        jest.advanceTimersByTime(2 * 60 * 1000);
        await handler(ratesEvent('USD'));
        expect(db.queryRows).toHaveBeenCalledTimes(2);
    });
});
