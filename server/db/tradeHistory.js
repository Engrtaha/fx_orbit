// ── Trade history row mappers (table trade_history, see ./sqlite.js) ────────
// The terminal's real trade book — every manual, signal, news-desk and strategy
// trade, open or closed. The browser syncs its in-memory book to the archive and
// reloads it on startup, so history survives refreshes instead of being regenerated.

export const FIELDS = [
  { col: 'id', key: 'id' },
  { col: 'symbol', key: 'symbol' },
  { col: 'side', key: 'side' },
  { col: 'status', key: 'status' },
  { col: 'source', key: 'source' },
  { col: 'strategy_id', key: 'strategyId' },
  { col: 'lots', key: 'lots' },
  { col: 'entry', key: 'entry' },
  { col: 'sl', key: 'sl' },
  { col: 'tp', key: 'tp' },
  { col: '"exit"', key: 'exit' },
  { col: 'pips', key: 'pips' },
  { col: 'pnl', key: 'pnl' },
  { col: 'exit_reason', key: 'exitReason' },
  { col: 'note', key: 'note' },
  { col: 'opened_at', key: 'openedAt' },
  { col: 'closed_at', key: 'closedAt' },
  { col: 'max_hold_ms', key: 'maxHoldMs' },
  { col: 'context', key: 'context' },
  // JSON: the trader's own review (tags, mistakes, emotion, rules, notes).
  { col: 'journal', key: 'journal' },
];

// null/undefined/'' stay SQL NULL; a real 0 must never be swallowed into null.
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export const int = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
export const str = (v) => (v == null || v === '' ? null : String(v));
// The entry context is a small object; stored as JSON text (a TEXT column).
const json = (v) => {
  if (v == null || typeof v !== 'object') return null;
  // Over the cap it is dropped whole: a cut string would not parse back.
  try { const text = JSON.stringify(v); return text.length <= 8000 ? text : null; } catch { return null; }
};
const parseJson = (v) => {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
};

// Pure row mapper — one engine trade in, one parameter list out (same order as FIELDS).
export function tradeRow(trade) {
  return FIELDS.map(({ key }) => {
    const v = trade[key];
    if (key === 'id' || key === 'symbol' || key === 'side' || key === 'status') return str(v);
    if (key === 'openedAt' || key === 'closedAt' || key === 'maxHoldMs') return int(v);
    if (key === 'strategyId' || key === 'source' || key === 'exitReason' || key === 'note') return str(v);
    if (key === 'context' || key === 'journal') return json(v);
    return num(v);
  });
}

// Database row → the engine's camelCase trade shape.
export function tradeShape(row) {
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    status: row.status,
    source: row.source,
    strategyId: row.strategy_id,
    lots: row.lots,
    entry: row.entry,
    sl: row.sl,
    tp: row.tp,
    exit: row.exit,
    pips: row.pips,
    pnl: row.pnl,
    exitReason: row.exit_reason,
    note: row.note,
    openedAt: row.opened_at == null ? null : Number(row.opened_at),
    closedAt: row.closed_at == null ? null : Number(row.closed_at),
    maxHoldMs: row.max_hold_ms == null ? null : Number(row.max_hold_ms),
    context: parseJson(row.context),
    journal: parseJson(row.journal),
    // The row's version: the browser sends it back, and an older copy is refused.
    updatedAt: row.updated_at == null ? null : Number(row.updated_at),
  };
}
