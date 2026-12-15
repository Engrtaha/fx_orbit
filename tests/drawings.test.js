import { describe, expect, it } from 'vitest';
import {
  anchoredVwap, cleanDrawing, compactVolume, cumulativeDelta, distToSegment, dragDrawing, footprintCandle, hitTest,
  linePriceAt, logicalToTime, markImbalances, positionLevels, rrForTarget, sessionStart, sessionVwap, splitVolume,
  timeToLogical, tradingClock, volumeProfile,
} from '../src/utils/drawings.js';

const bar = (time, open, high, low, close, volume = 100) => ({ time, open, high, low, close, volume });

describe('time and bar index', () => {
  // Hourly bars with a weekend gap between index 2 and 3.
  const bars = [bar(0, 1, 1, 1, 1), bar(3600, 1, 1, 1, 1), bar(7200, 1, 1, 1, 1), bar(7200 + 49 * 3600, 1, 1, 1, 1)];

  it('round-trips, interpolating inside gaps and extrapolating past both ends', () => {
    expect(timeToLogical(bars, 3600)).toBe(1);
    expect(timeToLogical(bars, 5400)).toBe(1.5);
    expect(timeToLogical(bars, 7200 + 49 * 3600 / 2)).toBeCloseTo(2.5, 9); // halfway across the weekend
    expect(timeToLogical(bars, 7200 + 51 * 3600)).toBe(5); // two bars into the future
    expect(timeToLogical(bars, -3600)).toBe(-1);
    for (const l of [-2, 0, 0.25, 2.5, 3, 7]) expect(timeToLogical(bars, logicalToTime(bars, l))).toBeCloseTo(l, 6);
    expect(timeToLogical([], 1)).toBeNull();
  });
});

describe('volume split and profile', () => {
  it('splits a bar by where it closed in its range', () => {
    expect(splitVolume(bar(0, 1, 2, 1, 2, 100))).toEqual({ buy: 100, sell: 0 });
    expect(splitVolume(bar(0, 2, 2, 1, 1.25, 100))).toEqual({ buy: 25, sell: 75 });
    expect(splitVolume(bar(0, 1, 1, 1, 1, 10))).toEqual({ buy: 10, sell: 0 }); // flat bar: by direction
  });

  it('puts the point of control at the busiest price and the value area around it', () => {
    const bars = [
      bar(0, 100, 110, 100, 105, 10),
      bar(60, 104, 106, 104, 105, 1000), // heavy trading at 104-106
      bar(120, 105, 106, 104, 104.5, 1000),
      bar(180, 105, 110, 105, 109, 10),
      bar(240, 1, 1, 1, 1, 9999), // outside the range
    ];
    const p = volumeProfile(bars, 180, 0, 10);
    expect(p.bars).toBe(4);
    expect(p.rows).toHaveLength(10);
    const pocMid = (p.rows[p.poc].lo + p.rows[p.poc].hi) / 2;
    expect(pocMid).toBeGreaterThan(104);
    expect(pocMid).toBeLessThan(106);
    expect(p.val).toBeLessThanOrEqual(104);
    expect(p.vah).toBeGreaterThanOrEqual(106);
    const sum = p.rows.reduce((s, r) => s + r.buy + r.sell, 0);
    expect(sum).toBeCloseTo(2020, 6); // every bar's volume, nothing lost
    expect(volumeProfile(bars, 500, 600)).toBeNull();
  });
});

describe('footprint', () => {
  it('sums the minute bars inside a candle into rows and a delta', () => {
    const candle = bar(900, 1.1, 1.104, 1.1, 1.103);
    const minutes = [
      bar(840, 1, 1, 1, 1, 999), // before the candle
      bar(900, 1.1, 1.102, 1.1, 1.102, 100), // closed at its high: all buying
      bar(960, 1.102, 1.104, 1.101, 1.101, 60), // closed at its low: all selling
      bar(1020, 1.101, 1.103, 1.101, 1.103, 40),
      bar(1800, 1, 1, 1, 1, 999), // after
    ];
    const fp = footprintCandle(candle, 900, minutes, 4);
    expect(fp.bars).toBe(3);
    expect(fp.buy).toBeCloseTo(140, 9);
    expect(fp.sell).toBeCloseTo(60, 9);
    expect(fp.delta).toBeCloseTo(80, 9);
    expect(fp.rows.reduce((s, r) => s + r.buy + r.sell, 0)).toBeCloseTo(200, 9);
    expect(footprintCandle(bar(5000, 1, 1, 1, 1), 900, minutes)).toBeNull();
  });

  it('prints volumes short', () => {
    expect(compactVolume(1234)).toBe('1.2k');
    expect(compactVolume(-2500000)).toBe('-2.5M');
    expect(compactVolume(42.4)).toBe('42');
    expect(compactVolume(0.0042)).toBe('0.0042');
  });
});

