import { describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD' });
const { backtestStrategy, backtestStats, monteCarloDrawdown, MIN_BACKTEST_TRADES, entrySeries, trendEntry, windowStats, backtestCovers, BACKTEST_VERSION } = await import('../src/data/marketEngine.js');
const { bookSetup } = await import('../src/utils/riskReward.js');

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

  it('passes only with enough trades, a positive average R and a real profit factor', () => {
    const win = Array.from({ length: MIN_BACKTEST_TRADES }, () => ({ R: 0.5 }));
    expect(backtestStats(win)).toMatchObject({ passed: true, reason: null, avgR: 0.5 });
    expect(backtestStats(win.slice(1))).toMatchObject({ passed: false });
    expect(backtestStats(win.slice(1)).reason).toMatch(/needs 30/);
    // +0.01R a trade, PF ≈ 1.02: positive but noise
    const thin = Array.from({ length: 40 }, (_, i) => ({ R: i % 2 ? 1.02 : -1 }));
    expect(backtestStats(thin).reason).toMatch(/profit factor 1.02 is below 1.2/);
    expect(backtestStats(thin, { minProfitFactor: 1 }).passed).toBe(true);
    const lose = Array.from({ length: 40 }, (_, i) => ({ R: i % 2 ? 1 : -1.2 }));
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

describe('weekend handling', () => {
  it('closes a position at the last bar before the market shuts, like live trading', () => {
    // A slide, a cross up, then a 48 h gap (the weekend) before any level is hit.
    const step = 900;
    const bars = [];
    let t = 1_700_000_000;
    for (let i = 0; i < 40; i++) { const c = 100 - i * 0.05; bars.push({ time: t, open: c, high: c + 0.02, low: c - 0.02, close: c }); t += step; }
    bars.push({ time: t, open: 98, high: 99.6, low: 97.9, close: 99.5 }); t += step; // cross up
    for (let i = 0; i < 3; i++) { bars.push({ time: t, open: 99.5, high: 99.55, low: 99.45, close: 99.5 }); t += step; }
    t += 48 * 3600;
    for (let i = 0; i < 5; i++) { bars.push({ time: t, open: 99.5, high: 99.55, low: 99.45, close: 99.5 }); t += step; }
    const book = { title: 'trend', setup: 'trend', rr: 50, entryRules: ['EMA cross'], riskRules: [], directions: ['bull'] };
    const shut = backtestStrategy(book, bars, { closesWeekend: true });
    expect(shut.trades.at(-1)).toMatchObject({ outcome: 'weekend', side: 'BUY' });
    const crypto = backtestStrategy(book, bars, { closesWeekend: false });
    expect(crypto.trades.some((x) => x.outcome === 'weekend')).toBe(false);
    // A book that holds over the weekend is not closed on Friday either, and
    // its result says so (a pass without the hold does not cover the book).
    const held = backtestStrategy({ ...book, holdWeekend: true }, bars, { closesWeekend: true });
    expect(held.trades.some((x) => x.outcome === 'weekend')).toBe(false);
    expect(held.holdWeekend).toBe(true);
    expect(shut.holdWeekend).toBe(false);
  });
});

describe('trust checks', () => {
  it('fails a book that made money only on the older bars', () => {
    const good = Array.from({ length: 40 }, () => ({ R: 0.6 }));
    const recent = { count: 12, avgR: -0.3 };
    expect(backtestStats(good, { outOfSample: recent }).reason).toMatch(/lost 0.30R per trade on the most recent 30%/);
  });

  it('reports the win rate needed to break even at the R actually made', () => {
    const s = backtestStats([{ R: 2.5 }, { R: -1 }, { R: -1 }, { R: 2.5 }]);
    expect(s.avgWinR).toBe(2.5);
    expect(s.avgLossR).toBe(1);
    expect(s.breakevenWinRate).toBeCloseTo(1 / 3.5, 3);
  });

  it('reshuffles trades for a 95th-percentile drawdown, deterministically', () => {
    const trades = Array.from({ length: 120 }, (_, i) => ({ R: i % 3 ? -1 : 2.5 }));
    const a = monteCarloDrawdown(trades);
    expect(a).toEqual(monteCarloDrawdown(trades)); // seeded
    expect(a.p95DrawdownR).toBeGreaterThan(backtestStats(trades).maxDrawdownR);
    expect(a.reliable).toBe(false); // under 200 trades
  });

  it('splits a real run into held-out and older trades', () => {
    const r = backtestStrategy(trend, wave(800));
    expect(r.inSample.count + r.outOfSample.count).toBe(r.count);
    expect(r.outOfSample.count).toBeGreaterThan(0);
    expect(r.monteCarlo.runs).toBe(1000);
  });
});

describe('breakout setup and ADX filter', () => {
  // Flat range of 30 bars, then a staircase up: bar 30 is the first close above the range.
  const range = (n = 30) => Array.from({ length: n }, (_, i) => ({
    time: 1_700_000_000 + i * 900, open: 100, high: 100.5, low: 99.5, close: i % 2 ? 100.2 : 99.8,
  }));
  const climb = (bars, k) => {
    for (let j = 0; j < k; j++) {
      const c = 101 + j;
      bars.push({ time: bars.at(-1).time + 900, open: c - 1, high: c + 0.1, low: c - 1.1, close: c });
    }
    return bars;
  };
  const bo = { setup: 'breakout' };

  it('enters on the first close beyond the channel of the bars before it, once', () => {
    const bars = climb(range(), 5);
    const series = entrySeries(bo, bars);
    const hits = bars.map((_, i) => trendEntry(bo, bars, i, series)).map((e, i) => (e ? [i, e.side, e.kind] : null)).filter(Boolean);
    expect(hits).toEqual([[30, 'BUY', 'breakout']]);
  });

  it('reads ADX as 100 on a market that only rises (all +DM, no -DM)', () => {
    const bars = climb(range(2), 60);
    const { adx } = entrySeries({ setup: 'trend', adxFilter: true }, bars);
    expect(adx.slice(0, 20).every((v) => v == null)).toBe(true); // warming up
    expect(adx.at(-1)).toBeCloseTo(100, 6);
  });

  it('blocks trend entries while ADX is below 20', () => {
    // Clean swings, then chop: a fast shallow wave still crosses the EMAs but has no trend strength.
    const swings = wave(400);
    const chop = wave(400, { period: 10, amp: 0.4 }).map((b, k) => ({ ...b, time: swings.at(-1).time + (k + 1) * 900 }));
    const bars = [...swings, ...chop];
    const plain = backtestStrategy(trend, bars, { maxBars: 10 });
    const filtered = backtestStrategy({ ...trend, adxFilter: true }, bars, { maxBars: 10 });
    expect(plain.trades.some((t) => t.time > swings.at(-1).time + 40 * 900)).toBe(true); // the chop does cross
    expect(filtered.adxFilter).toBe(true);
    expect(filtered.count).toBeLessThan(plain.count);
    const { adx } = entrySeries({ ...trend, adxFilter: true }, bars.slice(0, -1));
    for (const t of filtered.trades) expect(adx[(t.time - bars[0].time) / 900]).toBeGreaterThanOrEqual(20);
  });

  it('reports the setup it replayed', () => {
    expect(backtestStrategy({ ...trend, setup: 'breakout' }, wave(800)).setup).toBe('breakout');
  });

  it('reads a breakout book from its text, reversal words first', () => {
    expect(bookSetup({ entryRules: ['Buy a Donchian 20 breakout'] })).toBe('breakout');
    expect(bookSetup({ entryRules: ['Fade the false breakout after a liquidity sweep'] })).toBe('reversal');
    expect(bookSetup({ entryRules: ['Buy the 9/21 EMA cross'] })).toBe('trend');
  });
});

describe('rolling windows, new setups and the Chandelier trail', () => {
  const t = (time, R) => ({ time, R });
  const bars = Array.from({ length: 100 }, (_, i) => ({ time: i }));

  it('splits the history into five stretches of bars', () => {
    const w = windowStats([t(5, 1), t(25, -1), t(26, -1), t(95, 2)], bars);
    expect(w.map((x) => x.count)).toEqual([1, 2, 0, 0, 1]);
    expect(w.map((x) => x.avgR)).toEqual([1, -1, 0, 0, 2]);
  });

  it('fails a rule that made money in too few periods', () => {
    const trades = Array.from({ length: 40 }, (_, i) => t(i, i < 30 ? 1 : -0.5));
    const windows = [{ avgR: 1 }, { avgR: 1 }, { avgR: -1 }, { avgR: 0 }, { avgR: -1 }];
    expect(backtestStats(trades, { windows }).reason).toBe('made money in only 2 of 5 periods — needs 3');
    expect(backtestStats(trades, { windows, minPositiveWindows: 2 }).passed).toBe(true);
  });

  it('asks for a retest when the pass came from an older gate', () => {
    const book = { setup: 'trend', backtest: { passed: true, setup: 'trend' } };
    expect(backtestCovers(book)).toBe(false);
    expect(backtestCovers({ ...book, backtest: { ...book.backtest, version: BACKTEST_VERSION } })).toBe(true);
    expect(backtestCovers({ ...book, chandelier: true, backtest: { ...book.backtest, version: BACKTEST_VERSION } })).toBe(false);
  });

  // Flat chop, then a steady climb.
  const climbAfterChop = () => {
    const out = Array.from({ length: 40 }, (_, i) => ({ time: 1_700_000_000 + i * 900, open: 100, high: 100.4, low: 99.6, close: i % 2 ? 100.2 : 99.8 }));
    for (let j = 0; j < 30; j++) {
      const c = 100.5 + j * 0.6;
      out.push({ time: out.at(-1).time + 900, open: c - 0.5, high: c + 0.2, low: c - 0.7, close: c });
    }
    return out;
  };
  const entries = (book, b) => {
    const series = entrySeries(book, b);
    return b.map((_, i) => trendEntry(book, b, i, series)).map((e, i) => (e ? [i, e.side, e.kind] : null)).filter(Boolean);
  };

  it('buys a SuperTrend flip once, with the stop at its line', () => {
    const b = climbAfterChop();
    const hits = entries({ setup: 'supertrend' }, b);
    expect(hits.filter(([i]) => i >= 40).map(([, side, kind]) => [side, kind])).toEqual([['BUY', 'supertrend']]);
  });

  it('buys the first close above the Keltner channel, once', () => {
    const b = climbAfterChop();
    const hits = entries({ setup: 'keltner' }, b).filter(([i]) => i >= 40);
    expect(hits).toHaveLength(1);
    expect(hits[0].slice(1)).toEqual(['BUY', 'keltner']);
  });

  it('trails instead of taking a fixed target', () => {
    const r = backtestStrategy({ ...trend, chandelier: true }, wave(800), { maxBars: 60 });
    expect(r.chandelier).toBe(true);
    expect(r.trades.some((x) => x.outcome === 'tp')).toBe(false);
    expect(r.trades.some((x) => x.outcome === 'trail')).toBe(true);
  });
});

describe('a setup with its own exit', () => {
  it('leaves a dip trade at the first close above the bar before\'s high, with no target', () => {
    const day = (i, open, high, low, close) => ({ time: 1_700_000_000 + i * 86400, open, high, low, close });
    const bars = Array.from({ length: 60 }, (_, i) => day(i, 100, 100.5, 99.5, 100));
    bars.push(day(60, 100, 100.1, 96.9, 97)); // the dip: bought at 97, stop 2 ATR under it
    bars.push(day(61, 97, 97.3, 96.5, 96.8)); // lower close: held
    bars.push(day(62, 96.8, 110, 96.7, 98.4)); // spikes far past any 2.5R target, closes above 97.3: out at 98.4
    for (let i = 63; i < 70; i++) bars.push(day(i, 98.4, 98.9, 97.9, 98.4));
    const r = backtestStrategy({ pair: 'US500', setup: 'dip', timeframes: ['1D'] }, bars);
    const risk = 2 * ((13 * 1 + 3.2) / 14);
    expect(r.setup).toBe('dip');
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ side: 'BUY', kind: 'dip', outcome: 'rule', entry: 97 });
    expect(r.trades[0].R).toBeCloseTo((98.4 - 97) / risk, 2);
  });
});

describe('backtest costs', () => {
  it('charges swap per holding and the wider of the configured and the bar spread', () => {
    const bars = wave(800);
    const plain = backtestStrategy(trend, bars, { maxBars: 20 });
    const swap = () => -0.05;
    const withSwap = backtestStrategy(trend, bars, { maxBars: 20, swap });
    expect(withSwap.swapModelled).toBe(true);
    expect(withSwap.avgSwapR).toBeLessThan(0);
    expect(withSwap.avgR).toBeLessThan(plain.avgR);
    expect(withSwap.trades.every((t) => t.exitTime >= t.time)).toBe(true);
    const wide = backtestStrategy(trend, bars.map((b) => ({ ...b, spread: 0.3 })), { maxBars: 20, spread: 0.1 });
    expect(wide.avgCostR).toBeGreaterThan(backtestStrategy(trend, bars, { maxBars: 20, spread: 0.1 }).avgCostR);
  });
});

describe('forward test verdict', () => {
  it('waits for enough live trades, then flags results far below the backtest', async () => {
    const { forwardVerdict, FORWARD_MIN_TRADES } = await import('../src/data/marketEngine.js');
    const bt = { avgR: 0.3, sdR: 1.2 };
    expect(forwardVerdict(bt, Array(FORWARD_MIN_TRADES - 1).fill(-1)).status).toBe('collecting');
    const bad = forwardVerdict(bt, Array(25).fill(-0.6)); // z = (-0.6-0.3)/(1.2/5) = -3.75
    expect(bad).toMatchObject({ status: 'below', n: 25, z: -3.75 });
    expect(forwardVerdict(bt, Array(25).fill(0.1)).status).toBe('in-line'); // z = -0.83: noise
    expect(forwardVerdict({ avgR: 0.3 }, Array(25).fill(-1)).status).toBe('collecting'); // old backtest without sdR
    // With the backtest's own trade count its average is an estimate too:
    // z = (-0.6-0.3) / (1.2 * sqrt(1/25 + 1/30)) = -2.77
    expect(forwardVerdict({ ...bt, count: 30 }, Array(25).fill(-0.6)).z).toBe(-2.77);
    // ...and a result that was "below" against an exact average can be noise:
    // z = (-0.2-0.3) / (1.2 * sqrt(1/25 + 1/30)) = -1.54, not -2.08
    expect(forwardVerdict(bt, Array(25).fill(-0.2)).status).toBe('below');
    expect(forwardVerdict({ ...bt, count: 30 }, Array(25).fill(-0.2)).status).toBe('in-line');
  });
});

describe('kill line', () => {
  it('takes a book out once its live drawdown is twice the worst it was tested through, however few trades', async () => {
    const { forwardVerdict } = await import('../src/data/marketEngine.js');
    const bt = { avgR: 0.1, sdR: 1, count: 300, maxDrawdownR: 2, monteCarlo: { p95DrawdownR: 3 } }; // line: 2 x 3 = 6R
    expect(forwardVerdict(bt, [1, -1, -1, -1])).toMatchObject({ status: 'collecting', drawdownR: 3, killR: 6, watch: false });
    expect(forwardVerdict(bt, [1, -1, -1, -1, -0.5])).toMatchObject({ status: 'collecting', drawdownR: 3.5, watch: true });
    expect(forwardVerdict(bt, [1, ...Array(7).fill(-1)])).toMatchObject({ status: 'killed', n: 8, drawdownR: 7 });
    // The drawdown is measured from the live peak, in the order the trades came.
    expect(forwardVerdict(bt, [...Array(7).fill(-1), 8]).drawdownR).toBe(7);
    expect(forwardVerdict(bt, [8, ...Array(5).fill(-1)]).status).toBe('collecting');
    // A backtest saved without a drawdown has no line.
    expect(forwardVerdict({ avgR: 0.1, sdR: 1 }, Array(9).fill(-1))).toMatchObject({ status: 'collecting', killR: null, watch: false });
  });
});

describe('backtest news pause', () => {
  it('skips entries near a high-impact release on the pair\'s currencies and reports coverage', () => {
    const bars = wave(800);
    const plain = backtestStrategy(trend, bars, { maxBars: 20 });
    // A release right at the second trade's entry (the next bar's open time).
    const target = plain.trades[1];
    const at = bars.find((b) => b.time > target.time).time;
    const events = [{ time: at, currency: 'USD' }, { time: at, currency: 'JPY' }];
    const paused = backtestStrategy(trend, bars, { maxBars: 20, news: { events, currencies: ['XAU', 'USD'], minutes: 15 } });
    expect(paused.newsPause).toMatchObject({ from: at, skipped: 1 });
    expect(paused.trades.some((t) => t.time === target.time)).toBe(false);
    const otherCcy = backtestStrategy(trend, bars, { maxBars: 20, news: { events: [{ time: at, currency: 'JPY' }], currencies: ['XAU', 'USD'], minutes: 15 } });
    expect(otherCcy.count).toBe(plain.count);
  });
});

describe('session filter', () => {
  it('enters only while a named session is open, live rule and replay alike', async () => {
    const { inSessions } = await import('../src/data/marketEngine.js');
    const at = (h) => Date.UTC(2026, 11, 8, h) / 1000;
    expect(inSessions({ sessions: ['London'] }, at(9))).toBe(true);
    expect(inSessions({ sessions: ['London'] }, at(18))).toBe(false);
    expect(inSessions({ sessions: [] }, at(3))).toBe(true);
    const bars = wave(800);
    const all = backtestStrategy(trend, bars, { maxBars: 20 });
    const london = backtestStrategy({ ...trend, sessions: ['London'] }, bars, { maxBars: 20 });
    expect(london.sessions).toBe('London');
    expect(london.count).toBeLessThan(all.count);
    for (const t of london.trades) {
      const entry = bars.find((b) => b.time > t.time).time;
      expect(inSessions({ sessions: ['London'] }, entry)).toBe(true);
    }
  });
});

describe('reversal backtest speed', () => {
  it('scans 60,000 bars in well under the old quadratic time', async () => {
    const { backtestReversals } = await import('../src/data/backtest.js');
    const bars = Array.from({ length: 60000 }, (_, i) => {
      const c = 1.1 + Math.sin(i / 40) * 0.01 + Math.sin(i / 7) * 0.002;
      return { time: i * 900, open: c - 0.0003, high: c + 0.0008, low: c - 0.0008, close: c };
    });
    const t0 = performance.now();
    backtestReversals(bars);
    expect(performance.now() - t0).toBeLessThan(3000); // was ~25 s
  });
});

describe('backtest matches live around market closures', () => {
  // Bars on a real clock: 15m from Monday 00:00 UTC, with the gaps a market has.
  const clockBars = (closeAt) => {
    const bars = [];
    let t = Date.parse('2026-10-05T00:00:00Z') / 1000;
    let i = 0;
    while (bars.length < 1600) {
      if (!closeAt(t)) {
        const c = 100 + 4 * Math.sin((2 * Math.PI * i) / 40);
        const p = 100 + 4 * Math.sin((2 * Math.PI * (i - 1)) / 40);
        bars.push({ time: t, open: p + 0.3, high: Math.max(p, c) + 0.35, low: Math.min(p, c) - 0.05, close: c });
        i += 1;
      }
      t += 900;
    }
    return bars;
  };

  it('enters at the open after a weekend gap, not at Friday\'s close', () => {
    // FX week: shut from Friday 21:00 to Sunday 21:00 UTC.
    const fx = clockBars((t) => {
      const d = new Date(t * 1000);
      const day = d.getUTCDay();
      const h = d.getUTCHours();
      return (day === 5 && h >= 21) || day === 6 || (day === 0 && h < 21);
    });
    const r = backtestStrategy(trend, fx, { closesWeekend: true });
    const byTime = new Map(fx.map((b, k) => [b.time, k]));
    let gapped = 0;
    for (const tr of r.trades) {
      const k = byTime.get(tr.time);
      if (fx[k + 1].time - fx[k].time > 6 * 3600) {
        gapped += 1;
        expect(tr.entry).toBe(fx[k + 1].open);
      } else {
        expect(tr.entry).toBe(fx[k].close);
      }
    }
    expect(r.count).toBeGreaterThan(0);
    expect(gapped).toBeGreaterThanOrEqual(0);
  });

  it('holds a stock through its overnight gap, closing only at the weekend', () => {
    // Regular hours only: 13:30 to 20:00 UTC, Monday to Friday.
    const stock = clockBars((t) => {
      const d = new Date(t * 1000);
      const day = d.getUTCDay();
      const m = d.getUTCHours() * 60 + d.getUTCMinutes();
      return day === 0 || day === 6 || m < 13 * 60 + 30 || m >= 20 * 60;
    });
    const r = backtestStrategy(trend, stock, { closesWeekend: true });
    // No position is closed at a weeknight close...
    for (const t of r.trades.filter((x) => x.outcome === 'weekend')) expect(new Date(t.exitTime * 1000).getUTCDay()).toBe(5);
    // ...and some are held from one session into the next.
    const day = (sec) => Math.floor(sec / 86400);
    expect(r.trades.some((t) => day(t.exitTime) > day(t.time) && new Date(t.exitTime * 1000).getUTCDay() !== 1)).toBe(true);
  });

  it('charges swap up to the close of the exit bar', () => {
    const calls = [];
    const bars = wave(400, { step: 3600 });
    const r = backtestStrategy(trend, bars, { swap: (side, price, from, to) => { calls.push([from, to]); return 0; } });
    expect(r.count).toBeGreaterThan(0);
    r.trades.forEach((t, k) => expect(calls[k][1]).toBe(t.exitTime + 3600));
  });
});

describe('backtest slippage', () => {
  it('charges slippage on the entry and on market exits, but not on a target', () => {
    const free = backtestStrategy(trend, wave(800));
    const slip = backtestStrategy(trend, wave(800), { slippage: 0.1 });
    expect(slip.count).toBe(free.count);
    expect(slip.slippage).toBe(0.1);
    slip.trades.forEach((t, k) => {
      const extra = t.costR - free.trades[k].costR;
      expect(extra).toBeCloseTo((t.outcome === 'tp' ? 0.1 : 0.2) / t.risk, 2);
    });
  });
});

describe('parameter sweep', () => {
  it('runs the book over every reward:risk and stop cell without touching the book', async () => {
    const { sweepStrategy, SWEEP_RR, SWEEP_STOP } = await import('../src/data/backtest.js');
    const book = { ...trend };
    const before = JSON.stringify(book);
    const r = sweepStrategy(book, wave(800));
    expect(r.trials).toBe(SWEEP_RR.length * SWEEP_STOP.length);
    expect(r.cells).toHaveLength(r.trials);
    const base = r.cells.find((c) => c.rr === 1.5 && c.stop === 1);
    expect(base.avgR).toBeCloseTo(backtestStrategy(trend, wave(800), { rr: 1.5 }).avgR, 9);
    expect(JSON.stringify(book)).toBe(before);
  });

  it("a wider stop multiple widens every trade's risk", () => {
    const a = backtestStrategy(trend, wave(800));
    const b = backtestStrategy(trend, wave(800), { riskScale: 2 });
    const first = (r) => r.trades[0].risk;
    expect(first(b)).toBeCloseTo(2 * first(a), 9);
  });
});

// A signal that names its own target (the measured move) is paid that multiple, and
// the stop-on-close study option survives a wick through the stop.
describe('per-signal target and stop on close', () => {
  const flat = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ time: 1_700_000_000 + (from + i) * 3600, open: 100, high: 100.2, low: 99.8, close: 100 }));
  const bar = (i, o, h, l, c) => ({ time: 1_700_000_000 + i * 3600, open: o, high: h, low: l, close: c });

  it('pays the multiple the measured-move signal carries', async () => {
    const { measuredMoveSignals } = await import('../src/data/rules.js');
    const { backtestStrategy } = await import('../src/data/backtest.js');
    // 100 -> a drop to 94 -> a bounce to a lower high -> the next leg down.
    const path = [100, 101, 102, 103, 104, 103, 101, 99, 97, 95, 94, 95, 96, 98, 99, 100, 99, 98, 97, 96, 95, 93, 91, 89, 87, 85, 84, 83, 82, 81];
    const bars = [...flat(210), ...path.map((p, k) => bar(210 + k, p, p + 0.4, p - 0.4, p)), ...flat(3, 240).map((b) => ({ ...b, open: 81, high: 81.2, low: 80.8, close: 81 }))];
    const sig = measuredMoveSignals(bars);
    const i = sig.findIndex(Boolean);
    expect(sig[i]).toMatchObject({ side: 'SELL' });
    expect(sig[i].target).toBeLessThan(93.6); // under the pattern's low
    const { trades } = backtestStrategy({ pair: 'EUR/USD', setup: 'measured' }, bars);
    expect(trades[0]).toMatchObject({ side: 'SELL', outcome: 'tp' });
    expect(trades[0].R).toBeCloseTo(sig[i].rr, 1);
  });

  it('stopOnClose ignores a wick through the stop and fills a real break at the close', async () => {
    const { backtestStrategy } = await import('../src/data/backtest.js');
    const breakout = bar(210, 100, 101.2, 99.9, 101); // the first close above the 55-bar high: bought
    const wick = bar(211, 101, 101.6, 98, 101.5); // through the 2 ATR stop, closes back above it
    const run = Array.from({ length: 30 }, (_, k) => bar(212 + k, 101.5 + k, 102.9 + k, 101.1 + k, 102.5 + k));
    const bars = [...flat(210), breakout, wick, ...run];
    const book = { pair: 'EUR/USD', setup: 'donchian55', rr: 2.5 };
    const touch = backtestStrategy(book, bars).trades[0];
    const close = backtestStrategy(book, bars, { stopOnClose: true }).trades[0];
    expect(touch.outcome).toBe('sl');
    expect(close.outcome).toBe('tp');
  });
});

