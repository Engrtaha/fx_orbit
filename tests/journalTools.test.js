import { afterEach, describe, expect, it } from 'vitest';
import { LEAK_MIN, findLeaks, leaksText, welchT } from '../src/utils/leaks.js';
import { EDGE_MIN, edgeScore } from '../src/utils/edgeScore.js';
import { csvRows, parseTime, parseTradeFile, symbolFromName } from '../src/utils/fileImport.js';
import { cleanDay } from '../src/utils/dayRecord.js';
import { joinText, money, setPrivacy, signed, usd } from '../src/utils/format.js';
import { createHandler } from '../server/mcp.js';

const UNIVERSE = [{ symbol: 'EUR/USD' }, { symbol: 'USD/JPY' }, { symbol: 'XAU/USD' }, { symbol: 'US100' }];
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 9, 1, 9);

// A closed trade with result `r` (risk 0.001 on EUR/USD) and P&L r × 10 USD.
let n = 0;
const tr = (r, over = {}) => {
  const side = over.side ?? 'BUY';
  const entry = 1.1;
  const exit = side === 'SELL' ? entry - r * 0.001 : entry + r * 0.001;
  n += 1;
  return {
    id: `T-${n}`, symbol: 'EUR/USD', side, status: 'closed', source: 'Manual', entry,
    sl: side === 'SELL' ? entry + 0.001 : entry - 0.001, exit, pnl: r * 10,
    openedAt: T0 + n * 3_600_000, closedAt: T0 + n * 3_600_000 + 600_000, ...over,
  };
};

describe('leak finder', () => {
  it('finds the group that loses against the rest, then searches what is left', () => {
    const trades = [
      ...Array.from({ length: 30 }, (_, i) => tr(i % 3 === 0 ? 0.5 : -1, { side: 'BUY' })),
      ...Array.from({ length: 30 }, (_, i) => tr(i % 2 === 0 ? 2 : -1, { side: 'SELL' })),
    ];
    const { leaks, count } = findLeaks(trades, { now: T0 + 400 * DAY });
    expect(count).toBe(60);
    expect(leaks[0]).toMatchObject({ dim: 'side', key: 'Buy', n: 30, confidence: 'solid' });
    expect(leaks[0].avgR).toBeLessThan(0);
    expect(leaks[0].restAvgR).toBeGreaterThan(0);
    expect(leaks[0].ids).toHaveLength(30);
    // Buys are removed, so no other name for the same trades comes back.
    expect(leaks.some((l, i) => i > 0 && l.ids.some((id) => leaks[0].ids.includes(id)))).toBe(false);
    expect(leaksText(findLeaks(trades.slice(0, LEAK_MIN - 1)))).toMatch(/needs groups of 20/);
  });

  it('reports nothing when no group is clearly worse, and flags a new losing group', () => {
    const even = Array.from({ length: 40 }, (_, i) => tr(i % 2 ? 1 : -1, { side: i % 4 < 2 ? 'BUY' : 'SELL' }));
    expect(findLeaks(even).leaks).toHaveLength(0);
    const now = T0 + 100 * DAY;
    const old = Array.from({ length: 12 }, () => tr(1, { symbol: 'XAU/USD', closedAt: now - 60 * DAY }));
    const recent = Array.from({ length: 12 }, () => tr(-1, { symbol: 'XAU/USD', closedAt: now - 2 * DAY }));
    const { fresh } = findLeaks([...old, ...recent], { now });
    expect(fresh[0]).toMatchObject({ dim: 'symbol', key: 'XAU/USD', n: 12, prevAvgR: 1 });
    expect(welchT([-1, -1.2, -0.8], [1, 1.1, 0.9])).toBeLessThan(-2);
  });
});

describe('edge score', () => {
  it('is withheld below the minimum and scores each part 0-100', () => {
    expect(edgeScore([tr(1), tr(-1)]).score).toBeNull();
    const trades = Array.from({ length: 10 }, (_, i) => tr(i % 2 ? 2 : -1, { closedAt: T0 + i * DAY }));
    const e = edgeScore(trades, { initialBalance: 1000 });
    expect(e.n).toBe(10);
    expect(e.n).toBeGreaterThanOrEqual(EDGE_MIN);
    expect(e.parts.winRate.score).toBeCloseTo((0.5 / 0.6) * 100, 5);
    expect(e.parts.profitFactor.value).toBeCloseTo(2, 5);
    expect(e.parts.winLoss.score).toBeCloseTo(80, 5);
    expect(e.parts.consistency.score).toBeCloseTo((0.8 / 0.85) * 100, 5); // 5 equal winning days: the best is 20%, over the 15% mark
    for (const p of Object.values(e.parts)) expect(p.score).toBeGreaterThanOrEqual(0);
    expect(e.score).toBeGreaterThan(0);
    expect(e.score).toBeLessThanOrEqual(100);
    expect(edgeScore(trades).parts.drawdown.score).toBe(50); // no balance: neutral
  });
});

