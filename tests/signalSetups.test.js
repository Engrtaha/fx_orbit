import { describe, expect, it } from 'vitest';
import {
  dipSignals, donchian55Signals, emaPullSignals, entrySeries, insideBarSignals, macdSignals, measuredMoveSignals, orbSignals, playbookFor, setupExit, squeezeSignals, studyNote, trendEntry,
} from '../src/data/rules.js';
import { RESEARCHED, normalizeStrategy } from '../src/data/strategyBook.js';
import { SETUPS } from '../src/utils/riskReward.js';
import { abcdSignals, candleShapes, flagSignals, flagTopSignals, flatTopSignals } from '../src/utils/pricePatterns.js';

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
  ['measured', measuredMoveSignals, 3600],
  ['flag', flagSignals, 3600],
  ['flattop', flatTopSignals, 3600, 6000], // a rare pattern: a longer walk
  ['abcd', abcdSignals, 3600],
  ['orb', orbSignals, 900, 6000], // 15-minute bars: about a trigger a day
  ['flagtop', flagTopSignals, 3600, 40000], // rare: the top is seldom as far as the stop once the bar has closed
];

describe.each(CASES)('%s signals', (setup, fn, step, n = 2000) => {
  const bars = walk(n, step);
  const full = fn(bars);
  const hits = full.map((s, i) => [s, i]).filter(([s]) => s);

  it('fires on a random walk, both ways', () => {
    expect(hits.length).toBeGreaterThan(5);
    expect(new Set(hits.map(([s]) => s.side))).toEqual(new Set(['BUY', 'SELL']));
  });

  it('never reads a later bar: a signal on bar i is the same with the bars after it cut off', () => {
    // Every signal bar, and a sample of the rest (every 7th bar on the usual 2,000-bar walk).
    const every = bars.length > 2100 ? Math.ceil(bars.length / 100) : 7;
    for (const [, i] of hits) expect(fn(bars.slice(0, i + 1))[i]).toEqual(full[i]);
    for (let i = 30; i < bars.length; i += every) expect(fn(bars.slice(0, i + 1))[i]).toEqual(full[i]);
  });

  it('is what a book of that setup trades', () => {
    const book = { pair: 'EUR/USD', setup };
    const series = entrySeries(book, bars);
    for (const [s, i] of hits) {
      expect(s.risk).toBeGreaterThan(0);
      expect(trendEntry(book, bars, i, series)).toEqual({ side: s.side, risk: s.risk, kind: setup, ...(s.rr ? { rr: s.rr } : {}), ...(s.flatAt ? { flatAt: s.flatAt } : {}) });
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

describe('candle shapes', () => {
  const flat = (i, close = 100) => ({ time: i * 3600, open: close, high: close + 0.5, low: close - 0.5, close });
  it('names a gravestone doji and a topping tail only after a rise', () => {
    const bars = Array.from({ length: 30 }, (_, i) => flat(i));
    for (let k = 0; k < 11; k++) bars.push({ time: (30 + k) * 3600, open: 100 + k, high: 101.2 + k, low: 99.9 + k, close: 101 + k });
    const up = bars.at(-1).close;
    const doji = { time: 41 * 3600, open: up, high: up + 1.5, low: up - 0.05, close: up + 0.02 };
    const star = { time: 41 * 3600, open: up + 0.1, high: up + 1.5, low: up, close: up + 0.5 };
    expect(candleShapes([...bars, doji]).find((x) => x.index === 41 && x.name === 'gravestone')).toMatchObject({ up: false });
    expect(candleShapes([...bars, star]).find((x) => x.index === 41 && x.name === 'star')).toMatchObject({ up: false });
    expect(candleShapes([...bars.slice(0, 30), { ...doji, time: 30 * 3600, open: 100, high: 101.5, low: 99.95, close: 100.02 }]).filter((x) => x.index === 30 && x.name !== 'doubletop')).toEqual([]);
  });
  it('reads only the bars up to each one', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let c = 100; const bars = Array.from({ length: 600 }, (_, i) => { const o = c; c += (rnd() - 0.5) * 2; const h = Math.max(o, c) + rnd(); const l = Math.min(o, c) - rnd(); return { time: i * 3600, open: o, high: h, low: l, close: c }; });
    const full = candleShapes(bars);
    expect(full.length).toBeGreaterThan(10);
    expect(candleShapes(bars.slice(0, 400))).toEqual(full.filter((x) => x.index < 400));
  });
});
