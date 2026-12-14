import { describe, expect, it } from 'vitest';
import { deepInstrument, toCandles } from '../server/history.js';

describe('deep backtest history (Dukascopy)', () => {
  it('serves FX and metals on 1m–4H only, never crypto or indices', async () => {
    expect(await deepInstrument('EUR/USD', '15m')).toBe('eurusd');
    expect(await deepInstrument('XAU/USD', '1H')).toBe('xauusd');
    expect(await deepInstrument('EUR/USD', '4H')).toBe('eurusd'); // folded from 1H onto TradingView's hours
    expect(await deepInstrument('EUR/USD', '1D')).toBeNull();
    expect(await deepInstrument('BTC/USD', '15m')).toBeNull(); // the chart reads Coinbase
    expect(await deepInstrument('US100', '15m')).toBeNull();
    expect(await deepInstrument('__proto__', 'constructor')).toBeNull();
  });

  it('turns rows into ascending second-stamped candles without duplicates', () => {
    const row = (ms, close) => ({ timestamp: ms, open: 1, high: 2, low: 0.5, close, volume: 12.345678 });
    expect(toCandles([row(60_000, 1.1), row(60_000, 1.2), row(120_000, 1.3)])).toEqual([
      { time: 60, open: 1, high: 2, low: 0.5, close: 1.1, volume: 12.3457 },
      { time: 120, open: 1, high: 2, low: 0.5, close: 1.3, volume: 12.3457 },
    ]);
  });
});

describe('real spreads from the ask side', () => {
  it('attaches ask − bid at each close and skips bars with no ask', async () => {
    const { withSpread } = await import('../server/history.js');
    const bar = (time, close) => ({ time, open: close, high: close, low: close, close, volume: 0 });
    const out = withSpread([bar(60, 1.1), bar(120, 1.2)], [bar(60, 1.10012)]);
    expect(out[0].spread).toBeCloseTo(0.00012, 8);
    expect(out[1].spread).toBeUndefined();
    expect(withSpread([bar(60, 1)], null)).toEqual([bar(60, 1)]);
  });
});

describe('4H bars on TradingView\'s hours', () => {
  it('folds 1H bars into 4-hour buckets from the New York session start, across DST', async () => {
    const { foldFourHours, sessionStartNy } = await import('../server/history.js');
    expect(sessionStartNy('XAU/USD')).toBe(18);
    expect(sessionStartNy('EUR/USD')).toBe(17);
    const h = (iso, close) => { const t = Date.parse(iso) / 1000; return { time: t, open: close, high: close + 1, low: close - 1, close, volume: 1 }; };
    // Winter (EST, UTC-5): FX buckets start 22, 02, 06, 10, 14, 18 UTC.
    const winter = foldFourHours([h('2026-12-08T09:00Z', 1), h('2026-12-08T10:00Z', 2), h('2026-12-08T11:00Z', 3), h('2026-12-08T13:00Z', 4), h('2026-12-08T14:00Z', 5)], 17);
    expect(winter.map((b) => new Date(b.time * 1000).toISOString().slice(11, 16))).toEqual(['06:00', '10:00', '14:00']);
    expect(winter[1]).toMatchObject({ open: 2, close: 4, high: 5, low: 1, volume: 3 });
    // Summer (EDT, UTC-4): the same session starts an hour earlier in UTC.
    const summer = foldFourHours([h('2026-07-07T09:00Z', 1), h('2026-07-07T10:00Z', 2)], 17);
    expect(summer.map((b) => new Date(b.time * 1000).toISOString().slice(11, 16))).toEqual(['09:00']); // 09:00 and 10:00 UTC share the 05:00–09:00 NY bucket
  });
});
