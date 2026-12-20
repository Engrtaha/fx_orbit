// ── SQLite archive (data/fxorbit.db, committed with the repo) ────────────────
// The bridge's only store: the database is one file in the working tree, so every
// collaborator gets the same trade history through git — no database server to
// install or share. The news cache is a second, local file (NEWS_DB_FILE). ./store.js re-exports it. Uses Node's
// built-in node:sqlite (Node >= 22.13).
//
// Git cannot merge a binary file. Two people who both trade and both commit get
// a conflict on data/fxorbit.db, and taking either side drops the other side's
// new rows. Take turns: pull, run, commit, push.
//
// Journal mode DELETE (not WAL) keeps every committed write inside the .db
// itself, so the file in git is always complete with no -wal sidecar.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { FIELDS, tradeRow, tradeShape } from './tradeHistory.js';
import { COLS, newsRow } from './news.js';
import { HALAL } from '../../src/data/halal.js';

export const DB_FILE = process.env.FXORBIT_DB_FILE
  || path.resolve(path.dirname(fileURLToPath(import.meta.url)), HALAL ? '../../data/fxorbit-halal.db' : '../../data/fxorbit.db');
// The news cache: this machine's own, never committed (data/news.db is in
// .gitignore). Each machine fetches its own headlines; sharing them made the
// committed file mostly news, re-committed whole on every sync.
export const NEWS_DB_FILE = process.env.FXORBIT_NEWS_DB_FILE || path.join(path.dirname(DB_FILE), 'news.db');
// shortcut: keeps the newest 5000 news items so the news cache stays small;
// raise it if older headlines matter.
export const MAX_NEWS = 5000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS trade_history (
  id          TEXT PRIMARY KEY,
  symbol      TEXT NOT NULL,
  side        TEXT NOT NULL,
  status      TEXT NOT NULL,
  source      TEXT,
  strategy_id TEXT,
  lots        REAL,
  entry       REAL,
  sl          REAL,
  tp          REAL,
  "exit"      REAL,
  pips        REAL,
  pnl         REAL,
  exit_reason TEXT,
  note        TEXT,
  opened_at   INTEGER,
  closed_at   INTEGER,
  max_hold_ms INTEGER,
  context     TEXT,  -- JSON: why the trade was taken
  updated_at  INTEGER NOT NULL,
  journal     TEXT   -- JSON: the trader's review (tags, mistakes, emotion, rules, notes)
);
CREATE INDEX IF NOT EXISTS trade_history_opened_idx ON trade_history (opened_at DESC);
CREATE INDEX IF NOT EXISTS trade_history_status_idx ON trade_history (status);

