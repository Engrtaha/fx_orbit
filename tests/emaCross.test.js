import { describe, expect, it } from 'vitest';
import { emaCross, emaSettings, validEma } from '../src/utils/emaCross.js';

const bars = (closes) => closes.map((close, i) => ({ time: i * 60, close }));

describe('EMA cross', () => {
  it('starts each line once its length is in, and follows the EMA formula', () => {
    const r = emaCross(bars([1, 2, 3, 4]), 1, 3);
    expect(r.fast.map((p) => p.value)).toEqual([1, 2, 3, 4]); // length 1 is the close itself
    expect(r.slow).toEqual([{ time: 120, value: 2.25 }, { time: 180, value: 3.125 }]); // k = 1/2: 1, 1.5, 2.25, 3.125
    expect(r.up).toBe(true);
  });

  it('marks crosses on closed bars only, and reads the trend now', () => {
    const r = emaCross(bars([10, 10, 10, 12, 13, 14, 6, 5, 4, 20]), 1, 3);
    expect(r.crosses).toEqual([{ time: 180, price: 12, up: true }, { time: 360, price: 6, up: false }]); // not the last, forming bar
    expect(r.up).toBe(true); // which the trend does read
  });

  it('is quiet with too few bars', () => {
    expect(emaCross([], 9, 26)).toEqual({ fast: [], slow: [], crosses: [], up: null });
    expect(emaCross(bars([1, 2, 3]), 2, 26)).toMatchObject({ slow: [], crosses: [], up: null });
  });

  it('keeps sensible saved lengths and falls back to 9 / 26', () => {
    expect(emaSettings({})).toEqual({ on: true, short: 9, long: 26 });
    expect(emaSettings({ emaCross: false, emaShort: 12, emaLong: 50 })).toEqual({ on: false, short: 12, long: 50 });
    for (const [s, l] of [[26, 9], [9, 9], [0, 26], [9, 201], [9.5, 26], [NaN, 26]]) {
      expect(validEma(s, l)).toBe(false);
      expect(emaSettings({ emaShort: s, emaLong: l })).toMatchObject({ short: 9, long: 26 });
    }
  });
});
