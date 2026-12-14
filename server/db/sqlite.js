// ── SQLite archive (data/fxorbit.db, committed with the repo) ────────────────
// The default store: the database is one file in the working tree, so every
// collaborator gets the same trade history and news archive through git — no
// database server to install or share. Same exports as the PostgreSQL modules;
// ./store.js picks one. Uses Node's built-in node:sqlite (Node >= 22.13).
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

export const DB_FILE = process.env.FXORBIT_DB_FILE
  || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/fxorbit.db');
// shortcut: keeps the newest 5000 news items so the committed file stays small;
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
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_history_opened_idx ON trade_history (opened_at DESC);
CREATE INDEX IF NOT EXISTS trade_history_status_idx ON trade_history (status);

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

// Upserts skip rows whose values did not change. The browser re-sends the whole
// book every 10 s and the news poll re-sends 200 items; without the WHERE guard
// every pass would rewrite the file and leave it modified in git.
function upsertSql(table, cols, extraInsert, extraUpdate) {
  const sets = cols.filter((c) => c !== 'id');
  return `INSERT INTO ${table} (${[...cols, extraInsert].join(', ')})
    VALUES (${[...cols, extraInsert].map(() => '?').join(', ')})
    ON CONFLICT(id) DO UPDATE SET ${sets.map((c) => `${c} = excluded.${c}`).join(', ')}${extraUpdate}
    WHERE ${sets.map((c) => `${table}.${c} IS NOT excluded.${c}`).join(' OR ')}`;
}
const TRADE_COLS = FIELDS.map((f) => f.col);
const TRADE_UPSERT = upsertSql('trade_history', TRADE_COLS, 'updated_at', ', updated_at = excluded.updated_at');
// saved_at is the first time the desk saw the item, so an update never touches it.
const NEWS_UPSERT = upsertSql('news_items', COLS, 'saved_at', '');
const NEWS_PRUNE = `DELETE FROM news_items WHERE id NOT IN
  (SELECT id FROM news_items ORDER BY time DESC LIMIT ${MAX_NEWS})`;

let status = 'unknown';

export const dbStatus = () => status;

// The file is opened for each operation and closed straight after. Windows will
// not let `git pull` replace a file another process holds open, and on macOS or
// Linux the pull would swap in a new file while writes kept landing in the old,
// orphaned one. Closed between calls, the bridge always sees what git checked
// out. Opening a local SQLite file takes about a millisecond.
// Returns fn's result, or null when the database cannot be used — callers treat
// null as "not persisted", the same contract as the PostgreSQL store.
function withDb(fn) {
  let db = null;
  try {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    db = new DatabaseSync(DB_FILE);
    db.exec(`PRAGMA journal_mode = DELETE; PRAGMA busy_timeout = 3000; ${SCHEMA}`);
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
    const stmt = d.prepare(TRADE_UPSERT);
    inTransaction(d, () => { for (const t of valid) stmt.run(...tradeRow(t), now); });
    return valid.length;
  });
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
  return withDb((d) => {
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

export async function recentNews({ limit = 100, feed = null, currency = null } = {}) {
  const where = [];
  const params = [];
  if (feed) { where.push('feed = ?'); params.push(String(feed)); }
  if (currency) {
    where.push('EXISTS (SELECT 1 FROM json_each(news_items.currencies) WHERE value = ?)');
    params.push(String(currency).toUpperCase());
  }
  params.push(Math.min(1000, Math.max(1, Number(limit) || 100)));
  const rows = withDb((d) => d.prepare(
    `SELECT * FROM news_items${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY time DESC LIMIT ?`,
  ).all(...params));
  return (rows ?? []).map((r) => ({
    ...r,
    currencies: parseList(r.currencies),
    topics: parseList(r.topics),
    saved_at: new Date(r.saved_at).toISOString(),
  }));
}

export async function newsCount() {
  return withDb((d) => d.prepare('SELECT count(*) AS n FROM news_items').get().n) ?? 0;
}