describe('trade file import', () => {
  it('reads a TradingView list of trades, taking the instrument from the file name', () => {
    const csv = [
      'Trade #,Type,Signal,Date/Time,Price USD,Contracts,Profit USD,Profit %',
      '1,Exit long,TP,2026-11-03 14:00,1.0890,100000,"1,234.50",1.2',
      '1,Entry long,Long,2026-11-03 09:30,1.0790,100000,"1,234.50",1.2',
      '2,Entry short,Short,2026-11-04 10:00,1.0900,50000,-80,-0.1',
      '2,Exit short,SL,2026-11-04 12:15,1.0916,50000,-80,-0.1',
    ].join('\n');
    const out = parseTradeFile(csv, { universe: UNIVERSE, fileName: 'Breakout_OANDA_EURUSD_2026-12-16.csv' });
    expect(out.format).toBe('TradingView strategy');
    expect(out.trades).toHaveLength(2);
    expect(out.trades[0]).toMatchObject({ symbol: 'EUR/USD', side: 'BUY', entry: 1.079, exit: 1.089, pnl: 1234.5, source: 'File Import', sl: 0 });
    expect(out.trades[1]).toMatchObject({ side: 'SELL', pnl: -80, openedAt: Date.UTC(2026, 10, 4, 10), closedAt: Date.UTC(2026, 10, 4, 12, 15) });
    expect(parseTradeFile(csv, { universe: UNIVERSE, fileName: 'export.csv' }).needsSymbol).toBe(true);
  });

  it('pairs TradingView paper-trading fills flat to flat', () => {
    const csv = [
      'Symbol,Side,Type,Qty,Limit Price,Stop Price,Fill Price,Status,Commission,Placing Time,Closing Time,Order ID',
      'OANDA:XAUUSD,Buy,Market,2,,,2400,Filled,0,2026-11-02 08:59:00,2026-11-02 09:00:00,1',
      'OANDA:XAUUSD,Buy,Limit,1,2390,,2390,Cancelled,0,2026-11-02 09:10:00,2026-11-02 09:20:00,2',
      'OANDA:XAUUSD,Sell,Market,1,,,2410,Filled,0,2026-11-02 10:00:00,2026-11-02 10:00:00,3',
      'OANDA:XAUUSD,Sell,Market,1,,,2420,Filled,0,2026-11-02 11:00:00,2026-11-02 11:00:00,4',
      'FX:USDJPY,Sell,Market,1000,,,150,Filled,0,2026-11-03 08:00:00,2026-11-03 08:00:00,5',
      'FX:USDJPY,Buy,Market,1000,,,149,Filled,0,2026-11-03 09:00:00,2026-11-03 09:00:00,6',
    ].join('\n');
    const { trades, format } = parseTradeFile(csv, { universe: UNIVERSE });
    expect(format).toBe('TradingView paper trading');
    expect(trades).toHaveLength(2);
    expect(trades[0]).toMatchObject({ symbol: 'XAU/USD', side: 'BUY', entry: 2400, exit: 2415, lots: 2, pnl: 30, closedAt: Date.UTC(2026, 10, 2, 11) });
    expect(trades[1]).toMatchObject({ symbol: 'USD/JPY', side: 'SELL', entry: 150, exit: 149 });
    expect(trades[1].pnl).toBeCloseTo(1000 / 149, 1); // yen converted at the exit price
  });

  it('reads one-row-per-trade files such as a cTrader history, with stops and day-first dates', () => {
    const csv = [
      'ID;Symbol;Opening Direction;Opening Time (UTC+0);Closing Time (UTC+0);Entry Price;Closing Price;Stop Loss;Closing Quantity;Net USD',
      '901;EURUSD;Buy;03/11/2026 09:30:00.123;03/11/2026 14:00:00.456;1,0790;1,0890;1,0740;1,00 Lots;98,50',
      '902;EURUSD;Sell;25/11/2026 10:00:00;25/11/2026 12:00:00;1,0900;1,0950;1,0950;0,50 Lots;-25,00',
      'bad;row',
    ].join('\n');
    const { trades, skipped, format } = parseTradeFile(csv, { universe: UNIVERSE });
    expect(format).toBe('trade list');
    expect(skipped).toBe(1);
    expect(trades[0]).toMatchObject({ symbol: 'EUR/USD', side: 'BUY', entry: 1.079, exit: 1.089, sl: 1.074, lots: 1, pnl: 98.5, openedAt: Date.UTC(2026, 10, 3, 9, 30) });
    expect(trades[1]).toMatchObject({ side: 'SELL', pnl: -25, closedAt: Date.UTC(2026, 10, 25, 12) });
  });

  it('keeps reading MetaTrader files, and parses quoted cells and dates', () => {
    expect(csvRows('a,"b, c","say ""hi"""')[0]).toEqual(['a', 'b, c', 'say "hi"']);
    expect(parseTime('11/25/2026 1:05 PM', 'mdy')).toBe(Date.UTC(2026, 10, 25, 13, 5));
    expect(parseTime('2026.12.01 10:15:30')).toBe(Date.UTC(2026, 11, 1, 10, 15, 30));
    expect(parseTime('nope')).toBeNull();
    expect(symbolFromName('My_Strat_FX_USDJPY_x.csv', UNIVERSE)).toBe('USD/JPY');
    expect(parseTradeFile('hello\nworld', { universe: UNIVERSE }).format).toBeNull();
  });
});