-- A mentor's or trader's comments on a trade, and chart screenshots (JPEG data
-- URLs, downscaled and capped by the bridge). Rows are only ever added, so a
-- git merge keeps both sides' (scripts/merge-db.mjs).
CREATE TABLE IF NOT EXISTS trade_comments (
  id         TEXT PRIMARY KEY,
  trade_id   TEXT NOT NULL,
  author     TEXT,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_comments_trade_idx ON trade_comments (trade_id);
CREATE TABLE IF NOT EXISTS trade_shots (
  id         TEXT PRIMARY KEY,
  trade_id   TEXT NOT NULL,
  data       TEXT NOT NULL,
  caption    TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_shots_trade_idx ON trade_shots (trade_id);

-- Trades removed on purpose. A browser tab opened before the delete still holds
-- the row in memory and re-sends the whole book every 10 s, which brought a
-- deleted trade straight back; saveTrades skips every id listed here.
CREATE TABLE IF NOT EXISTS deleted_trades (
  id         TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL,
  reason     TEXT
);

-- Chart drawings shared between collaborators (JSON in data). A delete stays as
-- a row with deleted = 1 so it travels like an edit; the newest updated_at
-- (ms, the editor's clock) wins, here and in scripts/merge-db.mjs. stored_at is
-- when this file took the row (this machine's clock, set by the bridge and the
-- merge driver): the browser pulls by it, so rows a git pull brings in, which
-- keep the collaborator's older updated_at, are still picked up.
CREATE TABLE IF NOT EXISTS chart_drawings (
  id         TEXT PRIMARY KEY,
  symbol     TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0,
  stored_at  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS chart_drawings_stored_idx ON chart_drawings (stored_at);

CREATE TABLE IF NOT EXISTS day_journal (
  day        TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

// Upserts skip rows whose values did not change. The browser re-sends the whole
// book every 10 s and the news poll re-sends 200 items; without the WHERE guard
// every pass would rewrite the file and leave it modified in git.
// `keep` columns are never cleared by a row that has no value for them: a tab
// still running code from before the context column sends none, and must not
// wipe the context (and rewrite the file every 10 s fighting a newer tab).
function upsertSql(table, cols, extraInsert, extraUpdate, keep = [], guard = '') {
  const sets = cols.filter((c) => c !== 'id');
  const val = (c) => (keep.includes(c) ? `COALESCE(excluded.${c}, ${table}.${c})` : `excluded.${c}`);
  return `INSERT INTO ${table} (${[...cols, extraInsert].join(', ')})
    VALUES (${[...cols, extraInsert].map(() => '?').join(', ')})
    ON CONFLICT(id) DO UPDATE SET ${sets.map((c) => `${c} = ${val(c)}`).join(', ')}${extraUpdate}
    WHERE (${sets.map((c) => `${table}.${c} IS NOT ${val(c)}`).join(' OR ')})${guard}`;
}
const TRADE_COLS = FIELDS.map((f) => f.col);
// A closed trade never reopens: the engine never does that, so an open copy is
// a stale tab (or one left open across a git pull) re-sending its old book.
// Nor does an older copy replace a newer one: the browser sends the version it
// loaded and bumps it only when it changed the trade (persistence.syncTrades).
const TRADE_UPSERT = upsertSql('trade_history', TRADE_COLS, 'updated_at', ', updated_at = excluded.updated_at', ['context', 'journal'],
  " AND NOT (trade_history.status = 'closed' AND excluded.status = 'open') AND excluded.updated_at > trade_history.updated_at");
// saved_at is the first time the desk saw the item, so an update never touches it.
const NEWS_SCHEMA = `
CREATE TABLE IF NOT EXISTS news_items (
  id         TEXT PRIMARY KEY,
  kind       TEXT,
  feed       TEXT,
  time       INTEGER NOT NULL,
  title      TEXT NOT NULL,
  summary    TEXT,
  url        TEXT,
  source     TEXT,
  impact     TEXT,
  sentiment  TEXT,
  confidence INTEGER,
  currencies TEXT,  -- JSON array
  topics     TEXT,  -- JSON array
  currency   TEXT,
  actual     TEXT,
  estimate   TEXT,
  previous   TEXT,
  unit       TEXT,
  saved_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS news_items_time_idx ON news_items (time DESC);
CREATE INDEX IF NOT EXISTS news_items_feed_idx ON news_items (feed);
`;
const NEWS_UPSERT = upsertSql('news_items', COLS, 'saved_at', '');
// High-impact calendar events are never pruned (~250 a year): backtests read
// them to pause entries around releases the way live trading does.
const NEWS_PRUNE = `DELETE FROM news_items WHERE NOT (COALESCE(kind, '') = 'event' AND COALESCE(impact, '') = 'high') AND id NOT IN
  (SELECT id FROM news_items ORDER BY time DESC LIMIT ${MAX_NEWS})`;

// Columns added after a file may already be committed: SQLite has no
// ADD COLUMN IF NOT EXISTS, so read the table first. A pulled older file gets
// upgraded on its first open.
const ADDED_COLUMNS = [['trade_history', 'context', 'TEXT'], ['trade_history', 'journal', 'TEXT']];
function migrate(db) {
  for (const [table, col, type] of ADDED_COLUMNS) {
    const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
    if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

let status = 'unknown';

export const dbStatus = () => status;

// The file is opened for each operation and closed straight after. Windows will
// not let `git pull` replace a file another process holds open, and on macOS or
// Linux the pull would swap in a new file while writes kept landing in the old,
// orphaned one. Closed between calls, the bridge always sees what git checked
// out. Opening a local SQLite file takes about a millisecond.
// Returns fn's result, or null when the database cannot be used — callers treat
// null as "not persisted", so the bridge never 500s over the archive.
function withDb(fn) {
  let db = null;
  try {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    db = new DatabaseSync(DB_FILE);
    db.exec(`PRAGMA journal_mode = DELETE; PRAGMA busy_timeout = 3000; ${SCHEMA}`);
    migrate(db);
    try { moveNewsOut(db); } catch (err) { console.warn(`[db] news left in place — ${err.message}`); } // never costs the trade archive
    const out = fn(db);
    status = 'up';
    return out;
  } catch (err) {
    status = 'down';
    console.warn(`[db] SQLite unavailable — ${err.message}`);
    return null;
  } finally {
    try { db?.close(); } catch { /* already closed */ }
  }
}

// The news cache, opened like the trade archive (per call, then closed).
function withNewsDb(fn) {
  let db = null;
  try {
    fs.mkdirSync(path.dirname(NEWS_DB_FILE), { recursive: true });
    db = new DatabaseSync(NEWS_DB_FILE);
    db.exec(`PRAGMA journal_mode = DELETE; PRAGMA busy_timeout = 3000; ${NEWS_SCHEMA}`);
    return fn(db);
  } catch (err) {
    console.warn(`[db] news cache unavailable — ${err.message}`);
    return null;
  } finally {
    try { db?.close(); } catch { /* already closed */ }
  }
}

// A shared file from before the news moved out (or merged from one) still holds
// news_items: its rows go to this machine's cache, the table goes, and the file
// is compacted, so the next commit carries only the shared book.
function moveNewsOut(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'news_items'").get()) return;
  withNewsDb(() => null); // the cache and its table exist before rows go in
  const cols = db.prepare('PRAGMA table_info(news_items)').all().map((c) => `"${c.name}"`).filter((c) => [...COLS, 'saved_at'].includes(c.slice(1, -1))).join(', ');
  db.prepare('ATTACH DATABASE ? AS news').run(NEWS_DB_FILE);
  let kept;
  try {
    // Plain INSERT for new ids: OR IGNORE would also skip a row that breaks a
    // NOT NULL column, and the drop below would lose it.
    if (cols) db.exec(`INSERT INTO news.news_items (${cols}) SELECT ${cols} FROM main.news_items WHERE id NOT IN (SELECT id FROM news.news_items)`);
    const missing = db.prepare('SELECT count(*) AS n FROM main.news_items WHERE id NOT IN (SELECT id FROM news.news_items)').get().n;
    kept = missing === 0;
  } finally {
    db.exec('DETACH DATABASE news');
  }
  if (!kept) throw new Error('news rows did not all reach the news cache; the shared file keeps them');
  db.exec('DROP TABLE main.news_items');
  db.exec('VACUUM');
  console.log(`[db] news moved to this machine's cache (${NEWS_DB_FILE}); ${DB_FILE} keeps the shared book only`);
}

function inTransaction(d, fn) {
  d.exec('BEGIN');
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

export async function initDb() {
  withDb(() => null);
  if (status === 'up') console.log(`[db] SQLite ready — ${DB_FILE}`);
  return status;
}

// Nothing stays open between calls (see withDb).
export async function closeDb() {}

// Returns the number of trades accepted, or null when the database is unusable.
export async function saveTrades(trades) {
  const valid = (trades ?? []).filter((t) => t?.id && t.symbol && t.side && t.status);
  if (!valid.length) return 0;
  const now = Date.now();
  return withDb((d) => {
    const gone = new Set(d.prepare('SELECT id FROM deleted_trades').all().map((r) => r.id));
    const keep = valid.filter((t) => !gone.has(String(t.id)));
    const stmt = d.prepare(TRADE_UPSERT);
    // A client without versions (an older build, a script) counts as newest.
    inTransaction(d, () => { for (const t of keep) stmt.run(...tradeRow(t), Number(t.updatedAt) > 0 ? Math.round(Number(t.updatedAt)) : now); });
    return keep.length;
  });
}

// Removes a trade for good: deletes the row and records the id so a stale
// browser book cannot write it back. Returns whether a row was removed.
export async function deleteTrade(id, reason = null) {
  return withDb((d) => inTransaction(d, () => {
    const removed = d.prepare('DELETE FROM trade_history WHERE id = ?').run(String(id)).changes > 0;
    d.prepare('INSERT INTO deleted_trades (id, deleted_at, reason) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING')
      .run(String(id), Date.now(), reason == null ? null : String(reason));
    return removed;
  }));
}

// The database file's identity: the same while the bridge writes to it, new when
// git (a pull, npm run db:sync) puts another file in its place. Pages compare it
// to learn their book is behind (persistence.syncTrades).
export function fileStamp() {
  try {
    const st = fs.statSync(DB_FILE, { bigint: true });
    return `${st.ino}-${st.birthtimeNs}`;
  } catch {
    return null;
  }
}

export async function deletedTradeIds() {
  return withDb((d) => d.prepare('SELECT id FROM deleted_trades').all().map((r) => r.id)) ?? [];
}

export async function loadTrades({ limit = 500, status: want = null } = {}) {
  const n = Math.min(5000, Math.max(1, Number(limit) || 500));
  const rows = withDb((d) => (want
    ? d.prepare('SELECT * FROM trade_history WHERE status = ? ORDER BY opened_at IS NULL, opened_at DESC LIMIT ?').all(String(want), n)
    : d.prepare('SELECT * FROM trade_history ORDER BY opened_at IS NULL, opened_at DESC LIMIT ?').all(n)));
  return (rows ?? []).map(tradeShape);
}

export async function tradeCount() {
  return withDb((d) => d.prepare('SELECT count(*) AS n FROM trade_history').get().n) ?? 0;
}

// Arrays are stored as JSON text; `savedAt` (epoch ms) lets an import keep the
// original first-seen time.
export async function saveNewsItems(items) {
  const valid = (items ?? []).filter((i) => i?.id && i.title && i.time);
  if (!valid.length) return 0;
  const now = Date.now();
  return withNewsDb((d) => {
    const stmt = d.prepare(NEWS_UPSERT);
    inTransaction(d, () => {
      for (const item of valid) {
        const row = newsRow(item).map((v) => (Array.isArray(v) ? JSON.stringify(v) : v));
        stmt.run(...row, Number(item.savedAt) || now);
      }
      if (d.prepare('SELECT count(*) AS n FROM news_items').get().n > MAX_NEWS) d.exec(NEWS_PRUNE);
    });
    return valid.length;
  });
}

const parseList = (v) => { try { return JSON.parse(v ?? '[]'); } catch { return []; } };

export async function recentNews({ limit = 100, feed = null, currency = null, impact = null } = {}) {
  const where = [];
  const params = [];
  if (feed) { where.push('feed = ?'); params.push(String(feed)); }
  if (impact) { where.push('impact = ?'); params.push(String(impact)); }
  if (currency) {
    where.push('EXISTS (SELECT 1 FROM json_each(news_items.currencies) WHERE value = ?)');
    params.push(String(currency).toUpperCase());
  }
  params.push(Math.min(1000, Math.max(1, Number(limit) || 100)));
  const rows = withNewsDb((d) => d.prepare(
    `SELECT * FROM news_items${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY time DESC LIMIT ?`,
  ).all(...params));
  return (rows ?? []).map((r) => ({
    ...r,
    currencies: parseList(r.currencies),
    topics: parseList(r.topics),
    saved_at: new Date(r.saved_at).toISOString(),
  }));
}

// Deletes rows of one calendar source (id prefix) inside [from, to] whose ids
// the latest pull no longer lists: the old times of rescheduled events.
export async function pruneCalendar(prefix, keepIds, from, to) {
  const keep = new Set(keepIds);
  return withNewsDb((d) => {
    const rows = d.prepare("SELECT id FROM news_items WHERE kind = 'event' AND id LIKE ? AND time BETWEEN ? AND ?")
      .all(`${prefix}%`, from, to);
    const gone = rows.map((r) => r.id).filter((id) => !keep.has(id));
    if (!gone.length) return 0;
    const del = d.prepare('DELETE FROM news_items WHERE id = ?');
    inTransaction(d, () => { for (const id of gone) del.run(id); });
    return gone.length;
  }) ?? 0;
}

export async function newsCount() {
  return withNewsDb((d) => d.prepare('SELECT count(*) AS n FROM news_items').get().n) ?? 0;
}

// ── Comments and screenshots on a trade (mentor review) ─────────────────────
export async function loadComments(tradeId) {
  const rows = withDb((d) => d.prepare('SELECT * FROM trade_comments WHERE trade_id = ? ORDER BY created_at').all(String(tradeId)));
  return (rows ?? []).map((r) => ({ id: r.id, tradeId: r.trade_id, author: r.author, body: r.body, createdAt: r.created_at }));
}

export async function saveComment(c) {
  return withDb((d) => d.prepare('INSERT OR IGNORE INTO trade_comments (id, trade_id, author, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(c.id, c.tradeId, c.author, c.body, c.createdAt).changes);
}

export async function loadShots(tradeId) {
  const rows = withDb((d) => d.prepare('SELECT * FROM trade_shots WHERE trade_id = ? ORDER BY created_at').all(String(tradeId)));
  return (rows ?? []).map((r) => ({ id: r.id, tradeId: r.trade_id, data: r.data, caption: r.caption, createdAt: r.created_at }));
}

export async function saveShot(sh) {
  return withDb((d) => d.prepare('INSERT OR IGNORE INTO trade_shots (id, trade_id, data, caption, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(sh.id, sh.tradeId, sh.data, sh.caption, sh.createdAt).changes);
}

// One trade's screenshots, or all of them when tradeId is null.
export async function shotCount(tradeId) {
  return withDb((d) => (tradeId == null
    ? d.prepare('SELECT count(*) AS n FROM trade_shots').get().n
    : d.prepare('SELECT count(*) AS n FROM trade_shots WHERE trade_id = ?').get(String(tradeId)).n)) ?? 0;
}

// ── Chart drawings (shared between collaborators) ───────────────────────────
// rows: [{id, symbol, data (JSON text), updatedAt, deleted}], checked by the
// bridge. Only a newer row replaces a stored one, so a resend changes nothing
// (and leaves the committed file alone). Returns rows written, or null.
export async function saveDrawings(rows) {
  if (!rows?.length) return 0;
  return withDb((d) => inTransaction(d, () => {
    const st = d.prepare(`INSERT INTO chart_drawings (id, symbol, data, updated_at, deleted, stored_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET symbol = excluded.symbol, data = excluded.data, updated_at = excluded.updated_at,
        deleted = excluded.deleted, stored_at = excluded.stored_at
      WHERE excluded.updated_at > chart_drawings.updated_at`);
    let n = 0;
    const now = storedNow();
    for (const r of rows) n += Number(st.run(r.id, r.symbol, r.data, r.updatedAt, r.deleted ? 1 : 0, now).changes);
    return n;
  }));
}

// Rows this file took after `since` (stored_at, ms), in that order, so a
// capped page continues from its last row; null when the file is unusable.
export async function loadDrawings({ since = 0, limit = 5000 } = {}) {
  const rows = withDb((d) => d.prepare('SELECT * FROM chart_drawings WHERE stored_at > ? ORDER BY stored_at, id LIMIT ?')
    .all(Number(since) || 0, limit));
  return rows?.map((r) => ({
    id: r.id, symbol: r.symbol, data: r.data, updatedAt: Number(r.updated_at), deleted: !!r.deleted, storedAt: Number(r.stored_at),
  })) ?? null;
}

// Strictly increasing within this process: two saves in one millisecond must
// not share a stored_at, or a pull that ends between them would skip one.
let lastStored = 0;
function storedNow() {
  lastStored = Math.max(Date.now(), lastStored + 1);
  return lastStored;
}

// ── Day journal (History → Trading day) ─────────────────────────────────────
// rows: [{day: 'YYYY-MM-DD', data (JSON text), updatedAt}], checked by the
// bridge. Only a newer copy replaces a stored day. Returns rows written, or null.
export async function saveDays(rows) {
  if (!rows?.length) return 0;
  return withDb((d) => inTransaction(d, () => {
    const st = d.prepare(`INSERT INTO day_journal (day, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
      WHERE excluded.updated_at > day_journal.updated_at`);
    let n = 0;
    for (const r of rows) n += Number(st.run(r.day, r.data, r.updatedAt).changes);
    return n;
  }));
}

// Newest days first; null when the file is unusable.
export async function loadDays({ limit = 1000 } = {}) {
  const rows = withDb((d) => d.prepare('SELECT * FROM day_journal ORDER BY day DESC LIMIT ?').all(Math.min(1000, Math.max(1, Number(limit) || 1000))));
  return rows?.map((r) => ({ day: r.day, data: r.data, updatedAt: Number(r.updated_at) })) ?? null;
}

export async function drawingCount() {
  return withDb((d) => d.prepare('SELECT count(*) AS n FROM chart_drawings').get().n) ?? 0;
}
