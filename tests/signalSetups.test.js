import { describe, expect, it } from 'vitest';
import { divergenceSignals, entrySeries, insideBarSignals, londonSignals, trendEntry } from '../src/data/rules.js';

// A seeded random walk of `step`-second bars, so every run sees the same bars.
function walk(n, step, seed = 7) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    p += (rnd() - 0.5) * 0.8;
    return { time: 1_700_000_000 + i * step, open: o, high: Math.max(o, p) + rnd() * 0.3, low: Math.min(o, p) - rnd() * 0.3, close: p };
  });
}

const CASES = [
  ['divergence', divergenceSignals, 3600],
  ['london', londonSignals, 900],
  ['insidebar', insideBarSignals, 3600],
];

describe.each(CASES)('%s signals', (setup, fn, step) => {
  const bars = walk(2000, step);
  const full = fn(bars);
  const hits = full.map((s, i) => [s, i]).filter(([s]) => s);

  it('fires on a random walk, both ways', () => {
    expect(hits.length).toBeGreaterThan(5);
    expect(new Set(hits.map(([s]) => s.side))).toEqual(new Set(['BUY', 'SELL']));
  });

  it('never reads a later bar: a signal on bar i is the same with the bars after it cut off', () => {
    for (let i = 30; i < bars.length; i += 7) expect(fn(bars.slice(0, i + 1))[i]).toEqual(full[i]);
  });

  it('is what a book of that setup trades', () => {
    const book = { pair: 'EUR/USD', setup };
    const series = entrySeries(book, bars);
    for (const [s, i] of hits) {
      expect(s.risk).toBeGreaterThan(0);
      expect(trendEntry(book, bars, i, series)).toEqual({ side: s.side, risk: s.risk, kind: setup });
    }
  });
});

describe('london signals', () => {
  it('trade only 07:00–10:00 UTC, once a day, and never on 4H bars', () => {
    const bars = walk(4000, 900);
    const days = new Set();
    londonSignals(bars).forEach((s, i) => {
      if (!s) return;
      const h = new Date(bars[i].time * 1000).getUTCHours();
      expect(h >= 7 && h < 10).toBe(true);
      const d = Math.floor(bars[i].time / 86_400);
      expect(days.has(d)).toBe(false);
      days.add(d);
    });
    expect(londonSignals(walk(1000, 4 * 3600)).some(Boolean)).toBe(false);
  });
});
