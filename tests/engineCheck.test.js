// Three checks of the engine itself, on made-up bars, before any real result is believed
// (a "build a trading system" course, YouTube gJLKVsIqiTE): a signal may not read the
// future, pure noise makes no money, and a planted edge is found.
import { describe, expect, it } from 'vitest';
import { entrySeries, trendEntry } from '../src/data/rules.js';
import { backtestStrategy } from '../src/data/backtest.js';
import { SETUPS } from '../src/utils/riskReward.js';
import { setVolCurve } from '../src/data/volCurve.js';

function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
// A driftless random walk of `step`-second bars from `t0`.
function walk(n, step, t0, seed = 11) {
  const rnd = rng(seed);
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    p += (rnd() - 0.5) * 0.8;
    return { time: t0 + i * step, open: o, high: Math.max(o, p) + rnd() * 0.3, low: Math.min(o, p) - rnd() * 0.3, close: p };
  });
}
// The bars each setup can fire on: day-trade setups need 15-minute bars on the clock, the Friday trade daily bars and a VIX figure.
const T0 = 1_699_999_200; // on the quarter hour
const barsFor = (setup, n) => {
  if (setup === 'orb' || setup === 'noise') return walk(n * 2, 900, T0);
  if (setup === 'friday') {
    const bars = walk(n, 86400, Date.UTC(2010, 0, 3, 22) / 1000);
    setVolCurve(bars.map((b) => [new Date((b.time + 21600) * 1000).toISOString().slice(0, 10), 0.95]));
    return bars;
  }
  return walk(n, 3600, T0);
};
// A reversal book enters through latestReversal, not trendEntry: its own tests cover it.
const ENTRY_SETUPS = SETUPS.filter((s) => s !== 'reversal');
const tOf = (rs) => {
  const m = rs.reduce((a, x) => a + x, 0) / rs.length;
  const sd = Math.sqrt(rs.reduce((a, x) => a + (x - m) ** 2, 0) / (rs.length - 1));
  return sd > 0 ? (m / sd) * Math.sqrt(rs.length) : 0;
};

describe('cheating signal: no setup reads a later bar', () => {
  it.each(ENTRY_SETUPS)('%s gives the same entry with the bars after it cut off, at 30 random bars', (setup) => {
    const bars = barsFor(setup, 1500);
    const book = { pair: 'EUR/USD', setup };
    const series = entrySeries(book, bars);
    const rnd = rng(5);
    for (let k = 0; k < 30; k++) {
      const i = 300 + Math.floor(rnd() * (bars.length - 301));
      const cut = bars.slice(0, i + 1);
      expect(trendEntry(book, cut, i, entrySeries(book, cut)), `${setup} at bar ${i}`).toEqual(trendEntry(book, bars, i, series));
    }
  });
});

describe('pure noise: no setup makes money on a random walk', () => {
  it.each(ENTRY_SETUPS)('%s', (setup) => {
    const bars = barsFor(setup, 8000);
    const { trades } = backtestStrategy({ id: 'n', pair: 'EUR/USD', timeframes: ['1H'], setup }, bars);
    if (trades.length >= 30) expect(tOf(trades.map((t) => t.R)), `${setup}: ${trades.length} trades`).toBeLessThan(3);
  });
});

describe('planted edge: a pattern put into the bars is found', () => {
  it('the weak-close book makes money when every weak close is followed by a rise, and none without it', () => {
    // Quiet bars; every 7th closes at its low, and the bar after it closes at its high, 1 above.
    const make = (planted) => Array.from({ length: 2000 }, (_, i) => {
      const time = T0 + i * 86400;
      if (i % 7 === 3) return { time, open: 100, high: 100.2, low: 99, close: 99.05 };
      if (i % 7 === 4) return planted ? { time, open: 99.05, high: 100.1, low: 99, close: 100.05 } : { time, open: 99.05, high: 99.6, low: 98.6, close: 99.1 };
      return { time, open: 100, high: 100.5, low: 99.5, close: 100 };
    });
    const book = { id: 'p', pair: 'EUR/USD', timeframes: ['1D'], setup: 'weakclose', directions: ['bull'] };
    const found = backtestStrategy(book, make(true)).trades;
    expect(found.length).toBeGreaterThan(200);
    expect(found.reduce((a, t) => a + t.R, 0) / found.length).toBeGreaterThan(0.3);
    const none = backtestStrategy(book, make(false)).trades;
    expect(none.reduce((a, t) => a + t.R, 0) / Math.max(1, none.length)).toBeLessThan(0.1);
  });
});
