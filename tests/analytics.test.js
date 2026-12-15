import { describe, expect, it } from 'vitest';
import {
  correlationMatrix, currencyExposure, dailyPnl, hourWeekdayGrid, hourlyVolatility, monthWeeks, overlappingBets, pearson,
  strengthHistory,
} from '../src/utils/analytics.js';

const at = (iso) => Date.parse(iso);

describe('dailyPnl and monthWeeks', () => {
  it('sums closed trades per UTC day of closing', () => {
    const m = dailyPnl([
      { status: 'closed', closedAt: at('2026-12-01T23:30:00Z'), pnl: 10 },
      { status: 'closed', closedAt: at('2026-12-01T01:00:00Z'), pnl: -4 },
      { status: 'closed', closedAt: at('2026-12-02T00:10:00Z'), pnl: 3 },
      { status: 'open', pnl: 99 },
    ]);
    expect(m.get('2026-12-01')).toEqual({ pnl: 6, n: 2 });
    expect(m.get('2026-12-02')).toEqual({ pnl: 3, n: 1 });
    expect(m.size).toBe(2);
  });
  it('lays a month out Monday first', () => {
    const w = monthWeeks(2026, 11); // December 2026 starts on a Tuesday
    expect(w[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(w.flat().filter(Boolean)).toHaveLength(31);
    expect(w.every((row) => row.length === 7)).toBe(true);
  });
});

describe('hourWeekdayGrid', () => {
  it('averages R by the UTC weekday and hour a trade opened', () => {
    const t = (iso, exit) => ({ status: 'closed', side: 'BUY', entry: 1, sl: 0.9, exit, openedAt: at(iso) });
    const g = hourWeekdayGrid([t('2026-12-14T08:15:00Z', 1.2), t('2026-12-14T08:50:00Z', 0.9), t('2026-12-15T13:00:00Z', 1.1)]);
    expect(g[1][8].n).toBe(2);
    expect(g[1][8].sum).toBeCloseTo(1);
    expect(g[2][13]).toEqual({ sum: expect.closeTo(1), n: 1 });
    expect(g[0][0]).toEqual({ sum: 0, n: 0 });
  });
});

describe('correlation', () => {
  const series = (closes, t0 = 0) => closes.map((close, i) => ({ time: t0 + i * 3600, close }));
  const up = Array.from({ length: 50 }, (_, i) => 100 * 1.001 ** i * (i % 2 ? 1.002 : 1));
  it('pearson of identical and opposite lists', () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(pearson([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1);
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
  });
  it('joins on bar time and needs enough shared bars', () => {
    const mirror = up.map((v) => 1 / v);
    const c = correlationMatrix([
      { symbol: 'A', bars: series(up) }, { symbol: 'B', bars: series(mirror) }, { symbol: 'C', bars: series(up, 3600 * 45) },
    ]);
    expect(c.m[0][0]).toBe(1);
    expect(c.m[0][1]).toBeCloseTo(-1);
    expect(c.m[0][2]).toBeNull(); // only 4 hours overlap
  });
  it('flags open trades that are the same bet', () => {
    const corr = { symbols: ['EUR/USD', 'GBP/USD', 'USD/CHF'], m: [[1, 0.85, -0.9], [0.85, 1, -0.8], [-0.9, -0.8, 1]] };
    const open = [{ symbol: 'EUR/USD', side: 'BUY' }, { symbol: 'GBP/USD', side: 'BUY' }, { symbol: 'USD/CHF', side: 'BUY' }];
    expect(overlappingBets(open, corr)).toEqual([{ a: 'EUR/USD', b: 'GBP/USD', r: 0.85 }]);
    expect(overlappingBets([{ symbol: 'EUR/USD', side: 'BUY' }, { symbol: 'USD/CHF', side: 'SELL' }], corr)).toHaveLength(1);
  });
});

describe('currencyExposure', () => {
  it('nets each trade\'s risk into the currencies it leans on', () => {
    const lean = { 'EUR/USD': 'EUR,USD', 'USD/JPY': 'USD,JPY' };
    const leanOf = (sym, side) => {
      const [b, q] = lean[sym].split(',');
      const d = side === 'BUY' ? 1 : -1;
      return [[b, d], [q, -d]];
    };
    const ex = currencyExposure(
      [{ symbol: 'EUR/USD', side: 'BUY', risk: 20 }, { symbol: 'USD/JPY', side: 'SELL', risk: 10 }],
      { leanOf, riskOf: (t) => t.risk },
    );
    expect(ex).toEqual([
      { ccy: 'USD', net: -30, long: 0, short: 2 },
      { ccy: 'EUR', net: 20, long: 1, short: 0 },
      { ccy: 'JPY', net: 10, long: 1, short: 0 },
    ]);
  });
});

describe('strengthHistory and hourlyVolatility', () => {
  it('tracks each currency\'s change since the window opened', () => {
    const bars = (closes) => closes.map((close, i) => ({ time: i * 3600, close }));
    const h = strengthHistory([
      { base: 'EUR', quote: 'USD', group: 'Major', bars: bars([1, 1.01, 1.02]) },
      { base: 'XAU', quote: 'USD', group: 'Metal', bars: bars([1, 2, 3]) },
    ], 2);
    expect(h.times).toEqual([0, 3600, 7200]);
    expect(h.lines.EUR.map((v) => +v.toFixed(2))).toEqual([0, 1, 2]);
    expect(h.lines.USD.map((v) => +v.toFixed(2))).toEqual([0, -1, -2]);
    expect(h.lines.XAU).toBeUndefined();
  });
  it('averages each UTC hour\'s range in pips', () => {
    const v = hourlyVolatility([
      { time: 8 * 3600, high: 1.0020, low: 1.0000 }, { time: 86400 + 8 * 3600, high: 1.0040, low: 1.0000 },
    ], 0.0001);
    expect(v[8].avg).toBeCloseTo(30);
    expect(v[8].n).toBe(2);
    expect(v[9]).toEqual({ avg: null, n: 0 });
  });
});
