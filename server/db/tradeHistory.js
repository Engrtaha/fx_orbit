// ── Trade history (PostgreSQL: public.trade_history) ─────────────────────────
// The terminal's real trade book — every manual, signal, news-desk and strategy
// trade, open or closed. The browser syncs its in-memory book here and reloads
// it on startup, so history survives refreshes instead of being regenerated.

import { query } from './index.js';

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
// The entry context is a small object; stored as JSON text so both stores
// (TEXT in SQLite and PostgreSQL) read it back the same way.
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
  };
}

function upsertSql(rows) {
  const width = FIELDS.length;
  const cols = FIELDS.map((f) => f.col).join(', ');
  const tuples = rows.map((_, r) => `(${Array.from({ length: width }, (_, c) => `$${r * width + c + 1}`).join(', ')})`);
  // context is never cleared by a row without it (a tab running older code), as in SQLite.
  const updates = FIELDS.filter((f) => f.col !== 'id')
    .map((f) => (f.col === 'context' || f.col === 'journal'
      ? `${f.col} = COALESCE(EXCLUDED.${f.col}, trade_history.${f.col})`
      : `${f.col} = EXCLUDED.${f.col}`)).join(', ');
  // A closed trade never reopens (see server/db/sqlite.js).
  return `INSERT INTO trade_history (${cols}) VALUES ${tuples.join(', ')}
    ON CONFLICT (id) DO UPDATE SET ${updates}, updated_at = now()
    WHERE NOT (trade_history.status = 'closed' AND EXCLUDED.status = 'open')`;
}

// Returns the number of trades written, or null when the database is unreachable.
export async function saveTrades(trades) {
  // One id twice in a chunk makes PostgreSQL refuse the whole upsert (21000).
  const valid = [...new Map((trades ?? [])
    .filter((t) => t?.id && t.symbol && t.side && t.status)
    .map((t) => [t.id, t])).values()];
  if (!valid.length) return 0;
  let stored = 0;
  for (let i = 0; i < valid.length; i += 200) {
    const chunk = valid.slice(i, i + 200);
    const res = await query(upsertSql(chunk), chunk.flatMap(tradeRow));
    if (!res) return stored || null;
    stored += chunk.length;
  }
  return stored;
}

export async function loadTrades({ limit = 500, status = null } = {}) {
  const params = [];
  let where = '';
  if (status) { params.push(String(status)); where = ` WHERE status = $${params.length}`; }
  params.push(Math.min(5000, Math.max(1, Number(limit) || 500)));
  const res = await query(
    `SELECT * FROM trade_history${where} ORDER BY opened_at DESC NULLS LAST LIMIT $${params.length}`,
    params,
  );
  return (res?.rows ?? []).map(tradeShape);
}

export async function tradeCount() {
  const res = await query('SELECT count(*)::int AS n FROM trade_history');
  return res?.rows?.[0]?.n ?? 0;
}

// ── Comments and screenshots on a trade (mentor review, F3/F4) ──────────────
export async function loadComments(tradeId) {
  const res = await query('SELECT * FROM trade_comments WHERE trade_id = $1 ORDER BY created_at', [String(tradeId)]);
  return (res?.rows ?? []).map((r) => ({ id: r.id, tradeId: r.trade_id, author: r.author, body: r.body, createdAt: Number(r.created_at) }));
}

export async function saveComment(c) {
  const res = await query('INSERT INTO trade_comments (id, trade_id, author, body, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING',
    [c.id, c.tradeId, c.author, c.body, c.createdAt]);
  return res ? 1 : null;
}

export async function loadShots(tradeId) {
  const res = await query('SELECT * FROM trade_shots WHERE trade_id = $1 ORDER BY created_at', [String(tradeId)]);
  return (res?.rows ?? []).map((r) => ({ id: r.id, tradeId: r.trade_id, data: r.data, caption: r.caption, createdAt: Number(r.created_at) }));
}

export async function saveShot(sh) {
  const res = await query('INSERT INTO trade_shots (id, trade_id, data, caption, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING',
    [sh.id, sh.tradeId, sh.data, sh.caption, sh.createdAt]);
  return res ? 1 : null;
}

// One trade's screenshots, or all of them when tradeId is null.
export async function shotCount(tradeId) {
  const res = tradeId == null
    ? await query('SELECT count(*)::int AS n FROM trade_shots')
    : await query('SELECT count(*)::int AS n FROM trade_shots WHERE trade_id = $1', [String(tradeId)]);
  return res?.rows?.[0]?.n ?? 0;
}

// ── Chart drawings (see server/db/sqlite.js) ────────────────────────────────
let lastStored = 0; // stored_at strictly increasing within this process
export async function saveDrawings(rows) {
  if (!rows?.length) return 0;
  let n = 0;
  for (const r of rows) {
    lastStored = Math.max(Date.now(), lastStored + 1);
    const res = await query(`INSERT INTO chart_drawings (id, symbol, data, updated_at, deleted, stored_at) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (id) DO UPDATE SET symbol = EXCLUDED.symbol, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at,
        deleted = EXCLUDED.deleted, stored_at = EXCLUDED.stored_at
      WHERE EXCLUDED.updated_at > chart_drawings.updated_at`, [r.id, r.symbol, r.data, r.updatedAt, !!r.deleted, lastStored]);
    if (!res) return n || null;
    n += res.rowCount ?? 0;
  }
  return n;
}

export async function loadDrawings({ since = 0, limit = 5000 } = {}) {
  const res = await query('SELECT * FROM chart_drawings WHERE stored_at > $1 ORDER BY stored_at, id LIMIT $2', [Number(since) || 0, limit]);
  return res ? res.rows.map((r) => ({
    id: r.id, symbol: r.symbol, data: r.data, updatedAt: Number(r.updated_at), deleted: !!r.deleted, storedAt: Number(r.stored_at),
  })) : null;
}

export async function drawingCount() {
  const res = await query('SELECT count(*)::int AS n FROM chart_drawings');
  return res?.rows?.[0]?.n ?? 0;
}
