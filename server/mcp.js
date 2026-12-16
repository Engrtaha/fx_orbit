#!/usr/bin/env node
// ── FX Orbit journal as an MCP server (read-only) ────────────────────────────
// Lets Claude Desktop, Claude Code or any MCP client ask the trade journal
// questions with a stronger model than a local one. It reads data/fxorbit.db
// (or FXORBIT_DB_FILE) and never writes a trade or places an order. Only
// market_context calls the network (public CFTC and BIS data, no key); the
// economic calendar is the copy the app archived. stdio transport: one JSON-RPC 2.0 message per line on stdin/stdout;
// logs go to stderr only, since stdout is the protocol.
//
//   claude mcp add fx-orbit -- node <repo>/server/mcp.js
//   Claude Desktop: "mcpServers": { "fx-orbit": { "command": "node", "args": ["<repo>/server/mcp.js"] } }

import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { journalFacts } from '../src/utils/journalFacts.js';
import { breakdown, GROUPINGS } from '../src/utils/tradeStats.js';
import { findLeaks, leaksText } from '../src/utils/leaks.js';
import { edgeScore, edgeText } from '../src/utils/edgeScore.js';
import { cotReport, realRateTable } from './marketData.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_LIST = 200;
const NOTE = 'Paper-trading journal. Numbers only, not financial advice; R is the result in units of the risk taken.';