describe('drawing records', () => {
  const line = { id: 'd1', type: 'trendline', points: [{ time: 1, price: 2 }, { time: 3, price: 4 }] };

  it('loads a drawing saved before records carried a symbol or timestamps', () => {
    expect(cleanDrawing(line, 'EUR/USD')).toEqual({ ...line, symbol: 'EUR/USD', createdAt: 0, updatedAt: 0 });
  });

  it('takes the point count from the tool and drops anything malformed', () => {
    expect(cleanDrawing({ id: 'h', type: 'hline', points: [{ time: 1, price: 2 }] }, 'X')).toMatchObject({ type: 'hline' });
    expect(cleanDrawing({ ...line, points: [line.points[0]] }, 'X')).toBeNull(); // a trendline needs two
    expect(cleanDrawing({ ...line, type: 'pentagram' }, 'X')).toBeNull();
    expect(cleanDrawing({ ...line, id: 'bad id!' }, 'X')).toBeNull();
    expect(cleanDrawing({ ...line, points: [{ time: 1, price: NaN }, line.points[1]] }, 'X')).toBeNull();
    expect(cleanDrawing(line)).toBeNull(); // no symbol anywhere
  });

  it('keeps only the fields each tool has, within bounds', () => {
    const text = cleanDrawing({ id: 't', type: 'text', text: 'x'.repeat(500), points: [{ time: 1, price: 1 }] }, 'X');
    expect(text.text).toHaveLength(280);
    expect(cleanDrawing({ id: 'p', type: 'long', rr: 500, points: line.points }, 'X').rr).toBe(2);
    expect(cleanDrawing({ id: 'p', type: 'short', rr: 3.5, points: line.points }, 'X').rr).toBe(3.5);
    expect(cleanDrawing({ ...line, alert: { armed: 1, firedAt: 5 } }, 'X').alert).toEqual({ armed: true, firedAt: 5 });
    expect(cleanDrawing({ id: 'r', type: 'rectangle', points: line.points, alert: { armed: true } }, 'X').alert).toBeUndefined();
    expect(cleanDrawing({ ...line, deleted: 1 }, 'X').deleted).toBe(true);
  });
});

describe('position tool', () => {
  const pos = (type, entry, stop, rr = 2) => ({ type, rr, points: [{ time: 0, price: entry }, { time: 60, price: stop }] });

  it('puts the stop on the losing side however it was clicked', () => {
    expect(positionLevels(pos('long', 100, 98))).toMatchObject({ stop: 98, target: 104, risk: 2 });
    expect(positionLevels(pos('long', 100, 102))).toMatchObject({ stop: 98, target: 104 }); // clicked above: still below
    expect(positionLevels(pos('short', 100, 99, 3))).toMatchObject({ stop: 101, target: 97 });
  });

  it('turns a dragged target into a reward-to-risk', () => {
    expect(rrForTarget(pos('long', 100, 98), 107)).toBe(3.5);
    expect(rrForTarget(pos('short', 100, 101), 98.5)).toBe(1.5);
    expect(rrForTarget(pos('long', 100, 98), 90)).toBe(0.1); // past the entry: the floor
  });
});

