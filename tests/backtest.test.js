import { describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD' });
const { backtestStrategy, backtestStats, MIN_BACKTEST_TRADES } = await import('../src/data/marketEngine.js');

// A sine wave around 100: EMA 9/21 cross on every swing, with regular bars.
const wave = (n, { period = 40, amp = 4, step = 900 } = {}) => Array.from({ length: n }, (_, i) => {
  const c = 100 + amp * Math.sin((2 * Math.PI * i) / period);
  const p = 100 + amp * Math.sin((2 * Math.PI * (i - 1)) / period);
  return { time: 1_700_000_000 + i * step, open: p, high: Math.max(p, c) + 0.05, low: Math.min(p, c) - 0.05, close: c };
});

const trend = { title: 'EMA trend', pair: 'XAU/USD', setup: 'trend', rr: 1.5, entryRules: ['Buy and sell the 9/21 EMA cross'], riskRules: [], timeframes: ['15m'] };

describe('strategy backtest', () => {
  it('replays a trend book cross by cross with the live stop and target', () => {
    const r = backtestStrategy(trend, wave(800));
    expect(r.setup).toBe('trend');
    expect(r.rr).toBe(1.5);
    expect(r.count).toBeGreaterThan(MIN_BACKTEST_TRADES);
    for (const t of r.trades) expect(['tp', 'sl', 'time']).toContain(t.outcome);
    expect(r.trades.every((t) => t.R <= 1.5 + 1e-9)).toBe(true); // a target never pays more than rr
    expect(r.winRate).toBeGreaterThan(0);
  });

  it('charges the spread on every trade', () => {
    const free = backtestStrategy(trend, wave(800));
    const costly = backtestStrategy(trend, wave(800), { spread: 0.2 });
    expect(costly.count).toBe(free.count);
    expect(costly.avgR).toBeLessThan(free.avgR);
  });

  it('trades only the directions the book names', () => {
    const longOnly = backtestStrategy({ ...trend, directions: ['bull'] }, wave(800));
    expect(longOnly.trades.every((t) => t.side === 'BUY')).toBe(true);
    expect(longOnly.count).toBeGreaterThan(0);
  });

  it('leaves out a trade still open when the data ends instead of guessing', () => {
    // Flat after one cross: nothing reaches the stop or the target.
    const bars = wave(60).concat(Array.from({ length: 40 }, (_, i) => ({
      time: 1_700_000_000 + (60 + i) * 900, open: 100, high: 100.01, low: 99.99, close: 100,
    })));
    const r = backtestStrategy({ ...trend, rr: 50 }, bars);
    expect(r.trades.every((t) => t.outcome !== 'time')).toBe(true);
  });

  it('passes only with enough trades and a positive average R', () => {
    const win = Array.from({ length: MIN_BACKTEST_TRADES }, () => ({ R: 0.5 }));
    expect(backtestStats(win)).toMatchObject({ passed: true, reason: null, avgR: 0.5 });
    expect(backtestStats(win.slice(1))).toMatchObject({ passed: false });
    expect(backtestStats(win.slice(1)).reason).toMatch(/needs 20/);
    const lose = Array.from({ length: 25 }, (_, i) => ({ R: i % 2 ? 1 : -1.2 }));
    expect(backtestStats(lose)).toMatchObject({ passed: false });
    expect(backtestStats(lose).reason).toMatch(/loses/);
  });

  it('measures the worst run from a peak in R', () => {
    const s = backtestStats([{ R: 2 }, { R: -1 }, { R: -1 }, { R: -1 }, { R: 3 }]);
    expect(s.maxDrawdownR).toBe(3);
    expect(s.totalR).toBe(2);
    expect(s.profitFactor).toBeCloseTo(5 / 3, 2);
  });
});
