import { describe, expect, it } from 'vitest';
import { replayExit, whatIfGrid } from '../src/utils/whatIf.js';

const t0 = 1_800_000_000;
const bar = (k, o, h, l, c) => ({ time: t0 + k * 900, open: o, high: h, low: l, close: c });
const trade = { symbol: 'EUR/USD', side: 'BUY', status: 'closed', entry: 1.1, sl: 1.099, context: { initialSl: 1.099 }, openedAt: t0 * 1000 };

describe('what-if exits', () => {
  // Price dips 15 pips, then runs 40 pips up.
  const bars = [bar(0, 1.1, 1.1005, 1.0985, 1.099), bar(1, 1.099, 1.104, 1.0988, 1.1038)];

  it('a tighter stop is hit by the dip, a wider one survives to the target', () => {
    expect(replayExit(trade, bars, 1, 2)).toBe(-1); // 10-pip stop: hit by the 15-pip dip
    expect(replayExit(trade, bars, 2, 1.5)).toBe(1.5); // 20-pip stop, 30-pip target: reached
  });

  it('marks a variant still open at the last close, in its own R', () => {
    expect(replayExit(trade, bars, 2, 4)).toBeCloseTo((1.1038 - 1.1) / 0.002, 9);
  });

  it('averages each cell over the trades with bars', () => {
    const g = whatIfGrid([trade, { ...trade, symbol: 'GBP/USD' }], { 'EUR/USD': bars }, { stops: [1, 2], targets: [1.5] });
    expect(g.trades).toBe(1);
    expect(g.cells).toEqual([{ stop: 1, target: 1.5, n: 1, avgR: -1 }, { stop: 2, target: 1.5, n: 1, avgR: 1.5 }]);
  });

  it('replays 300 trades on 60,000 bars quickly', () => {
    const bars = Array.from({ length: 60000 }, (_, k) => bar(k, 1.1, 1.1 + 0.0002 * Math.sin(k), 1.1 - 0.0002, 1.1));
    const trades = Array.from({ length: 300 }, (_, k) => ({ ...trade, openedAt: (t0 + k * 180 * 900) * 1000 }));
    const t = performance.now();
    const g = whatIfGrid(trades, { 'EUR/USD': bars });
    expect(g.trades).toBe(300);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