describe('selecting and dragging', () => {
  it('measures the distance to a segment, clamped to its ends', () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distToSegment({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });

  it('prefers a handle to the body, and misses empty space', () => {
    const g = { handles: [{ x: 0, y: 0, part: 'p0' }, { x: 100, y: 0, part: 'p1' }], segments: [[{ x: 0, y: 0 }, { x: 100, y: 0 }]] };
    expect(hitTest(g, { x: 2, y: 2 })).toBe('p0');
    expect(hitTest(g, { x: 50, y: 4 })).toBe('body');
    expect(hitTest(g, { x: 50, y: 20 })).toBeNull();
    expect(hitTest({ circles: [{ x: 0, y: 0, r: 50 }] }, { x: 0, y: 47 })).toBe('body');
    expect(hitTest({ circles: [{ x: 0, y: 0, r: 50 }] }, { x: 0, y: 20 })).toBeNull(); // inside a ring is not on it
    expect(hitTest({ hlines: [30] }, { x: 999, y: 33 })).toBe('body');
    expect(hitTest({ boxes: [{ x1: 10, y1: 10, x2: 0, y2: 0 }] }, { x: 5, y: 5 })).toBe('body');
    expect(hitTest(null, { x: 0, y: 0 })).toBeNull();
  });

  const bars = [0, 60, 120, 180].map((t) => bar(t, 1, 1, 1, 1));

  it('moves a whole drawing in bars and price, or one point', () => {
    const d = { type: 'trendline', points: [{ time: 0, price: 10 }, { time: 60, price: 11 }] };
    const moved = dragDrawing(d, 'body', { logical: 0, price: 10 }, { logical: 2, price: 12 }, bars);
    expect(moved.points).toEqual([{ time: 120, price: 12 }, { time: 180, price: 13 }]);
    const one = dragDrawing(d, 'p1', { logical: 1, price: 11 }, { logical: 3, price: 9 }, bars);
    expect(one.points).toEqual([{ time: 0, price: 10 }, { time: 180, price: 9 }]);
  });

  it('keeps a horizontal line horizontal and a position box whole', () => {
    const h = { type: 'hline', points: [{ time: 60, price: 10 }] };
    expect(dragDrawing(h, 'body', { logical: 0, price: 10 }, { logical: 3, price: 10.5 }, bars).points).toEqual([{ time: 60, price: 10.5 }]);
    const p = { type: 'long', rr: 2, points: [{ time: 0, price: 10 }, { time: 60, price: 9 }] };
    expect(dragDrawing(p, 'p0', { logical: 0, price: 10 }, { logical: 1, price: 11 }, bars).points)
      .toEqual([{ time: 60, price: 11 }, { time: 120, price: 10 }]);
    expect(dragDrawing(p, 'target', { logical: 0, price: 12 }, { logical: 0, price: 13 }, bars).rr).toBe(3);
  });
});

describe('line alerts', () => {
  const FRI_2000 = Date.UTC(2026, 11, 11, 20) / 1000; // Friday 11 Dec 2026, 20:00 UTC
  const MON_0000 = Date.UTC(2026, 11, 14, 0) / 1000;

  it('stops the trading clock over the weekend, but not for crypto', () => {
    expect(tradingClock(FRI_2000 + 3600) - tradingClock(FRI_2000)).toBe(3600);
    // Friday 22:00 to Sunday 22:00 does not count: 2 h before it, 2 h after.
    expect(tradingClock(MON_0000) - tradingClock(FRI_2000)).toBe(4 * 3600);
    expect(tradingClock(MON_0000, false) - tradingClock(FRI_2000, false)).toBe(MON_0000 - FRI_2000);
  });

  it('prices a line at a time: flat, sloped across a weekend, and a ray only ahead of its start', () => {
    expect(linePriceAt({ type: 'hline', points: [{ time: 0, price: 1.1 }] }, 5)).toBe(1.1);
    // 1.0 at Friday 20:00, 1.1 at 21:00: Monday 00:00 is 4 trading hours on.
    const up = { type: 'trendline', points: [{ time: FRI_2000, price: 1.0 }, { time: FRI_2000 + 3600, price: 1.1 }] };
    expect(linePriceAt(up, MON_0000)).toBeCloseTo(1.4, 9);
    expect(linePriceAt(up, FRI_2000 - 3600)).toBeCloseTo(0.9, 9); // extended back too
    const ray = { ...up, type: 'ray' };
    expect(linePriceAt(ray, MON_0000)).toBeCloseTo(1.4, 9);
    expect(linePriceAt(ray, FRI_2000 - 3600)).toBeNull();
    expect(linePriceAt({ type: 'rectangle', points: up.points }, MON_0000)).toBeNull();
  });
});

describe('order-flow extras', () => {
  it('marks a busy row where one side traded 3x the other, never an empty one', () => {
    const rows = markImbalances([
      { buy: 30, sell: 10 }, // 3:1 buy
      { buy: 1, sell: 9 }, // 9:1 sell
      { buy: 2, sell: 0 }, // one-sided but tiny next to the 40 row
      { buy: 0, sell: 0 },
      { buy: 20, sell: 10 }, // 2:1, not enough
    ]);
    expect(rows.map((r) => r.imb)).toEqual(['buy', 'sell', null, null, null]);
    expect(markImbalances([{ buy: 0, sell: 0 }])[0].imb).toBeNull();
  });

  it('starts each session at 17:00 New York and resets the cumulative delta there', () => {
    const close = Date.UTC(2026, 11, 14, 22) / 1000; // Monday 17:00 New York (winter: 22:00 UTC)
    expect(sessionStart(close + 60)).toBe(close);
    expect(sessionStart(close - 60)).toBe(close - 86400);
    const cvd = cumulativeDelta([
      { time: close - 1800, delta: 5 }, { time: close - 900, delta: -2 }, { time: close, delta: 4 }, { time: close + 900, delta: 1 },
    ]);
    expect(cvd.map((c) => c.value)).toEqual([5, 3, 4, 5]);
  });

  it('weights the typical price by volume, per session or from an anchor', () => {
    const close = Date.UTC(2026, 11, 14, 22) / 1000;
    const bs = [
      bar(close - 900, 0, 12, 9, 9, 1), // typical 10
      bar(close, 0, 22, 19, 19, 1), // new session: typical 20
      bar(close + 900, 0, 32, 29, 29, 3), // typical 30
      bar(close + 1800, 0, 1, 1, 1, 0), // no volume: carries the line
    ];
    expect(sessionVwap(bs).map((v) => v.value)).toEqual([10, 20, 27.5, 27.5]);
    expect(anchoredVwap(bs, close - 900).map((v) => v.value)).toEqual([10, 15, 24, 24]);
    expect(anchoredVwap(bs, close + 3600)).toEqual([]);
  });
});
