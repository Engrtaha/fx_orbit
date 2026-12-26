// The nineteenth study's setups: the gold Friday trade (VIX band), noise-area
// momentum and the weak-close reversal.
import { describe, expect, it } from 'vitest';
import { entrySeries, fridaySignals, noiseSignals, nyMinute, setupExit, trendEntry, weakCloseSignals } from '../src/data/rules.js';
import { backtestStrategy } from '../src/data/backtest.js';
import { setVolCurve } from '../src/data/volCurve.js';
import { savedVolCurve, volRows } from '../server/vol.js';

// A seeded random walk of `step`-second bars from `t0`.
function walk(n, step, t0, seed = 7) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    p += (rnd() - 0.5) * 0.8;
    return { time: t0 + i * step, open: o, high: Math.max(o, p) + rnd() * 0.3, low: Math.min(o, p) - rnd() * 0.3, close: p };
  });
}
const sessionDay = (b) => new Date((b.time + 21600) * 1000);
const isoDay = (b) => sessionDay(b).toISOString().slice(0, 10);
const hits = (sig) => sig.map((s, i) => [s, i]).filter(([s]) => s);

describe('the Friday trade', () => {
  // Daily bars stamped 22:00 UTC the evening before, as the gold feed stamps them.
  const bars = walk(400, 86400, Date.UTC(2024, 0, 1, 22) / 1000);
  const band = (ratio) => setVolCurve(bars.map((b) => [isoDay(b), ratio]));

  it('buys every Thursday close while VIX is 0.91 to 1.00 of VIX3M, stop 2 ATR, out before Friday\'s close', () => {
    band(0.95);
    const found = hits(fridaySignals(bars));
    expect(found.length).toBeGreaterThan(50);
    for (const [s, i] of found) {
      expect(sessionDay(bars[i]).getUTCDay()).toBe(4);
      expect(s.side).toBe('BUY');
      expect(s.risk).toBeGreaterThan(0);
      expect(s.flatAt).toBe(bars[i].time + 2 * 86400 - 3900);
      expect(fridaySignals(bars.slice(0, i + 1))[i]).toEqual(s); // no later bar read
    }
  });

  it('stays out when the ratio is outside the band, unknown, or the bars are not daily', () => {
    band(0.85);
    expect(hits(fridaySignals(bars))).toHaveLength(0);
    band(1.02);
    expect(hits(fridaySignals(bars))).toHaveLength(0);
    band(undefined);
    expect(hits(fridaySignals(bars))).toHaveLength(0);
    const hourly = walk(400, 3600, bars[0].time);
    setVolCurve(hourly.map((b) => [isoDay(b), 0.95]));
    expect(hits(fridaySignals(hourly))).toHaveLength(0);
  });

  it('is closed at the next bar\'s close in the backtest', () => {
    band(0.95);
    const r = backtestStrategy({ id: 'f', pair: 'XAU/USD', timeframes: ['1D'], setup: 'friday', directions: ['bull'] }, bars);
    expect(r.trades.length).toBeGreaterThan(40);
    for (const t of r.trades) {
      expect(new Date((t.time + 21600) * 1000).getUTCDay()).toBe(4);
      if (t.outcome === 'time') expect(t.exitTime - t.time).toBe(86400);
      else expect(t.exitTime - t.time).toBeLessThanOrEqual(86400);
    }
    expect(r.trades.filter((t) => t.outcome === 'time').length).toBeGreaterThan(r.trades.length / 2);
  });
});

describe('noise-area momentum', () => {
  const bars = walk(6000, 900, 1_699_999_200); // 15-minute bars on the quarter hour
  const full = noiseSignals(bars);
  const found = hits(full);

  it('fires both ways, only on a half-hour close from 10:00 to 15:30 New York, flat at 16:00', () => {
    expect(found.length).toBeGreaterThan(20);
    expect(new Set(found.map(([s]) => s.side))).toEqual(new Set(['BUY', 'SELL']));
    for (const [s, i] of found) {
      const close = nyMinute(bars[i].time) + 15;
      expect(close % 30).toBe(0);
      expect(close).toBeGreaterThanOrEqual(600);
      expect(close).toBeLessThanOrEqual(930);
      expect(nyMinute(s.flatAt)).toBe(960);
      expect(s.risk).toBeGreaterThan(0);
    }
  });

  it('never reads a later bar', () => {
    for (const [s, i] of found.filter((_, k) => k % 5 === 0)) expect(noiseSignals(bars.slice(0, i + 1))[i]).toEqual(s);
    for (let i = 1500; i < bars.length; i += 97) expect(noiseSignals(bars.slice(0, i + 1))[i]).toEqual(full[i]);
  });

  it('needs bars of 30 minutes or less, and is what a book of that setup trades', () => {
    expect(hits(noiseSignals(walk(3000, 3600, 1_699_999_200)))).toHaveLength(0);
    const book = { pair: 'US100', setup: 'noise' };
    const series = entrySeries(book, bars);
    const [s, i] = found[0];
    expect(trendEntry(book, bars, i, series)).toEqual({ side: s.side, risk: s.risk, kind: 'noise', rr: s.rr, flatAt: s.flatAt });
  });
});

describe('the weak-close reversal', () => {
  const flat = Array.from({ length: 30 }, (_, i) => ({ time: 1_700_000_000 + i * 86400, open: 100, high: 101, low: 99, close: 100 }));
  const next = (o) => ({ time: flat.at(-1).time + 86400, open: 100, high: 101, low: 99, ...o });

  it('buys a close in the bottom fifth of its bar with a 2 ATR stop, and nothing else', () => {
    const sig = weakCloseSignals([...flat, next({ close: 99.3 })]);
    expect(sig.filter(Boolean)).toHaveLength(1);
    expect(sig[30]).toEqual({ side: 'BUY', risk: expect.closeTo(4, 6) }); // every bar's range is 2
    expect(weakCloseSignals([...flat, next({ close: 99.5 })])[30]).toBeNull();
  });

  it('leaves on the first close in the top fifth', () => {
    const exit = setupExit({ setup: 'weakclose' });
    const bars = [...flat, next({ close: 100.7 })];
    expect(exit(bars, 30)).toBe(true);
    expect(exit(bars, 29)).toBe(false);
  });
});

describe('the VIX over VIX3M table', () => {
  it('joins the two indices by day and skips a day one of them lacks', () => {
    const at = (d) => Date.UTC(2026, 11, d, 8, 15) / 1000;
    const rows = volRows([{ time: at(23), close: 15 }, { time: at(24), close: 19 }, { time: at(22), close: 14 }], [{ time: at(22), close: 20 }, { time: at(24), close: 20 }]);
    expect(rows).toEqual([['2026-12-22', 0.7], ['2026-12-24', 0.95]]);
  });

  it('is empty when nothing has been saved', () => {
    expect(savedVolCurve('no-such-folder/vol.json')).toEqual([]);
  });
});