describe('day record', () => {
  it('keeps only known, capped fields', () => {
    const d = cleanDay({ plan: 'x'.repeat(5000), checks: { a: true, b: false, c: 'yes' }, notes: 'n', evil: 1,
      missed: [{ symbol: 'EUR/USD', side: 'SELL', r: '2.5', note: 'late' }, { side: 'X', r: '' }], updatedAt: 5 });
    expect(d.plan).toHaveLength(3000);
    expect(d.checks).toEqual({ a: true });
    expect(d).not.toHaveProperty('evil');
    expect(d.missed[0]).toMatchObject({ symbol: 'EUR/USD', side: 'SELL', r: 2.5, note: 'late' });
    expect(d.missed[1]).toMatchObject({ side: 'BUY', r: null });
    expect(cleanDay({ updatedAt: Date.now() + 10 * DAY }).updatedAt).toBeLessThanOrEqual(Date.now() + 60_000);
  });
});

describe('privacy mode', () => {
  afterEach(() => setPrivacy(false));
  it('masks every amount but keeps the sign', () => {
    expect(money(1234.5)).toBe('$1,234.50');
    expect(usd(-3)).toBe('-3.00 USD');
    setPrivacy(true);
    expect(money(1234.5)).toBe('$•••');
    expect(signed(-2)).toBe('-$•••');
    expect(usd(7, false)).toBe('+•••');
    expect(joinText('one', 'two')).toBe('one two');
    expect(joinText('', 'two')).toBe('two');
  });
});

