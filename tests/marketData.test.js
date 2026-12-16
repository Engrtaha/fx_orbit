import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COT_CODES, bisRates, bookSummary, bybitSymbol, cached, cotSeries, derivsFrom, oandaBooks,
} from '../server/marketData.js';
import { carryOf, cotText } from '../src/utils/marketContext.js';
import { desktopAlert } from '../src/data/alerts.js';

// Shapes as the CFTC, Bybit, the BIS and OANDA sent them on 2026-12-16.
// Never the real services here.
const row = (code, date, long, short) => ({
  report_date_as_yyyy_mm_dd: `${date}T00:00:00.000`, cftc_contract_market_code: code,
  noncomm_positions_long_all: String(long), noncomm_positions_short_all: String(short), open_interest_all: '900000',
});

describe('COT', () => {
  it('nets speculators per currency, oldest first, with the week\'s change and its place in the range', () => {
    const cur = cotSeries([
      row(COT_CODES.EUR, '2026-12-08', 216989, 299505),
      row(COT_CODES.EUR, '2026-12-01', 237157, 332251),
      row(COT_CODES.EUR, '2026-11-24', 300000, 200000),
      row('999999', '2026-12-08', 1, 1), // not a tracked contract
    ]);
    expect(Object.keys(cur)).toEqual(['EUR']);
    const e = cur.EUR;
    expect(e.date).toBe('2026-12-08');
    expect(e.net).toBe(216989 - 299505);
    expect(e.change).toBe((216989 - 299505) - (237157 - 332251));
    expect(e.longPct).toBeCloseTo(216989 / (216989 + 299505));
    expect(e.weeks.map((w) => w.date)).toEqual(['2026-11-24', '2026-12-01', '2026-12-08']);
    expect(e.rank).toBeCloseTo((e.net - (237157 - 332251)) / (100000 - (237157 - 332251)));
  });

  it('describes a line in words', () => {
    expect(cotText({ ccy: 'EUR', net: -82516, longPct: 0.42, change: 12578 })).toBe('EUR net short 82.5k (42% long, +12.6k on the week)');
    expect(cotText({ ccy: 'JPY', net: 40557, longPct: 0.57, change: null })).toBe('JPY net long 40.6k (57% long)');
  });
});

describe('crypto derivatives', () => {
  it('maps the app\'s crypto symbols to Bybit perpetuals only', () => {
    expect(bybitSymbol('BTC/USD')).toBe('BTCUSDT');
    expect(bybitSymbol('ETH/USDT')).toBe('ETHUSDT');
    expect(bybitSymbol('EUR')).toBeNull();
  });

  it('turns funding into a yearly rate and open interest into a 24 h change', () => {
    const oi = Array.from({ length: 25 }, (_, i) => ({ openInterest: String(i === 0 ? 110 : i === 24 ? 100 : 105) }));
    const d = derivsFrom({
      ticker: { fundingRate: '0.0001', fundingIntervalHour: '8', markPrice: '42000', openInterestValue: '3151453688.97', nextFundingTime: '1797465600000' },
      oi, ratio: { buyRatio: '0.6972' },
    });
    expect(d.funding).toBe(0.0001);
    expect(d.fundingYear).toBeCloseTo(0.0001 * 3 * 365);
    expect(d.oiValue).toBeCloseTo(3151453688.97);
    expect(d.oiChange).toBeCloseTo(0.1);
    expect(d.longShare).toBeCloseTo(0.6972);
    // Less than a day of history: no change is claimed.
    expect(derivsFrom({ ticker: { fundingRate: '0' }, oi: oi.slice(0, 5) }).oiChange).toBeNull();
    expect(derivsFrom({})).toBeNull();
  });
});

describe('policy rates', () => {
  it('reads the BIS csv into currencies, newest date kept', () => {
    const rates = bisRates('FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\nD,US,2026-12-10,4.125\nD,XM,2026-12-10,2.5\nD,XM,2026-12-01,2.75\nD,ZZ,2026-12-10,9\nD,JP,2026-12-10,\n');
    expect(rates).toEqual({ USD: { rate: 4.125, date: '2026-12-10' }, EUR: { rate: 2.5, date: '2026-12-10' } });
    expect(() => bisRates('something else')).toThrow(/layout/);
  });

  it('gives a buy\'s carry from the two rates, or nothing when one is missing', () => {
    expect(carryOf('AUD/JPY', { AUD: 4.85, JPY: 1.25 }).gap).toBeCloseTo(3.6);
    expect(carryOf('EUR/TRY', { EUR: 2.5, TRY: null })).toBeNull();
  });
});

