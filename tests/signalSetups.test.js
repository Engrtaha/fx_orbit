import { describe, expect, it } from 'vitest';
import {
  dipSignals, donchian55Signals, emaPullSignals, entrySeries, insideBarSignals, macdSignals, playbookFor, setupExit, squeezeSignals, studyNote, trendEntry,
} from '../src/data/rules.js';
import { RESEARCHED, normalizeStrategy } from '../src/data/strategyBook.js';
import { SETUPS } from '../src/utils/riskReward.js';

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
  ['insidebar', insideBarSignals, 3600],
  ['donchian55', donchian55Signals, 86400],
  ['emapull', emaPullSignals, 3600],
  ['macd', macdSignals, 14400],
  ['squeeze', squeezeSignals, 86400],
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

describe('dip signals', () => {
  // 60 quiet days (range 1), then a day that falls 3 and closes at its low.
  const quiet = Array.from({ length: 60 }, (_, i) => ({ time: 1_700_000_000 + i * 86400, open: 100, high: 100.5, low: 99.5, close: 100 }));
  const fall = { time: quiet.at(-1).time + 86400, open: 100, high: 100.1, low: 96.9, close: 97 };

  it('buys a close far under the 10-day high and low in its own bar, stop 2 ATR', () => {
    const sig = dipSignals([...quiet, fall]);
    expect(sig.filter(Boolean)).toHaveLength(1);
    expect(sig[60].side).toBe('BUY');
    expect(sig[60].risk).toBeCloseTo(2 * ((13 * 1 + 3.2) / 14), 6);
    // The same fall closing back in the top of its bar is not a dip to buy.
    expect(dipSignals([...quiet, { ...fall, close: 99.5 }])[60]).toBeNull();
  });

  it('is long only, never reads a later bar, and is what a dip book trades', () => {
    const bars = walk(3000, 86400, 11);
    const full = dipSignals(bars);
    const hits = full.map((s, i) => [s, i]).filter(([s]) => s);
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.every(([s]) => s.side === 'BUY')).toBe(true);
    for (let i = 30; i < bars.length; i += 7) expect(dipSignals(bars.slice(0, i + 1))[i]).toEqual(full[i]);
    const book = { pair: 'US500', setup: 'dip' };
    const series = entrySeries(book, bars);
    for (const [s, i] of hits) expect(trendEntry(book, bars, i, series)).toEqual({ side: 'BUY', risk: s.risk, kind: 'dip' });
  });

  it('leaves on the first close above the bar before\'s high; other setups have no exit of their own', () => {
    const exit = setupExit({ setup: 'dip' });
    const bars = [{ high: 10, close: 9 }, { high: 9.5, close: 9.4 }, { high: 10.2, close: 9.6 }];
    expect([1, 2].map((j) => exit(bars, j))).toEqual([false, true]);
    expect(setupExit({ setup: 'donchian55' })).toBeNull();
  });
});

describe('researched strategies', () => {
  it('each becomes a book of its setup that trades the way its rule says, on one timeframe', () => {
    expect(new Set(RESEARCHED.map((r) => r.id)).size).toBe(RESEARCHED.length);
    for (const r of RESEARCHED) {
      const book = normalizeStrategy({ ...r.book, id: r.id });
      const rule = r.book.entryRules[0];
      const way = /^Long only/.test(rule) ? ['bull'] : /^Short only/.test(rule) ? ['bear'] : /^Long and short/.test(rule) ? ['bull', 'bear'] : null;
      expect(way, r.id).not.toBeNull();
      expect(book.directions, r.id).toEqual(way);
      expect(SETUPS).toContain(book.setup);
      expect(book).toMatchObject({ id: r.id, origin: 'research', setup: r.book.setup, timeframes: r.book.timeframes, armed: false, backtest: null });
      // A trailing book and a setup with its own exit have no target.
      const noTarget = book.chandelier || !!setupExit(book);
      expect(noTarget ? book.rr : book.rr > 0, r.id).toBe(noTarget ? null : true);
    }
  });
});

describe('the playbook', () => {
  it('names a rule only where the study supports one', () => {
    expect(playbookFor('XAU/USD', '1D').book).toMatchObject({ setup: 'donchian55', directions: ['bull'] });
    expect(playbookFor('XAU/USD', '4H')).toBeNull();
    expect(playbookFor('EUR/USD', '1D')).toBeNull();
    expect(studyNote('BTC/USD', '1D')).toContain('Tested rule for BTC/USD on 1D');
    expect(studyNote('BTC/USD', '1H')).toContain('The one that does is on 1D');
    expect(studyNote('EUR/USD', '1H')).toContain('No rule tested has an edge on EUR/USD');
  });
});