describe('MCP server', () => {
  const trades = [
    ...Array.from({ length: 25 }, (_, i) => tr(i % 4 === 0 ? 1 : -1, { side: 'BUY' })),
    ...Array.from({ length: 25 }, (_, i) => tr(i % 2 ? 2 : -1, { side: 'SELL', journal: { emotion: 'Calm' } })),
  ];
  const handle = createHandler({
    loadTrades: async ({ status } = {}) => trades.filter((t) => !status || t.status === status).slice().reverse(),
    loadDays: async () => [{ day: '2026-12-01', data: JSON.stringify({ plan: 'p', missed: [] }), updatedAt: 1 }],
  });
  const call = (name, args = {}) => handle({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } });

  it('answers the handshake and lists read-only tools', async () => {
    const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fx-orbit' } });
    expect((await handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).result.protocolVersion).toBe('2025-11-25');
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    const names = (await handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools.map((t) => t.name);
    expect(names).toEqual(['journal_summary', 'breakdown', 'find_leaks', 'edge_score', 'list_trades', 'news', 'economic_calendar', 'market_context', 'price_history', 'history_coverage', 'team_decisions', 'desk_status', 'radar', 'team_run', 'chart_read', 'chart_draw', 'returns_risk', 'correlation', 'portfolio_risk', 'optimize_portfolio', 'indicators', 'evidence', 'measured_move', 'chart_clear', 'backtest', 'position_size', 'factory_status', 'paper_check', 'time_machine', 'day_journal']);
    expect((await handle({ jsonrpc: '2.0', id: 4, method: 'nope' })).error.code).toBe(-32601);
    expect((await call('place_order')).error.code).toBe(-32602);
  });

  it('gives every result an id and shows it again (the evidence ids an answer cites)', async () => {
    const first = (await call('journal_summary')).result.content;
    expect(first[1].text).toMatch(/^\[e\d+\] id of this result/);
    const id = first[1].text.match(/^\[(e\d+)\]/)[1];
    const again = (await call('evidence', { id })).result.content;
    expect(again).toHaveLength(1);
    expect(again[0].text).toBe(first[0].text);
    expect((await call('evidence', { id: 'e999' })).result.content[0].text).toMatch(/No result/);
  });

  it('asks the running app for the agent team, and says so when it is not running', async () => {
    const asked = [];
    const team = createHandler({}, undefined, undefined, async (path, body) => {
      asked.push([path, body]);
      return {
        auto: { on: true }, running: { symbol: 'XAU/USD' }, lastError: null, memory: { enabled: true },
        decisions: [
          { id: 'TD-1', at: 0, symbol: 'XAU/USD', tf: '1H', action: 'BUY', sl: 1, tp: 3, taken: { tradeId: 'T-1' }, reports: [{ name: 'Technical analyst', text: 'up' }], cases: [] },
          { id: 'TD-2', at: 0, symbol: 'EUR/USD', tf: '1H', action: 'WAIT', why: 'mixed', reports: [], cases: [] },
        ],
      };
    });
    const tool = async (name, args) => (await team({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
    const out = JSON.parse((await tool('team_decisions', { symbol: 'xau/usd', reports: true })).content[0].text);
    expect(out.decisions).toHaveLength(1);
    expect(out.decisions[0]).toMatchObject({ id: 'TD-1', action: 'BUY', taken: { tradeId: 'T-1' }, reports: [{ member: 'Technical analyst', text: 'up' }] });
    expect((await tool('team_run', { symbol: 'XAU/USD' })).content[0].text).toMatch(/started on XAU\/USD 1H/);
    expect(asked.at(-1)).toEqual(['/api/team/run', { symbol: 'XAU/USD', tf: '1H' }]);

    // The desk at a glance still answers from the journal with the app closed.
    const closed = createHandler({
      loadTrades: async () => [
        { id: 'T-1', symbol: 'XAU/USD', side: 'BUY', status: 'open', source: 'Agent Team', entry: 100, sl: 98, tp: 104, openedAt: Date.now() },
        { id: 'T-2', symbol: 'XAU/USD', side: 'BUY', status: 'closed', source: 'Agent Team', entry: 100, sl: 98, exit: 104, pnl: 40, openedAt: Date.now(), closedAt: Date.now() },
      ],
    }, undefined, undefined, async () => { throw new Error('FX Orbit is not running on this machine'); });
    const desk = JSON.parse((await closed({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'desk_status', arguments: {} } })).result.content[0].text);
    expect(desk.open).toHaveLength(1);
    expect(desk.closedToday).toMatchObject({ trades: 1, pnl: 40, bySource: { 'Agent Team': { trades: 1, pnl: 40 } } });
    expect(desk.agentTeam).toEqual({ closed: 1, won: 1, netR: 2 });
    expect(desk.desk).toMatchObject({ running: false });

    const off = createHandler({}, undefined, undefined, async () => { throw new Error('FX Orbit is not running on this machine'); });
    const res = (await off({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'team_run', arguments: { symbol: 'XAU/USD' } } })).result;
    expect(res).toMatchObject({ isError: true });
    expect(res.content[0].text).toMatch(/not running/);
  });

  it('runs each tool on the journal', async () => {
    expect((await call('journal_summary')).result.content[0].text).toMatch(/All closed trades together: 50 trades/);
    expect((await call('find_leaks')).result.content[0].text).toMatch(/Side = Buy: 25 trades/);
    expect((await call('edge_score')).result.content[0].text).toMatch(/Edge Score [\d.]+\/100 from 50/);
    const by = JSON.parse((await call('breakdown', { by: 'emotion' })).result.content[0].text);
    expect(by.groups.find((g) => g.key === 'Calm').count).toBe(25);
    expect((await call('breakdown', { by: 'bogus' })).result.isError).toBe(true);
    const list = JSON.parse((await call('list_trades', { limit: 3, symbol: 'eur/usd' })).result.content[0].text);
    expect(list).toHaveLength(3);
    expect(list[0]).toHaveProperty('r');
    expect(JSON.parse((await call('day_journal')).result.content[0].text)[0]).toMatchObject({ day: '2026-12-01', plan: 'p' });
  });
});
