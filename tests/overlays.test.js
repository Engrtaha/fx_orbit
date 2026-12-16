import { describe, expect, it } from 'vitest';
import {
  barAt, deltaDivergences, fairValueGaps, keyLevels, newsMarks, sessionBoxes, stackedImbalances, tradeMarkers, tradeSpans,
} from '../src/utils/overlays.js';

const H = 3600;
const D = 86400;
// 2026-12-14 is a Monday.
const MON = Date.UTC(2026, 11, 14) / 1000;
const bar = (time, low, high, open = low, close = high) => ({ time, open, high, low, close });

describe('barAt', () => {
  const bars = [bar(0, 1, 2), bar(60, 1, 2), bar(120, 1, 2)];
  it('finds the bar a time falls in', () => {
    expect(barAt(bars, 90).time).toBe(60);
    expect(barAt(bars, 120).time).toBe(120);
    expect(barAt(bars, 999).time).toBe(120);
    expect(barAt(bars, -1)).toBeNull();
  });
});

describe('sessionBoxes', () => {
  // Hourly bars over one Monday; hour h trades between h and h + 1.
  const bars = Array.from({ length: 24 }, (_, h) => bar(MON + h * H, 100 + h, 101 + h));
  it('boxes each session around its hours and range', () => {
    const boxes = sessionBoxes(bars);
    const london = boxes.find((b) => b.name === 'London');
    expect(london).toMatchObject({ kind: 'session', from: MON + 8 * H, to: MON + 17 * H, low: 108, high: 117 });
    expect(boxes.map((b) => b.name)).toEqual(['Tokyo', 'London', 'New York']);
  });
  it('places kill zones on New York time (winter: UTC-5)', () => {
    const kz = sessionBoxes(bars, { sessions: false, killZones: true });
    const ldn = kz.find((b) => b.name === 'LO KZ');
    expect(ldn.from).toBe(MON + 7 * H); // 02:00 New York
    expect(ldn.to).toBe(MON + 9 * H);
  });
});

describe('keyLevels', () => {
  // Daily bars opening 22:00 UTC: Wed..Fri of last week, Sun..Tue this week.
  const lastWed = MON - 5 * D - 2 * H;
  const daily = [
    bar(lastWed, 1.0, 1.5, 1.1, 1.2), bar(lastWed + D, 0.9, 1.4, 1.2, 1.3), bar(lastWed + 2 * D, 1.1, 1.6, 1.3, 1.4),
    bar(MON - 2 * H, 1.2, 1.3, 1.25, 1.28), bar(MON + D - 2 * H, 1.21, 1.35, 1.28, 1.31),
  ];
  it('reads the last finished day and the previous week', () => {
    const now = MON + D + 10 * H; // Tuesday 10:00: Tuesday's bar is still trading
    const lv = Object.fromEntries(keyLevels(daily, now).map((l) => [l.label, l.price]));
    expect(lv).toEqual({ PDH: 1.3, PDL: 1.2, PDC: 1.28, PWH: 1.6, PWL: 0.9 });
  });
  it('is empty without bars', () => expect(keyLevels([], MON)).toEqual([]));
});

describe('fairValueGaps', () => {
  const base = Array.from({ length: 10 }, (_, i) => bar(i * 60, 100, 101));
  it('finds a bullish gap and marks it filled when price returns through it', () => {
    const bars = [...base, bar(600, 100, 101), bar(660, 101, 105), bar(720, 103, 106), bar(780, 103.5, 106), bar(840, 100.5, 104), bar(900, 101, 102)];
    const g = fairValueGaps(bars);
    expect(g).toEqual([{ side: 'bull', lo: 101, hi: 103, from: 600, filledAt: 840 }]);
  });
  it('keeps an unfilled bearish gap open', () => {
    const bars = [...base, bar(600, 100, 101), bar(660, 96, 100), bar(720, 95, 97), bar(780, 95, 96.5), bar(840, 95, 96)];
    const [g] = fairValueGaps(bars);
    expect(g).toMatchObject({ side: 'bear', lo: 97, hi: 100, filledAt: null });
  });
  it('ignores a gap whose third bar is still forming', () => {
    const bars = [...base, bar(600, 100, 101), bar(660, 101, 105), bar(720, 103, 106)];
    expect(fairValueGaps(bars)).toEqual([]);
  });
});

