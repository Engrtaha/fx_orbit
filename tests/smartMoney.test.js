import { describe, expect, it } from 'vitest';
import { entrySeries, smcSignals, trendEntry } from '../src/data/rules.js';

// A seeded random walk, so every run sees the same bars.
function walk(n, seed = 7) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    p += (rnd() - 0.5) * 0.8;
    return { time: 1_700_000_000 + i * 3600, open: o, high: Math.max(o, p) + rnd() * 0.3, low: Math.min(o, p) - rnd() * 0.3, close: p };
  });
}

describe('smc signals', () => {
  const fn = smcSignals;
  const bars = walk(1500);
  const full = fn(bars);

  it('fires on a random walk, both ways', () => {
    const sides = new Set(full.filter(Boolean).map((s) => s.side));
    expect(full.filter(Boolean).length).toBeGreaterThan(5);
    expect(sides).toEqual(new Set(['BUY', 'SELL']));
  });

  it('never reads a later bar: a signal on bar i is the same with the bars after it cut off', () => {
    for (let i = 30; i < bars.length; i += 7) expect(fn(bars.slice(0, i + 1))[i]).toEqual(full[i]);
  });

  it('puts the stop on the losing side of the close', () => {
    full.forEach((s, i) => {
      if (!s) return;
      if (s.side === 'BUY') expect(s.stop).toBeLessThanOrEqual(bars[i].close);
      else expect(s.stop).toBeGreaterThanOrEqual(bars[i].close);
    });
  });

  it('is what an smc book trades, with the stop past the sweep', () => {
    const book = { pair: 'XAU/USD', setup: 'smc' };
    const series = entrySeries(book, bars);
    const hits = full.map((s, i) => [s, i]).filter(([s]) => s);
    for (const [s, i] of hits) {
      const e = trendEntry(book, bars, i, series);
      expect(e?.side).toBe(s.side);
      expect(e.kind).toBe('smc');
      expect(e.risk).toBeGreaterThanOrEqual(Math.abs(bars[i].close - s.stop));
    }
  });
});
