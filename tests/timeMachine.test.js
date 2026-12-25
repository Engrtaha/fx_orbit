import { describe, expect, it } from 'vitest';
import { timeMachine, verdict } from '../src/utils/timeMachine.js';
import { createHandler } from '../server/mcp.js';

// 80 days of 15-minute bars around a walk with a drift per bar (0 = none).
// A fixed pattern of moves, not Math.random, so the test is the same every run.
const T0 = Date.UTC(2026, 8, 1) / 1000;
function series(drift = 0, days = 80) {
  const bars = [];
  let c = 100;
  for (let i = 0; i < days * 96; i++) {
    const move = (((i * 7919) % 13) - 6) * 0.01 + drift; // -0.06 .. +0.06, mean 0
    const o = c;
    c = +(c + move).toFixed(5);
    bars.push({ time: T0 + i * 900, open: o, high: Math.max(o, c) + 0.02, low: Math.min(o, c) - 0.02, close: c });
  }
  return bars;
}
const plan = (bars, over = {}) => {
  const e = bars[bars.length - 1].close;
  return { side: 'BUY', entry: e, stop: e - 0.5, target: e + 0.5, until: '21:00', replays: 4000, ...over };
};

describe('the Time Machine (src/utils/timeMachine.js)', () => {
  it('gives the same numbers for the same plan, bars and seed, and odds that add up', () => {
    const bars = series();
    const a = timeMachine(bars, plan(bars));
    expect(a).toEqual(timeMachine(bars, plan(bars)));
    expect(timeMachine(bars, plan(bars, { seed: 7 })).odds).not.toEqual(a.odds);
    expect(a.ok).toBe(true);
    expect(a.odds.target + a.odds.stop + a.odds.neither).toBeCloseTo(100, 0);
    expect(a).toMatchObject({ rr: 1, seed: 19, barSeconds: 900, pool: { days: 60 } });
    expect(a.history.days).toBeGreaterThan(50);
  });

  it('calls a driftless market a coin flip, and a trend by its side', () => {
    const flat = series(0);
    expect(timeMachine(flat, plan(flat)).verdict).toMatch(/^Close to a coin flip/);
    const up = series(0.02);
    const e = up[up.length - 1].close;
    const long = timeMachine(up, plan(up));
    expect(long.verdict).toMatch(/^Strongly toward the target/);
    expect(long.avgR).toBeGreaterThan(0.3);
    const short = timeMachine(up, { side: 'SELL', entry: e, stop: e + 0.5, target: e - 0.5, replays: 4000 });
    expect(short.verdict).toMatch(/^Strongly toward the stop/);
    expect(short.history.stop).toBeGreaterThan(short.history.target);
  });

  it('charges the spread once and refuses a plan that makes no sense', () => {
    const bars = series();
    const e = bars[bars.length - 1].close;
    const r = timeMachine(bars, plan(bars, { spread: 0.05 }));
    expect(r.costR).toBe(0.1);
    expect(r.avgRAfterCosts).toBeCloseTo(r.avgR - 0.1, 3);
    expect(timeMachine(bars, plan(bars, { stop: e + 1 })).why).toMatch(/stop must be below/);
    expect(timeMachine(bars, { side: 'SELL', entry: e, stop: e + 1, target: e + 2 }).why).toMatch(/target must be below/);
    expect(timeMachine(bars, plan(bars, { until: 'noon' })).why).toMatch(/UTC time/);
    expect(timeMachine(series(0, 10), plan(bars)).why).toMatch(/20 needed/);
  });

  it('weighs the size of the target in its verdict', () => {
    expect(verdict(24.1, 50.5, 2)).toMatch(/^Close to break-even/); // 32% of the decided, 33% needed
    expect(verdict(29.4, 25.5, 1)).toMatch(/^Close to a coin flip/);
    expect(verdict(40, 20, 1)).toMatch(/^Strongly toward the target/);
    expect(verdict(22, 30, 1)).toMatch(/^Leans toward the stop/);
    expect(verdict(0, 0, 1)).toMatch(/^Neither side/);
  });

  it('is an MCP tool on the saved bars, with the instrument\'s spread', async () => {
    const bars = series();
    const history = () => ({
      coverage: () => [{ symbol: 'EUR/USD', tf: '15m', source: 'dukascopy', bars: bars.length, first: bars[0].time, last: bars[bars.length - 1].time }],
      read: (_s, _tf, _src, { limit = 1e6 } = {}) => bars.slice(-limit),
      close() {},
    });
    const app = async () => ({ defs: [{ symbol: 'EUR/USD', spread: 1, pip: 0.0001 }] });
    const handle = createHandler({}, {}, history, undefined, app);
    const call = async (args) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'time_machine', arguments: args } })).result.content[0].text;
    const e = bars[bars.length - 1].close;
    const out = JSON.parse(await call({ symbol: 'eur/usd', side: 'BUY', stop: e - 0.5, target: e + 1, replays: 2000 }));
    expect(out).toMatchObject({ symbol: 'EUR/USD', tf: '15m', rr: 2, replays: 2000, seed: 19, costR: 0 });
    expect(out.verdict).toMatch(/target first/);
    expect(await call({ symbol: 'EUR/USD', side: 'BUY', stop: e + 1, target: e + 2 })).toMatch(/cannot run this plan/);
    expect(await call({ symbol: 'EUR/USD', side: 'BUY', stop: 1, target: 2, tf: '1H' })).toMatch(/No saved 1H bars/);
  });
});
