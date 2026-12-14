import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { EquityChart, ExcursionScatter, RHistogram } from '../src/components/TradeCharts.jsx';
import { GROUPINGS, equitySeries, rBuckets, sampleSeries } from '../src/utils/tradeStats.js';

describe('chart data', () => {
  it('tracks the running total and its drawdown from the peak', () => {
    const s = equitySeries([{ t: 1, r: 2 }, { t: 2, r: -3 }, { t: 3, r: 1 }, { t: 4, r: 4 }]);
    expect(s.map((p) => p.v)).toEqual([2, -1, 0, 4]);
    expect(s.map((p) => p.dd)).toEqual([0, -3, -2, 0]);
  });

  it('samples a long curve without losing its end or its deepest drawdown', () => {
    const steps = Array.from({ length: 1000 }, (_, i) => ({ t: i, r: i === 517 ? -50 : 0.1 }));
    const full = equitySeries(steps);
    const s = sampleSeries(full, 160);
    expect(s.length).toBeLessThanOrEqual(160);
    expect(s.at(-1)).toEqual(full.at(-1));
    expect(Math.min(...s.map((p) => p.dd))).toBe(Math.min(...full.map((p) => p.dd)));
  });

  it('counts results per half-R, clamping outliers into the end buckets', () => {
    const b = rBuckets([-1, -1, 0, 2.5, 2.6, 40, -9]);
    expect(b[0]).toMatchObject({ from: -2, count: 1 }); // -9
    expect(b.find((x) => x.to === -1).count).toBe(2); // (-1.5, -1]
    expect(b.find((x) => x.to === 0).count).toBe(1); // a flat exit sits with the losses
    expect(b.find((x) => x.to === 2.5).count).toBe(1);
    expect(b.find((x) => x.to === 3).count).toBe(1);
    expect(b.at(-1).count).toBe(1); // 40
  });

  it('groups trades by the UTC day and hour they opened', () => {
    const t = { openedAt: Date.UTC(2026, 11, 14, 13, 30) }; // a Monday
    expect(GROUPINGS.weekday.key(t)).toBe('Mon');
    expect(GROUPINGS.hour.key(t)).toBe('13:00–14:00');
  });
});

describe('chart components', () => {
  it('render with data and with none', () => {
    const pts = equitySeries([{ t: 1700000000, r: 1 }, { t: 1700003600, r: -2 }, { t: 1700007200, r: 3 }]);
    expect(renderToString(<EquityChart points={pts} unit="R" />)).toContain('deepest drawdown -2.00R');
    expect(renderToString(<EquityChart points={[]} />)).toContain('Close more trades');
    expect(renderToString(<RHistogram buckets={rBuckets([1, -1, 2])} />)).toContain('3 trades');
    expect(renderToString(<ExcursionScatter dots={[{ id: 'T-1', mae: -0.5, mfe: 2, r: 1.5 }]} />)).toContain('1 trades');
  });
});

describe('strategies tested together', () => {
  it('combines equity by exit time, counts overlap and correlates monthly results', async () => {
    const { portfolioStats } = await import('../src/utils/tradeStats.js');
    const month = (m) => Date.UTC(2026, m, 3) / 1000;
    const book = (id, rs, symbol) => ({ id, title: id, symbol, trades: rs.map((R, m) => ({ time: month(m), exitTime: month(m) + 3600, R })) });
    const a = book('A', [1, -1, 2, -1, 1, 1, -1, 2], 'XAU/USD');
    const b = book('B', [1, -1, 2, -1, 1, 1, -1, 2], 'XAG/USD'); // the same bet on another metal
    const p = portfolioStats([a, b]);
    expect(p).toMatchObject({ books: 2, count: 16, totalR: 8, maxOpen: 2 });
    expect(p.correlations[0].r).toBe(1);
    expect(p.maxDrawdownR).toBeGreaterThanOrEqual(p.worstSingleDrawdownR); // stacking the same bet deepens drawdown
    // Two books on one pair: live trading holds one trade at a time there.
    const same = portfolioStats([a, { ...b, symbol: 'XAU/USD' }]);
    expect(same).toMatchObject({ count: 8, skippedSameSymbol: 8, maxOpen: 1 });
  });
});
