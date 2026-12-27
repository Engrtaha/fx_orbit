import { describe, expect, it } from 'vitest';
import { benchmarkOf, createQuant, ratingIn, scoreboard, seriesOf, sessionDate, settle } from '../server/quant.js';

const DAY = 86400;
// Weekday sessions stamped 22:00 UTC the evening before, as FX Orbit saves them.
function weekdays(n, close, from = Date.UTC(2026, 0, 4, 22) / 1000) {
  const out = [];
  for (let t = from, i = 0; out.length < n; t += DAY) {
    if ([5, 6].includes(new Date(t * 1000).getUTCDay())) continue; // Friday and Saturday evenings open no session
    const c = close(i++);
    out.push({ time: t, open: c, high: c * 1.01, low: c * 0.99, close: c });
  }
  return out;
}

describe('saved bars as the series TradingAgents\' code reads', () => {
  it('dates a bar by its session and counts 252 sessions a year, 365 for a coin', () => {
    expect(sessionDate(Date.UTC(2026, 11, 20, 22) / 1000)).toBe('2026-12-21'); // Sunday evening is Monday's session
    expect(seriesOf('US100', weekdays(60, () => 1)).perYear).toBe(252);
    const coin = Array.from({ length: 60 }, (_, i) => ({ time: Date.UTC(2026, 0, 1) / 1000 + i * DAY, close: 1 }));
    expect(seriesOf('BTC/USD', coin).perYear).toBe(365);
  });
  it('picks the benchmark by what the instrument is', () => {
    expect([benchmarkOf('US100'), benchmarkOf('US500'), benchmarkOf('SOL/USD'), benchmarkOf('BTC/USD'), benchmarkOf('XAU/USD'), benchmarkOf('EUR/USD')]).toEqual(['US500', null, 'BTC/USD', null, null, null]);
  });
});

describe('the research figures', () => {
  // +1% a session for 120 sessions, then one -10% day: every figure can be worked out by hand.
  const up = weekdays(121, (i) => 100 * 1.01 ** i);
  const drop = { ...up.at(-1), time: up.at(-1).time + DAY, close: up.at(-1).close * 0.9 };
  const q = createQuant((s) => ({ A: [...up, drop], B: up, FLAT: weekdays(121, () => 50) })[s] ?? null);
  it('measures return, drawdown and the worst day', () => {
    const { risk } = q.returnsRisk({ symbol: 'A', benchmark: null, days: 0 });
    expect(risk.total_return_pct).toBeCloseTo((1.01 ** 120 * 0.9 - 1) * 100, 1);
    expect(risk.max_drawdown.depth_pct).toBe(-10);
    expect(risk.worst_day.return_pct).toBe(-10);
    expect(risk.returns).toBe(121);
  });
  it('gives beta 1 and correlation 1 against itself, and refuses what it cannot measure', () => {
    const { relative } = q.returnsRisk({ symbol: 'A', benchmark: 'A', days: 0 });
    expect(relative).toMatchObject({ beta: 1, correlation: 1, alpha_pct: 0 });
    expect(q.correlation({ symbols: ['A', 'A'], days: 0 }).matrix[0][1]).toBe(1);
    expect(() => q.returnsRisk({ symbol: 'NOPE' })).toThrow(/No saved daily bars/);
    expect(() => q.portfolioRisk({ holdings: [{ symbol: 'A', weight: -1 }] })).toThrow(/negative weight/);
  });
  it('weighs a portfolio and finds risk-parity weights that sum to one', async () => {
    const p = q.portfolioRisk({ holdings: [{ symbol: 'A', weight: 1 }, { symbol: 'B', weight: 1 }], days: 0 });
    expect(p.holdings.map((h) => h.weight)).toEqual([0.5, 0.5]);
    const noisy = createQuant((s) => weekdays(200, (i) => 100 + (s === 'X' ? 10 : 3) * Math.sin(i * (s === 'X' ? 0.9 : 0.37)) + i * 0.05));
    const o = await noisy.optimize({ symbols: ['X', 'Y'], method: 'risk_parity', days: 0 });
    expect(o.portfolio.weights.reduce((a, w) => a + w.weight, 0)).toBeCloseTo(1, 8);
    expect(o.portfolio.weights[0].weight).toBeLessThan(o.portfolio.weights[1].weight); // the wilder one gets less
    expect(o.portfolio.weights.map((w) => w.risk_share_pct)).toEqual([50, 50]);
  });
  it('dates a crossing of the close through its moving average', () => {
    const v = createQuant(() => weekdays(120, (i) => (i < 80 ? 100 - i * 0.2 : 84 + (i - 80) * 1.5)));
    const sma = v.indicators({ symbol: 'V', names: [{ name: 'sma', periods: [20] }], days: 0, window: 60 }).indicators[0];
    expect(sma.crossings[0].events[0].event).toMatch(/above/);
  });
});

describe('settlement and the scoreboard', () => {
  const T0 = Date.UTC(2026, 10, 2, 22) / 1000;
  const bars = (closes) => closes.map((close, i) => ({ time: T0 + i * DAY, close }));
  it('enters at the first close after the decision and exits five sessions later, against the benchmark', () => {
    const b = bars([100, 100, 110, 110, 110, 110, 121, 130]);
    const bench = bars([50, 50, 50, 50, 50, 50, 51, 60]);
    const at = T0 + 1.5 * DAY; // during bar 1: its close is the entry
    expect(settle(at, b, bench, 5, T0 + 6.5 * DAY)).toEqual({ state: 'immature' }); // bar 6 has not closed
    const o = settle(at, b, bench, 5, T0 + 7.5 * DAY);
    expect(o).toMatchObject({ state: 'settled', entry: { close: 100 }, exit: { close: 121 } });
    expect(o.raw).toBeCloseTo(0.21, 10);
    expect(o.alpha).toBeCloseTo(0.21 - 0.02, 10);
    expect(settle(at, b, bars([50]), 5, T0 + 7.5 * DAY)).toEqual({ state: 'gap' });
  });
  it('scores each rating by the direction it claims; Hold claims none', () => {
    const row = (rating, alpha) => ({ rating, outcome: { state: 'settled', alpha } });
    const s = scoreboard([row('Buy', 0.02), row('Buy', -0.01), row('Sell', -0.03), row('Hold', 0.05), { rating: 'Buy', outcome: null }]);
    expect(s).toMatchObject({ settled: 4, pending: 1, directional: { n: 3 } });
    expect(s.directional.hitRate).toBeCloseTo(2 / 3, 10);
    expect(s.directional.meanSigned).toBeCloseTo((0.02 - 0.01 + 0.03) / 3, 10);
    expect(s.byRating.find((r) => r.rating === 'Hold')).toMatchObject({ n: 1, hitRate: null });
    expect(s.byRating.find((r) => r.rating === 'Sell')).toMatchObject({ n: 1, hitRate: 1 });
  });
  it('reads a rating from a line of text', () => {
    expect([ratingIn('**Rating**: Overweight'), ratingIn('Sell. The trend broke.'), ratingIn('no view')]).toEqual(['Overweight', 'Sell', null]);
  });
});