describe('OANDA books', () => {
  it('keeps the buckets near the price and the overall long share', () => {
    const s = bookSummary({
      time: '1797436800.000000000', price: '1.10000', bucketWidth: '0.00050',
      buckets: [
        { price: '1.0900', longCountPercent: '1.0', shortCountPercent: '0.5' },
        { price: '1.1000', longCountPercent: '0.6', shortCountPercent: '0.3' },
        { price: '1.5000', longCountPercent: '0.4', shortCountPercent: '0.2' }, // far away: counted, not listed
      ],
    });
    expect(s.time).toBe(1797436800000);
    expect(s.buckets.map((b) => b.price)).toEqual([1.09, 1.1]);
    expect(s.longShare).toBeCloseTo(2 / 3);
  });

  it('is off without a token and asks only the practice host with one', async () => {
    await expect(oandaBooks('EUR/USD', { env: {} })).rejects.toMatchObject({ code: 'off' });
    await expect(oandaBooks('BTC/USD', { env: { OANDA_PRACTICE_TOKEN: 't' } })).rejects.toMatchObject({ code: 'none' });
    const urls = [];
    const fetchFn = vi.fn(async (url, init) => {
      urls.push([url, init.headers.Authorization]);
      const book = { time: '1', price: '1.1', bucketWidth: '0.0005', buckets: [{ price: '1.1', longCountPercent: '1', shortCountPercent: '1' }] };
      return new Response(JSON.stringify(url.endsWith('orderBook') ? { orderBook: book } : { positionBook: book }));
    });
    const r = await oandaBooks('GBP/JPY', { env: { OANDA_PRACTICE_TOKEN: 'tok' }, fetchFn });
    expect(urls).toEqual([
      ['https://api-fxpractice.oanda.com/v3/instruments/GBP_JPY/orderBook', 'Bearer tok'],
      ['https://api-fxpractice.oanda.com/v3/instruments/GBP_JPY/positionBook', 'Bearer tok'],
    ]);
    expect(r.positions.longShare).toBe(0.5);
  });
});

describe('cache', () => {
  it('shares one request and forgets a failure', async () => {
    let n = 0;
    const load = () => { n += 1; return n === 1 ? Promise.reject(new Error('down')) : Promise.resolve(n); };
    await expect(cached('t1', 60e3, load)).rejects.toThrow('down');
    await Promise.resolve();
    expect(await cached('t1', 60e3, load)).toBe(2);
    expect(await cached('t1', 60e3, load)).toBe(2);
  });
});

describe('desktop notifications', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows only picked events, once the browser allows them', () => {
    const shown = [];
    class FakeNotification {
      static permission = 'granted';
      constructor(title, opts) { shown.push([title, opts.body]); }
    }
    vi.stubGlobal('Notification', FakeNotification);
    const trade = { symbol: 'EUR/USD', side: 'BUY', entry: 1.1, sl: 1.09, tp: 1.12 };
    expect(desktopAlert('trade_opened', trade, { desktopEvents: [] })).toBe(false);
    expect(desktopAlert('trade_opened', trade, { desktopEvents: ['trade_opened'] })).toBe(true);
    expect(desktopAlert('big_order', { text: 'BTC/USD: 120 BTC to buy at 42,000' }, { desktopEvents: ['big_order'] })).toBe(true);
    expect(shown).toEqual([
      ['FX Orbit', 'Trade opened: BUY EUR/USD · entry 1.1 · SL 1.09 · TP 1.12'],
      ['FX Orbit', 'BTC/USD: 120 BTC to buy at 42,000'],
    ]);
    FakeNotification.permission = 'denied';
    expect(desktopAlert('trade_opened', trade, { desktopEvents: ['trade_opened'] })).toBe(false);
  });
});
