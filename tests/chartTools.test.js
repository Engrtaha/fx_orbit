import { describe, expect, it } from 'vitest';
import { createHandler } from '../server/mcp.js';

// 400 hourly bars climbing in steps, so there are swing points to read.
const BARS = Array.from({ length: 400 }, (_, i) => {
  const c = 100 + i * 0.1 + 3 * Math.sin(i / 6);
  return { time: 1_700_000_000 + i * 3600, open: c - 0.1, high: c + 0.5, low: c - 0.5, close: c, volume: 1 };
});
const history = () => ({
  coverage: () => [{ symbol: 'XAU/USD', tf: '1H', source: 'tradingview', bars: BARS.length, first: BARS[0].time, last: BARS[399].time }],
  read: (_s, _tf, _src, { limit = 1e6 } = {}) => BARS.slice(-limit),
  close() {},
});
const call = async (handle, name, args = {}) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result.content[0].text;

describe('chart tools of the MCP server', () => {
  it('chart_read reports structure, levels and indicators per timeframe, and says when none is saved', async () => {
    const handle = createHandler({}, {}, history);
    const out = JSON.parse(await call(handle, 'chart_read', { symbol: 'xau/usd', timeframes: ['1H', '1D'], bars: 200 }));
    expect(out.timeframes['1D']).toMatch(/no saved bars/);
    const h1 = out.timeframes['1H'];
    expect(h1.bars).toBe(200);
    expect(h1.trend).toBe('up');
    expect(h1.indicators.rsi14).toBeGreaterThan(0);
    expect(h1.levels.some((l) => l.kind === 'support')).toBe(true);
    expect(h1.lastBar).toMatch(/^20\d\d-/);
  });

  it('chart_draw stores coloured levels under its own ids and chart_clear removes only those', async () => {
    const archive = [{ id: 'mine-1', symbol: 'XAU/USD', type: 'hline', points: [{ time: 1, price: 3500 }], storedAt: 5 }];
    const bridge = async (path, body) => {
      if (!body) return { ok: true, drawings: archive };
      for (const d of body.drawings) { const at = archive.findIndex((x) => x.id === d.id); if (at >= 0) archive[at] = d; else archive.push(d); }
      return { ok: true, stored: body.drawings.length };
    };
    const handle = createHandler({}, {}, history, bridge);
    const said = await call(handle, 'chart_draw', { symbol: 'XAU/USD', levels: [{ price: 3650, kind: 'resistance', label: 'last high' }, { price: 3520, kind: 'support' }, { price: 'x' }] });
    expect(said).toMatch(/Drew 2 level\(s\) and 0 mark/);
    expect(await call(handle, 'chart_draw', { symbol: 'XAU/USD', marks: [{ time: '2026-12-01T10:00Z', price: 3700, label: 'HH' }, { time: 'never', price: 1, label: 'x' }] })).toMatch(/0 level\(s\) and 1 mark/);
    expect(archive.find((d) => d.text === 'HH').points[0]).toEqual({ time: Date.parse('2026-12-01T10:00Z') / 1000, price: 3700 });
    const drawn = archive.filter((d) => d.id.startsWith('claude-'));
    expect(drawn.map((d) => d.type).sort()).toEqual(['hline', 'hline', 'text', 'text']);
    expect(drawn.find((d) => d.points[0].price === 3650 && d.type === 'hline').color).toBe('#ef4444');
    expect(drawn.some((d) => d.type === 'text' && d.text === 'last high')).toBe(true);

    expect(await call(handle, 'chart_clear', { symbol: 'EUR/USD' })).toMatch(/No drawings of mine on EUR\/USD/);
    expect(await call(handle, 'chart_clear', {})).toMatch(/Removed 4 drawing/);
    expect(archive.find((d) => d.id === 'mine-1').deleted).toBeUndefined();
    expect(archive.filter((d) => d.id.startsWith('claude-')).every((d) => d.deleted)).toBe(true);
  });

  it('backtest runs the named setup through the app\'s backtest with the instrument\'s costs', async () => {
    const seen = {};
    const app = async () => ({
      defs: [{ symbol: 'XAU/USD', spread: 2.4, pip: 0.1, contract: 100 }],
      swapCost: () => 0,
      backtestStrategy: (book, bars, opts) => { Object.assign(seen, { book, n: bars.length, opts }); return { trades: [{ time: BARS[10].time, R: 1.5 }], count: 1, avgR: 1.5, passed: false, reason: 'too few trades' }; },
    });
    const handle = createHandler({}, {}, history, undefined, app);
    const out = JSON.parse(await call(handle, 'backtest', { symbol: 'XAU/USD', tf: '1H', setup: 'donchian55', rr: 3, direction: 'long' }));
    expect(seen.book).toMatchObject({ pair: 'XAU/USD', timeframes: ['1H'], setup: 'donchian55', rr: 3, directions: ['bull'] });
    expect(seen.n).toBe(400);
    expect(seen.opts.spread).toBeCloseTo(0.24, 6);
    expect(out).toMatchObject({ count: 1, avgR: 1.5, passed: false });
    expect(out.trades).toBeUndefined();
    expect(Object.values(out.rByYear)).toEqual([1.5]);
  });

  it('propose_trade exists only where it is switched on, and sends the plan to the app', async () => {
    const sent = [];
    const bridge = async (path, body) => { sent.push([path, body]); return { ok: true, trading: true, decision: body.sl > 0 ? { id: 'CC-1', action: 'BUY', symbol: 'EUR/USD', price: 1.1, sl: body.sl, tp: body.tp, rr: 2 } : { action: 'WAIT', why: 'The stop is on the wrong side.', price: 1.1, atr: 0.002 } }; };
    const handle = createHandler({}, {}, history, bridge);
    const names = async () => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools.map((x) => x.name);
    const args = { symbol: 'EUR/USD', side: 'BUY', stop: 1.09, target: 1.12, rationale: 'Hourly uptrend, pullback to support.' };
    delete process.env.FXORBIT_PAPER_ORDERS;
    expect(await names()).not.toContain('propose_trade');
    expect((await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'propose_trade', arguments: args } })).error.code).toBe(-32602);
    expect(sent).toEqual([]);
    process.env.FXORBIT_PAPER_ORDERS = '1';
    try {
      expect(await names()).toContain('propose_trade');
      expect(await call(handle, 'propose_trade', args)).toMatch(/Accepted as CC-1: BUY EUR\/USD.*on paper/);
      expect(sent[0]).toEqual(['/api/team/submit', { symbol: 'EUR/USD', tf: '1H', action: 'BUY', sl: 1.09, tp: 1.12, rationale: args.rationale, confidence: undefined }]);
      expect(await call(handle, 'propose_trade', { ...args, stop: -1 })).toMatch(/Refused by the bridge's gate.*Nothing was opened/);
    } finally { delete process.env.FXORBIT_PAPER_ORDERS; }
  });

  it('position_size gives units and lots', async () => {
    const app = async () => ({ defs: [{ symbol: 'XAU/USD', contract: 100 }] });
    const handle = createHandler({}, {}, history, undefined, app);
    const out = JSON.parse(await call(handle, 'position_size', { account: 10000, riskPct: 0.5, entry: 3600, stop: 3588, symbol: 'XAU/USD' }));
    expect(out).toMatchObject({ riskMoney: 50, riskPerUnit: 12, side: 'long' });
    expect(out.lots).toBeCloseTo(0.0416667, 6);
  });
});
