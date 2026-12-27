import { describe, it, expect } from 'vitest';
import { pdArrays, sessionLevels } from '../src/utils/ictRead';

// 15-minute bars from Monday 2026-01-12 00:00 New York (05:00 UTC, winter) for two days; price = minutes / 100.
const T0 = Date.UTC(2026, 0, 12, 5) / 1000;
const quarter = (n, price = (i) => 100 + i * 0.01) => Array.from({ length: n }, (_, i) => {
  const p = price(i);
  return { time: T0 + i * 900, open: p, high: p + 0.02, low: p - 0.02, close: p + 0.005 };
});

describe('sessionLevels', () => {
  it('finds the opens, Asia, London and the window on the New York clock', () => {
    // 96 bars of Monday, then Tuesday up to the bar that closes at 09:45.
    const bars = quarter(96 + 39);
    const s = sessionLevels(bars);
    expect(s.newYorkTime).toBe('09:45');
    expect(s.weekday).toBe('Tuesday');
    expect(s.opens.trueDayOpen).toBeCloseTo(100 + 96 * 0.01, 6); // Tuesday 00:00
    expect(s.opens['08:30']).toBeCloseTo(100 + (96 + 34) * 0.01, 6);
    expect(s.opens['09:30']).toBeCloseTo(100 + (96 + 38) * 0.01, 6);
    expect(s.asiaRange.low).toBeCloseTo(100 + 80 * 0.01 - 0.02, 6); // Monday 20:00
    expect(s.londonRange.high).toBeCloseTo(100 + (96 + 19) * 0.01 + 0.02, 6); // the bar from 04:45
    expect(s.previousDay.low).toBeCloseTo(100 - 0.02, 6);
    expect(s.side).toMatch(/above every open/); // a steady rise is above each open
    expect(s.londonTook).toMatch(/Asia's high/);
    expect(s.window.join(' ')).toMatch(/Equity open/);
    expect(s.macro).toBeNull();
    expect(sessionLevels(quarter(96 + 40)).macro).toBe('M2'); // closes at 10:00
  });
  it('needs intraday bars', () => {
    expect(sessionLevels(Array.from({ length: 200 }, (_, i) => ({ time: i * 3600, open: 1, high: 2, low: 0.5, close: 1.5 })))).toBeNull();
  });
});

describe('pdArrays', () => {
  const flat = (i, p) => ({ time: i * 3600, open: p, high: p + 0.5, low: p - 0.5, close: p + 0.1 });
  it('marks a fair value gap, then reads it as inverted once a bar closes through it', () => {
    const bars = Array.from({ length: 60 }, (_, i) => flat(i, 100));
    bars.push({ time: 60 * 3600, open: 100.1, high: 104, low: 100, close: 103.9 }); // displacement
    bars.push(flat(61, 105)); // low 104.5 above the high (100.5) two bars back
    const open = pdArrays(bars).fairValueGaps.find((g) => g.kind === 'bullish FVG');
    expect(open).toMatchObject({ top: 104.5, bottom: 100.5, middle: 102.5 });
    bars.push({ time: 62 * 3600, open: 105, high: 105.2, low: 99.5, close: 99.8 }); // closes under the gap
    expect(pdArrays(bars).fairValueGaps.some((g) => /inverted FVG \(now resistance\)/.test(g.kind) && g.bottom === 100.5)).toBe(true);
  });
  it('finds the order block behind a displacement and the fresh A level above the price', () => {
    const bars = Array.from({ length: 50 }, (_, i) => flat(i, 100));
    bars.push({ time: 50 * 3600, open: 100.3, high: 100.4, low: 99.4, close: 99.6 }); // the last down candle
    bars.push({ time: 51 * 3600, open: 99.6, high: 106, low: 99.5, close: 105.8 }); // long body through the 20-bar high
    bars.push({ time: 52 * 3600, open: 105.8, high: 108.2, low: 105.7, close: 108 }); // green
    bars.push({ time: 53 * 3600, open: 108, high: 108.1, low: 106.5, close: 106.8 }); // red: an A level at 108
    bars.push({ time: 54 * 3600, open: 106.8, high: 107, low: 106.4, close: 106.6 });
    const read = pdArrays(bars);
    expect(read.orderBlocks[0]).toMatchObject({ kind: 'bullish order block', high: 100.4, low: 99.4 });
    expect(read.snrLevels.some((l) => l.kind === 'A level (resistance)' && l.price === 108)).toBe(true);
  });
});