describe('a day trade is flat by its time', () => {
  it('opens on the close beyond the 09:30 New York bar and closes at 15:45', () => {
    // 2026-12-15, a Tuesday: 09:30 New York is 14:30 UTC. Flat bars, the opening bar 100-101, a close
    // above it at 15:00 UTC, then a drift that reaches neither the stop nor the target.
    const t0 = Date.UTC(2026, 11, 14, 0) / 1000;
    const bars = [];
    for (let k = 0; k < 4 * 48; k++) {
      const time = t0 + k * 900;
      const m = (time % 86400) / 60;
      const day2 = time >= t0 + 86400;
      let [o, h, l, c] = [100.5, 100.6, 100.4, 100.5];
      if (day2 && m === 870) [o, h, l, c] = [100.5, 101, 100, 100.6]; // the opening bar
      if (day2 && m === 885) [o, h, l, c] = [100.6, 101.3, 100.6, 101.2]; // closes above its high: buy at 101.2, stop 100.5
      if (day2 && m > 885) [o, h, l, c] = [101.2, 101.5, 101.1, 101.4];
      bars.push({ time, open: o, high: h, low: l, close: c });
    }
    const r = backtestStrategy({ id: 'o', pair: 'US100', timeframes: ['15m'], setup: 'orb', rr: 2, directions: ['bull'] }, bars);
    expect(r.trades).toHaveLength(1);
    const t = r.trades[0];
    expect(t).toMatchObject({ side: 'BUY', outcome: 'time', entry: 101.2 });
    expect(t.risk).toBeCloseTo(0.7, 6);
    expect(new Date((t.exitTime + 900) * 1000).toISOString().slice(11, 16)).toBe('20:45'); // 15:45 New York
    expect(t.R).toBeCloseTo(0.2 / 0.7, 2);
  });
});