describe('trades on the chart', () => {
  const bars = [bar(1000, 1, 2), bar(1060, 1, 2), bar(1120, 1, 2)];
  const trades = [
    { id: 'a', symbol: 'EUR/USD', side: 'BUY', status: 'closed', entry: 1.1, sl: 1.09, tp: 1.12, exit: 1.12,
      openedAt: 1010_000, closedAt: 1130_000, pnl: 12.5, context: { initialSl: 1.08 } },
    { id: 'b', symbol: 'EUR/USD', side: 'SELL', status: 'open', entry: 1.2, sl: 1.21, tp: 1.18, openedAt: 1070_000 },
    { id: 'c', symbol: 'GBP/USD', side: 'BUY', status: 'open', entry: 1.3, openedAt: 1070_000 },
    { id: 'd', symbol: 'EUR/USD', side: 'BUY', status: 'closed', entry: 1.1, openedAt: 10_000, closedAt: 20_000 },
    { id: 'e', symbol: 'EUR/USD', side: 'BUY', status: 'open', entry: 1.1, sl: 1.0, openedAt: 500_000 },
    { id: 'f', symbol: 'EUR/USD', side: 'SELL', status: 'closed', entry: 1.1, exit: 1.0, pnl: 3, openedAt: 500_000, closedAt: 1100_000 },
    { id: 'g', symbol: 'EUR/USD', side: 'BUY', status: 'open', entry: 1.1, source: 'Replay', openedAt: 1050_000 },
  ];
  it('keeps this symbol\'s trades inside the bars, first stop as the stop', () => {
    const spans = tradeSpans(trades, 'EUR/USD', bars);
    expect(spans.map((s) => s.id)).toEqual(['a', 'b', 'e', 'f']); // e still open, f closed on screen; d long gone, g replay
    expect(spans[0]).toMatchObject({ sl: 1.08, from: 1010, to: 1130, exit: 1.12, open: false });
    expect(spans[1]).toMatchObject({ to: null, exit: null, open: true });
  });
  it('marks the entry bar and the exit bar', () => {
    const m = tradeMarkers(tradeSpans(trades.slice(0, 2), 'EUR/USD', bars), bars);
    expect(m).toEqual([
      expect.objectContaining({ time: 1000, shape: 'arrowUp', text: 'BUY' }),
      expect.objectContaining({ time: 1060, shape: 'arrowDown', text: 'SELL' }),
      expect.objectContaining({ time: 1120, shape: 'circle', text: '+$12.50', color: '#2dd4a7' }),
    ]);
  });
  it('folds many trades on one bar into one marker per kind', () => {
    const many = [5, -9, 2].map((pnl, k) => ({
      id: `m${k}`, symbol: 'EUR/USD', side: 'BUY', status: 'closed', entry: 1, exit: 1, pnl, openedAt: 1001_000 + k, closedAt: 1125_000,
    }));
    const m = tradeMarkers(tradeSpans(many, 'EUR/USD', bars), bars);
    expect(m.map((x) => x.text)).toEqual(['3 BUY', '-$2.00 (3)']);
    expect(m[1].color).toBe('#fb4b6a');
  });
});

describe('newsMarks', () => {
  const cal = [
    { time: 100, impact: 'high', currency: 'usd', title: 'CPI' },
    { time: 200, impact: 'medium', currency: 'USD', title: 'PPI' },
    { time: 300, impact: 'high', currency: 'JPY', title: 'BoJ' },
    { time: 900, impact: 'high', currency: 'EUR', title: 'ECB' },
  ];
  it('keeps high-impact releases for the pair\'s currencies in the window', () => {
    expect(newsMarks(cal, ['EUR', 'USD'], 0, 500)).toEqual([{ time: 100, label: 'USD CPI' }]);
  });
});

describe('footprint reads', () => {
  const row = (lo, imb = null) => ({ lo, hi: lo + 1, buy: 1, sell: 1, imb });
  it('finds three or more stacked imbalance rows and where price came back', () => {
    const fps = [{ time: 100, rows: [row(10), row(11, 'buy'), row(12, 'buy'), row(13, 'buy'), row(14, 'sell')] }];
    const bars = [bar(100, 10, 15), bar(160, 15, 16), bar(220, 13.5, 16)];
    expect(stackedImbalances(fps, bars)).toEqual([{ side: 'buy', lo: 11, hi: 14, from: 100, until: 220 }]);
  });
  it('ignores two in a row', () => {
    const fps = [{ time: 100, rows: [row(10, 'sell'), row(11, 'sell'), row(12)] }];
    expect(stackedImbalances(fps, [])).toEqual([]);
  });
  it('flags a new high won by sellers and a new low won by buyers', () => {
    const bars = [...Array.from({ length: 5 }, (_, i) => bar(i, 10, 11)), bar(5, 10, 12), bar(6, 9, 11), bar(7, 10, 11)];
    const fp = new Map([[5, { delta: -3 }], [6, { delta: 4 }], [7, { delta: -9 }]]);
    expect(deltaDivergences(bars, fp)).toEqual([
      { time: 5, side: 'bear', price: 12 },
      { time: 6, side: 'bull', price: 9 },
    ]);
  });
});

describe('chart labels make room for each other', () => {
  it('keeps the important one, moves the next, drops one with no room', async () => {
    const { placeLabels } = await import('../src/utils/overlays.js');
    const at = (x, y, w, dir) => ({ x, y, w, dir });
    expect(placeLabels([at(0, 50, 40), at(10, 50, 40), at(100, 50, 40)])).toEqual([50, 65, 50]); // the third is beside them
    expect(placeLabels([at(0, 30, 40, 1), at(0, 30, 40, 1)], { top: 24 })).toEqual([33, 48]); // below the caption
    const full = placeLabels(Array.from({ length: 30 }, () => at(0, 50, 40)), { top: 0, bottom: 100 });
    const used = full.filter((v) => v != null).sort((a, b) => a - b);
    expect(full).toContain(null);
    used.slice(1).forEach((v, k) => expect(v - used[k]).toBeGreaterThanOrEqual(15));
  });
});
