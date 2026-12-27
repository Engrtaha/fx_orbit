import { describe, expect, it } from 'vitest';
import { atr, keyLevels, macd, pivotBreak, positionSize, readChart, rsi, sma, structure, swingPoints } from '../src/utils/chartRead.js';

// A zigzag: each leg `len` bars, turning at the given prices.
function zigzag(turns, len = 6) {
  const bars = [];
  let t = 0;
  for (let s = 0; s + 1 < turns.length; s++) {
    for (let j = 1; j <= len; j++) {
      const c = turns[s] + ((turns[s + 1] - turns[s]) * j) / len;
      const o = bars.length ? bars[bars.length - 1].close : turns[0];
      bars.push({ time: (t += 3600), open: o, high: Math.max(o, c) + 0.2, low: Math.min(o, c) - 0.2, close: c });
    }
  }
  return bars;
}

describe('chart reading', () => {
  it('finds the swing points of a zigzag and calls the trend', () => {
    const up = zigzag([100, 110, 105, 118, 112, 126, 120, 128]);
    const sw = swingPoints(up);
    expect(sw.filter((s) => s.kind === 'high').map((s) => Math.round(s.price))).toEqual([110, 118, 126]);
    expect(sw.filter((s) => s.kind === 'low').map((s) => Math.round(s.price))).toEqual([105, 112, 120]);
    expect(structure(up).trend).toBe('up');
    expect(structure(up).lastBreak).toMatchObject({ type: 'BOS', side: 'up' });
    expect(structure(zigzag([130, 120, 125, 112, 118, 104, 110, 100])).trend).toBe('down');
  });

  it('names a break against the trend a change of character', () => {
    const turn = zigzag([100, 110, 105, 118, 112, 126, 120, 123, 108]);
    expect(structure(turn).lastBreak).toMatchObject({ type: 'CHOCH', side: 'down' });
  });

  it('groups swing points that sit together into one level, and adds the round numbers', () => {
    const range = zigzag([100, 110, 101, 110.3, 100.5, 109.8, 101.2, 105]);
    const levels = keyLevels(range);
    const res = levels.find((l) => l.why === '3 swing points' && l.kind === 'resistance');
    expect(res.price).toBeGreaterThan(109.5);
    expect(res.price).toBeLessThan(111);
    expect(levels.some((l) => l.kind === 'support' && l.touches >= 2)).toBe(true);
    expect(levels.filter((l) => l.why === 'round number').map((l) => l.price)).toEqual([110, 100]);
  });

  it('computes the indicators', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
    expect(sma(closes, 20)).toBe(149.5);
    expect(sma(closes, 200)).toBe(null);
    expect(rsi(closes)).toBe(100);
    expect(rsi([...closes].reverse())).toBe(0);
    expect(macd(closes).macd).toBeGreaterThan(0);
    const bars = closes.map((c, i) => ({ time: i, open: c - 1, high: c + 1, low: c - 2, close: c }));
    expect(atr(bars)).toBe(3);
    const read = readChart(bars);
    expect(read.aboveAverages).toEqual(['sma20', 'sma50', 'ema9', 'ema20']);
    expect(readChart(bars.slice(0, 10))).toBe(null);
  });

  it('marks a first close through a 20/20 pivot and says whether volume came with it', () => {
    // A high of 110 at bar 25, quiet bars after it, then a close at 112.
    const flat = Array.from({ length: 60 }, (_, i) => ({ time: i, open: 100, high: i === 25 ? 110 : 101, low: 99, close: 100, volume: 10 }));
    expect(pivotBreak(flat)).toBe(null);
    const broke = [...flat, { time: 60, open: 100, high: 113, low: 100, close: 112, volume: 30 }];
    expect(pivotBreak(broke)).toEqual({ side: 'up', level: 110, relVolume: 3, onVolume: true });
    expect(readChart(broke).pivotBreak.onVolume).toBe(true);
    // The bar after is a second close above the level, not a break; without volume the break is marked as quiet.
    expect(pivotBreak([...broke, { time: 61, open: 112, high: 114, low: 111, close: 113, volume: 30 }])).toBe(null);
    expect(pivotBreak([...flat, { time: 60, open: 100, high: 113, low: 100, close: 112 }]).onVolume).toBe(false);
  });

  it('sizes a position so the stop costs the stated share of the account', () => {
    // The worked example of the course this follows: $10,000, 2%, a $2,609 stop on Bitcoin.
    const s = positionSize({ account: 10000, riskPct: 2, entry: 64000, stop: 61391 });
    expect(s.riskMoney).toBe(200);
    expect(s.units).toBeCloseTo(0.0767, 4);
    expect(s.accountShare).toBeCloseTo(0.49, 2);
    expect(s.side).toBe('long');
    expect(positionSize({ account: 10000, riskPct: 0.5, entry: 3600, stop: 3610, contract: 100 }).lots).toBeCloseTo(0.05, 6);
    expect(positionSize({ account: 10000, riskPct: 2, entry: 100, stop: 100 })).toBe(null);
  });
});
