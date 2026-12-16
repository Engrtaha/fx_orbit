// ── Export (History → Export) ────────────────────────────────────────────────
// Trades as CSV, with headers the app's own import reads back (fileImport.js
// one-row-per-trade), and the whole journal (trades, day journal, routine) as
// JSON. Both are written in the browser and downloaded; nothing is sent.

import { tradeR } from './tradeStats.js';

const iso = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString().replace('.000Z', 'Z') : '');
const cell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const COLUMNS = [
  ['ID', (t) => t.id],
  ['Symbol', (t) => t.symbol],
  ['Side', (t) => t.side],
  ['Status', (t) => t.status],
  ['Source', (t) => t.source],
  ['Open Time', (t) => iso(t.openedAt)],
  ['Close Time', (t) => iso(t.closedAt)],
  ['Entry Price', (t) => t.entry],
  ['Exit Price', (t) => t.exit],
  ['Stop Loss', (t) => t.context?.initialSl ?? t.sl],
  ['Take Profit', (t) => t.tp],
  ['Volume', (t) => t.lots],
  ['Pips', (t) => t.pips],
  ['Net', (t) => t.pnl],
  ['R', (t) => { const r = tradeR(t); return r == null ? '' : r.toFixed(2); }],
  ['Exit Reason', (t) => t.exitReason],
  ['Setup', (t) => t.context?.setup],
  ['Rules Followed', (t) => (t.journal?.rulesFollowed == null ? '' : t.journal.rulesFollowed ? 'yes' : 'no')],
  ['Mistakes', (t) => (t.journal?.mistakes ?? []).join('; ')],
  ['Emotion', (t) => t.journal?.emotion],
  ['Tags', (t) => (t.journal?.tags ?? []).join('; ')],
  ['Notes', (t) => t.journal?.notes],
];

export function tradesCsv(trades) {
  const rows = [...(trades ?? [])].sort((a, b) => (Number(a.openedAt) || 0) - (Number(b.openedAt) || 0));
  return [COLUMNS.map(([h]) => h).join(','), ...rows.map((t) => COLUMNS.map(([, f]) => cell(f(t))).join(','))].join('\n') + '\n';
}

export function journalJson({ trades = [], days = {}, routine = [], exportedAt = Date.now() }) {
  return JSON.stringify({ app: 'fx_orbit', version: 1, exportedAt: iso(exportedAt), routine, days, trades }, null, 1);
}
