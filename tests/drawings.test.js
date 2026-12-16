import { describe, expect, it } from 'vitest';
import {
  footprintSource, mergeRows, scaleVolumes, cleanDrawing as cleanD, highVolumeNodes, templateOf as tplOf,
  anchoredVwap, cleanDrawing, compactVolume, cumulativeDelta, distToSegment, dragDrawing, footprintCandle, hitTest,
  linePriceAt, logicalToTime, markImbalances, niceStep, snapToBar, parseLevels, footprintFromTicks, alignFootprint, cleanLevels, fibPrice, FIB_LEVELS, FIB_CIRCLE_LEVELS, positionLevels, rrForTarget, sessionStart, sessionVwap, splitVolume,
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

  it('puts rows on shared price steps, boxes the busiest and tracks the delta inside the candle', () => {
    const candle = bar(900, 1.1013, 1.1047, 1.1013, 1.1041);
    const minutes = [
      bar(900, 1.1013, 1.1020, 1.1013, 1.1013, 50), // closed at its low: -50
      bar(960, 1.1013, 1.1030, 1.1013, 1.1030, 30), // at its high: +30 (running -20)
      bar(1020, 1.1030, 1.1047, 1.1030, 1.1047, 100), // +100 (running +80)
    ];
    const fp = footprintCandle(candle, 900, minutes, 8, 0.001);
    expect(fp.rows[0].lo).toBeCloseTo(1.101, 9); // floored to the step
    expect(fp.rows.at(-1).hi).toBeGreaterThan(1.1047);
    expect(fp.rows).toHaveLength(4); // 1.101-1.102 … 1.104-1.105
    expect(fp.rows[1].hi - fp.rows[1].lo).toBeCloseTo(0.001, 9);
    expect(fp).toMatchObject({ minDelta: -50, maxDelta: 80, delta: 80, volume: 180 });
    const totals = fp.rows.map((r) => r.buy + r.sell);
    expect(totals[fp.poc]).toBe(Math.max(...totals)); // the boxed row is the busiest
    expect([niceStep(0.00037), niceStep(0.0021), niceStep(0.024), niceStep(7), niceStep(0)]).toEqual([0.0005, 0.0025, 0.025, 10, null]);
  });

  it('builds 1-minute footprints from ticks by the tick rule', () => {
    const tk = (sec, p) => ({ t: sec * 1000, p });
    const fps = footprintFromTicks([
      tk(60, 10.0), // first tick: side unknown, half each
      tk(61, 10.2), // up: buy
      tk(62, 10.2), // unchanged: buy again
      tk(63, 10.1), // down: sell
      tk(125, 10.3), // next minute, up: buy
    ], 60, 0.1);
    expect(fps.map((f) => f.time)).toEqual([60, 120]);
    const [a, b] = fps;
    expect(a).toMatchObject({ buy: 2.5, sell: 1.5, delta: 1, volume: 4, bars: 4, high: 10.2, low: 10 });
    expect(a.rows.map((r) => [+r.lo.toFixed(1), r.buy, r.sell])).toEqual([[10, 0.5, 0.5], [10.1, 0, 1], [10.2, 2, 0]]);
    expect(a.maxDelta).toBe(2); // 0, +1, +2, then +1
    expect(a.rows[a.poc].lo).toBeCloseTo(10.2, 9);
    expect(b).toMatchObject({ buy: 1, sell: 0 });
    expect(footprintFromTicks([tk(1, 1)], 60, 0)).toEqual([]);
  });

  it('shifts a tick footprint by whole rows onto the chart candle', () => {
    const fp = { high: 10.2, low: 10.0, rows: [{ lo: 10.0, hi: 10.1 }, { lo: 10.1, hi: 10.2 }] };
    const moved = alignFootprint(fp, { high: 10.5, low: 10.3 }, 0.1); // the chart's feed sits 0.3 higher
    expect(moved.rows.map((r) => +r.lo.toFixed(1))).toEqual([10.3, 10.4]);
    expect(alignFootprint(fp, { high: 10.21, low: 10.01 }, 0.1)).toBe(fp); // under half a row: left alone
  });

  it('prints volumes short', () => {
    expect(compactVolume(1234)).toBe('1.2k');
    expect(compactVolume(-2500000)).toBe('-2.5M');
    expect(compactVolume(42.4)).toBe('42');
    expect(compactVolume(0.0042)).toBe('0.0042');
    expect([compactVolume(5), compactVolume(2.5)]).toEqual(['5', '2.5']);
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

describe('Fibonacci levels', () => {
  it('reads typed levels: commas or spaces, percents, sorted, no repeats', () => {
    expect(parseLevels('0.618, 0, 0.5 0.5; 61.8%  1.618')).toEqual([0, 0.5, 0.618, 1.618]);
    expect(parseLevels('abc, , 99')).toBeNull(); // nothing usable (99 is out of range)
    expect(cleanLevels([0.5, 'x', NaN, -11])).toEqual([0.5]);
    expect(cleanLevels(Array.from({ length: 40 }, (_, k) => k / 10))).toHaveLength(24);
  });

  it('gives each Fib drawing levels: its own, else the standard set', () => {
    const pts = [{ time: 1, price: 100 }, { time: 2, price: 200 }];
    expect(cleanDrawing({ id: 'f', type: 'fib', points: pts }, 'X').levels).toEqual(FIB_LEVELS);
    expect(cleanDrawing({ id: 'c', type: 'fibCircle', points: pts }, 'X').levels).toEqual(FIB_CIRCLE_LEVELS); // older drawings
    expect(cleanDrawing({ id: 'f', type: 'fib', points: pts, levels: [0.5, 0] }, 'X').levels).toEqual([0, 0.5]);
    expect(cleanDrawing({ id: 't', type: 'trendline', points: pts, levels: [1] }, 'X').levels).toBeUndefined();
  });

  it('puts 1 at the first point and 0 at the second, as TradingView does', () => {
    const d = { points: [{ time: 1, price: 100 }, { time: 2, price: 200 }] }; // drawn low to high
    expect([fibPrice(d, 0), fibPrice(d, 1), fibPrice(d, 0.618), fibPrice(d, 1.618)].map((v) => +v.toFixed(6)))
      .toEqual([200, 100, 138.2, 38.2]);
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

  it('gives the anchored VWAP its volume-weighted standard deviation, for the bands', () => {
    // Typical prices 10 and 30, equal volume: VWAP 20, sd 10.
    const line = anchoredVwap([bar(0, 0, 12, 9, 9, 5), bar(60, 0, 32, 29, 29, 5)], 0);
    expect(line[0]).toMatchObject({ value: 10, sd: 0 });
    expect(line[1].value).toBe(20);
    expect(line[1].sd).toBeCloseTo(10, 9);
  });

  it('snaps an anchor to the nearest bar', () => {
    const bs = [0, 60, 120].map((t) => bar(t, 1, 1, 1, 1));
    expect([snapToBar(bs, 20), snapToBar(bs, 40), snapToBar(bs, 999), snapToBar(bs, -50), snapToBar([], 5)])
      .toEqual([0, 60, 120, 0, null]);
  });
});

describe('footprintSource', () => {
  it('picks the finest bars that reach back over every candle', () => {
    expect(footprintSource('1m')).toBeNull(); // ticks instead
    expect(footprintSource('5m')).toBe('1m');
    expect(footprintSource('15m')).toBe('1m');
    expect(footprintSource('1H')).toBe('5m'); // 1m bars covered only 85 of 300
    expect(footprintSource('4H')).toBe('15m');
    expect(footprintSource('1D')).toBe('1H'); // the coarsest offered
    expect(footprintSource('1H', 60)).toBe('1m'); // few candles: 1m bars are enough
    expect(['2m', '3m', '10m', '30m', '1W'].map((t) => footprintSource(t))).toEqual(['1m', '1m', '1m', '5m', '1D']);
  });
});

describe('mergeRows', () => {
  const row = (lo, buy, sell) => ({ lo, hi: lo + 1, buy, sell });
  const fp = { time: 1, rows: [row(0, 1, 1), row(1, 9, 1), row(2, 1, 2), row(3, 0, 6), row(4, 2, 2)], poc: 1, delta: 3 };
  it('adds neighbouring rows from the bottom and re-reads imbalance and POC', () => {
    const m = mergeRows(fp, 2);
    expect(m.rows.map(({ lo, hi, buy, sell }) => [lo, hi, buy, sell])).toEqual([[0, 2, 10, 2], [2, 4, 1, 8], [4, 5, 2, 2]]);
    expect(m.rows.map((r) => r.imb)).toEqual(['buy', 'sell', null]);
    expect(m.poc).toBe(0);
    expect(m.delta).toBe(3); // the candle's own totals are kept
    expect(fp.rows).toHaveLength(5); // the original is untouched
  });
  it('returns the footprint itself for k = 1', () => expect(mergeRows(fp, 1)).toBe(fp));
});

describe('scaleVolumes', () => {
  it("puts another feed's volume on the reference feed's scale", () => {
    const fine = [0, 60, 120, 300, 360].map((time) => ({ time, volume: 2 }));
    const ref = [{ time: 0, volume: 600 }, { time: 300, volume: 400 }]; // 5-minute bars
    const out = scaleVolumes(fine, ref, 300);
    // 1000 reference volume over 10 fine volume where both have bars: x100.
    expect(out.map((b) => b.volume)).toEqual([200, 200, 200, 200, 200]);
    expect(fine[0].volume).toBe(2);
  });
  it('leaves bars alone when the feeds share no time', () => {
    const fine = [{ time: 0, volume: 2 }];
    expect(scaleVolumes(fine, [{ time: 999, volume: 5 }], 60)).toBe(fine);
  });
});

describe('high volume nodes and profile options', () => {
  // Small bars walking over 100-160, with two busy areas at 115 and 145.
  const walk = (extra) => Array.from({ length: 120 }, (_, k) => {
    const p = 100 + k / 2;
    return { time: k * 60, open: p, high: p + 1, low: p, close: p + 0.5, volume: 100 + (extra ? 900 * (Math.abs(p - 115) < 2 ? 1 : 0) + 600 * (Math.abs(p - 145) < 2 ? 1 : 0) : 0) };
  });
  it('finds the busy areas, busiest first', () => {
    const n = highVolumeNodes(walk(true));
    expect(n).toHaveLength(2);
    expect(Math.abs(n[0].price - 115)).toBeLessThan(2.5);
    expect(Math.abs(n[1].price - 145)).toBeLessThan(2.5);
    expect(n[0].lo).toBeLessThan(n[0].price);
  });
  it('does not call the ripples of an even profile levels', () => {
    expect(highVolumeNodes(walk(false)).length).toBeLessThanOrEqual(1); // at most its own busiest row
    expect(highVolumeNodes([])).toEqual([]);
    expect(highVolumeNodes([{ time: 0, open: 1, high: 2, low: 1, close: 1, volume: 0 }])).toEqual([]);
  });
  it('a wider share makes a wider value area', () => {
    const a = volumeProfile(walk(true), 0, 1e9, 24, 0.4);
    const b = volumeProfile(walk(true), 0, 1e9, 24, 0.9);
    expect(b.vah - b.val).toBeGreaterThan(a.vah - a.val);
  });
  it('keeps the marked levels on the drawing and in its template', () => {
    const d = (vp) => cleanD({ id: 'D-1', symbol: 'X', type: 'volumeProfile', points: [{ time: 1, price: 1 }, { time: 2, price: 2 }], vp });
    expect(d().vp).toEqual({ vah: true, val: true, hvn: false, va: 70 }); // also profiles drawn before this existed
    expect(d({ vah: false, hvn: true, va: 80, junk: 1 }).vp).toEqual({ vah: false, val: true, hvn: true, va: 80 });
    expect(d({ va: 500, val: 'x' }).vp).toMatchObject({ val: true, va: 70 });
    expect(tplOf(d({ hvn: true })).vp.hvn).toBe(true);
  });
});