const TOOLS = [
  {
    name: 'journal_summary',
    description: 'Totals, win rate, average R with its 90% margin and verdict, overall and by source, instrument, side, session, weekday, hour, setup, mistakes, emotions and tags, plus the latest closed trades.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'breakdown',
    description: 'Closed trades grouped one way, with count, win rate, P&L, average R, its standard error and a verdict (winning/losing/unclear/few).',
    inputSchema: {
      type: 'object',
      properties: { by: { type: 'string', enum: Object.keys(GROUPINGS), description: 'Grouping' } },
      required: ['by'],
      additionalProperties: false,
    },
  },
  {
    name: 'find_leaks',
    description: 'Up to three groups of 20+ trades (known at entry) that do clearly worse than the rest, plus groups that started losing in the last 30 days.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'edge_score',
    description: 'A 0-100 composite (win rate, profit factor, win/loss size, drawdown, recovery, consistency). Weights are opinion, not a statistical test.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_trades',
    description: 'Trades newest first, with entry, stop, exit, P&L, R, source and the trader\'s own journal notes.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: MAX_LIST, default: 30 },
        symbol: { type: 'string', description: 'e.g. EUR/USD' },
        status: { type: 'string', enum: ['open', 'closed'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'economic_calendar',
    description: 'Scheduled economic releases (ForexFactory) from the copy FX Orbit archived: time (UTC), currency, impact, forecast, previous and actual. As fresh as the last time the app pulled the calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 14, default: 7, description: 'Days ahead (events from 6 hours ago on)' },
        impact: { type: 'string', enum: ['high', 'medium', 'low'] },
        currency: { type: 'string', description: 'e.g. USD' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'market_context',
    description: 'Fetched now from public sources: large speculators\' net positioning per currency (CFTC weekly COT, last 26 weeks) and policy rate, inflation and real rate per currency (BIS). Context, not a signal.',
    inputSchema: {
      type: 'object',
      properties: { currency: { type: 'string', description: 'One currency, e.g. EUR; all when left out' } },
      additionalProperties: false,
    },
  },
  {
    name: 'day_journal',
    description: 'The trader\'s daily plans, routine checks, notes and missed trades (missed trades never count in statistics).',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', minimum: 1, maximum: 90, default: 14, description: 'How many most recent days' } },
      additionalProperties: false,
    },
  },
];

const r2 = (t) => {
  const risk = Math.abs(Number(t.entry) - Number(t.context?.initialSl ?? t.sl));
  if (!(risk > 0) || !Number.isFinite(Number(t.exit))) return null;
  return +((((Number(t.exit) - Number(t.entry)) * (t.side === 'SELL' ? -1 : 1)) / risk) + (Number(t.context?.swapR) || 0)).toFixed(2);
};

// store: { loadTrades({limit}), loadDays({limit}), recentNews(opts) } as in ./db/sqlite.js.
// market: the public-data fetchers (tests pass stand-ins).
export function createHandler(store, market = { cotReport, realRateTable }) {
  const closedTrades = async () => (await store.loadTrades({ limit: 5000 })).filter((t) => t.status === 'closed');
  const run = {
    async journal_summary() {
      const facts = journalFacts(await closedTrades());
      return facts ? `${NOTE}\n${facts}` : 'The journal has no closed trades yet.';
    },
    async breakdown({ by }) {
      if (!GROUPINGS[by]) throw new Error(`unknown grouping "${by}"`);
      return JSON.stringify({ by: GROUPINGS[by].label, groups: breakdown(await closedTrades(), by) });
    },
    async find_leaks() { return leaksText(findLeaks(await closedTrades())); },
    async edge_score() {
      // The paper account only: imports and replay practice are not the account.
      const own = (await closedTrades()).filter((t) => !['MT5 Import', 'File Import', 'Replay'].includes(t.source));
      return edgeText(edgeScore(own));
    },
    async list_trades({ limit = 30, symbol, status } = {}) {
      const n = Math.min(MAX_LIST, Math.max(1, Number(limit) || 30));
      const rows = (await store.loadTrades({ limit: 5000, status: status ?? null }))
        .filter((t) => !symbol || t.symbol === String(symbol).toUpperCase())
        .slice(0, n)
        .map((t) => ({
          id: t.id, symbol: t.symbol, side: t.side, status: t.status, source: t.source,
          openedAt: t.openedAt ? new Date(t.openedAt).toISOString() : null,
          closedAt: t.closedAt ? new Date(t.closedAt).toISOString() : null,
          entry: t.entry, sl: t.sl, tp: t.tp, exit: t.exit, pnl: t.pnl, r: r2(t), exitReason: t.exitReason,
          journal: t.journal ?? undefined,
        }));
      return JSON.stringify(rows);
    },
    async economic_calendar({ days = 7, impact, currency } = {}) {
      const now = Date.now() / 1000;
      const end = now + Math.min(14, Math.max(1, Number(days) || 7)) * 86400;
      const rows = (await store.recentNews({ limit: 1000, feed: 'calendar', impact: impact ?? null, currency: currency ?? null }))
        .filter((r) => r.kind === 'event' && r.time >= now - 6 * 3600 && r.time <= end)
        .sort((a, b) => a.time - b.time)
        .map((r) => ({
          time: new Date(r.time * 1000).toISOString(), currency: r.currency, title: r.title, impact: r.impact,
          forecast: r.estimate ?? undefined, previous: r.previous ?? undefined, actual: r.actual ?? undefined,
        }));
      return rows.length ? JSON.stringify(rows) : 'No archived calendar events in that window. Open FX Orbit\'s News page (with the bridge running) to pull the week\'s calendar.';
    },
    async market_context({ currency } = {}) {
      const ccy = currency ? String(currency).toUpperCase() : null;
      const [cot, real] = await Promise.all([
        market.cotReport().catch((err) => ({ error: err.message })),
        market.realRateTable().catch((err) => ({ error: err.message })),
      ]);
      const only = (o) => (o && ccy ? (o[ccy] ? { [ccy]: o[ccy] } : {}) : o);
      const positioning = cot.error ? { error: cot.error } : Object.fromEntries(Object.entries(only(cot.currencies) ?? {})
        .map(([c, v]) => [c, { ...v, weeks: undefined }]));
      return JSON.stringify({
        note: 'COT: CFTC futures, large speculators, released Fridays for the Tuesday before. Real rate = policy rate - consumer price inflation (BIS).',
        positioning,
        rates: real.error ? { error: real.error } : only(real.rates),
      });
    },
    async day_journal({ days = 14 } = {}) {
      const rows = (await store.loadDays({ limit: Math.min(90, Math.max(1, Number(days) || 14)) })) ?? [];
      const out = [];
      for (const r of rows) { try { out.push({ day: r.day, ...JSON.parse(r.data) }); } catch { /* bad row */ } }
      return out.length ? JSON.stringify(out) : 'No day journal entries yet.';
    },
  };

  return async function handle(msg) {
    const { id, method, params } = msg ?? {};
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
    if (msg?.jsonrpc !== '2.0' || typeof method !== 'string') return id === undefined ? null : fail(-32600, 'Invalid request');
    if (id === undefined) return null; // a notification (notifications/initialized, cancelled): nothing to answer
    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'fx-orbit', version: '1.0.0' },
          instructions: `${NOTE} Read-only: it cannot place, change or delete trades.`,
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        const fn = run[params?.name];
        if (!fn) return fail(-32602, `Unknown tool: ${params?.name}`);
        try {
          return reply({ content: [{ type: 'text', text: await fn(params?.arguments ?? {}) }], isError: false });
        } catch (err) {
          return reply({ content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true });
        }
      }
      default:
        return fail(-32601, `Method not found: ${method}`);
    }
  };
}

async function main() {
  const store = await import('./db/store.js');
  const handle = createHandler(store);
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const out = await handle(msg);
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  });
  console.error('[fx-orbit mcp] ready (read-only, stdio)');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main();
