// ── FxOrbit PostgreSQL persistence ───────────────────────────────────────────
// One shared connection pool + schema for the two archives the terminal keeps:
//   server/db/news.js         → every news/calendar item the desk has seen
//   server/db/tradeHistory.js → every trade, open and closed
//
// Local setup, once:
//   macOS (Homebrew):  brew install postgresql@17 && brew services start postgresql@17
//                      createdb fxorbit
//   Debian / Ubuntu:   sudo -u postgres psql -c "CREATE ROLE $USER LOGIN"
//                      sudo -u postgres psql -c "CREATE DATABASE fxorbit OWNER $USER"
//
// Connection string: DATABASE_URL, e.g. postgres://user:pass@localhost:5432/fxorbit.
// Without it the bridge connects as the current OS user, no password: through the
// local Unix socket when there is one (Debian/Ubuntu authenticate that by OS user,
// while their TCP localhost demands a password the bridge never has), else over
// TCP localhost (Homebrew trusts it). The bridge stays fully functional when
// Postgres is down — it just runs memory-only and retries the connection on a
// backoff, so restarting the database needs no bridge restart.

import fs from 'node:fs';
import pg from 'pg';

const { Pool } = pg;

const PG_SOCKET_DIRS = ['/var/run/postgresql', '/tmp'];
const socketDir = PG_SOCKET_DIRS.find((d) => fs.existsSync(`${d}/.s.PGSQL.5432`));
const osUser = encodeURIComponent(process.env.USER || 'postgres');

export const DATABASE_URL = process.env.DATABASE_URL
  || (socketDir
    ? `postgres://${osUser}@${encodeURIComponent(socketDir)}/fxorbit`
    : `postgres://${osUser}@localhost:5432/fxorbit`);

const RETRY_MS = 30_000;

const pool = new Pool({ connectionString: DATABASE_URL, max: 5, connectionTimeoutMillis: 4000 });
pool.on('error', () => { status = 'down'; }); // idle client died — re-probed on next query

let status = 'unknown';
let ready = false;
let lastAttempt = 0;

export const dbStatus = () => status;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS trade_history (
  id          TEXT PRIMARY KEY,
  symbol      TEXT NOT NULL,
  side        TEXT NOT NULL,
  status      TEXT NOT NULL,
  source      TEXT,
  strategy_id TEXT,
  lots        DOUBLE PRECISION,
  entry       DOUBLE PRECISION,
  sl          DOUBLE PRECISION,
  tp          DOUBLE PRECISION,
  "exit"      DOUBLE PRECISION,
  pips        DOUBLE PRECISION,
  pnl         DOUBLE PRECISION,
  exit_reason TEXT,
  note        TEXT,
  opened_at   BIGINT,
  closed_at   BIGINT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trade_history_opened_idx ON trade_history (opened_at DESC);
CREATE INDEX IF NOT EXISTS trade_history_status_idx ON trade_history (status);
-- Added after the first release: how long the trade may stay open (time stop).
-- ADD COLUMN IF NOT EXISTS upgrades an existing archive — and a database seeded
-- from an older snapshot — in place.
ALTER TABLE trade_history ADD COLUMN IF NOT EXISTS max_hold_ms BIGINT;
-- Why each trade was taken (JSON text): market state, setup, AI vs engine, news.
ALTER TABLE trade_history ADD COLUMN IF NOT EXISTS context TEXT;
ALTER TABLE trade_history ADD COLUMN IF NOT EXISTS journal TEXT;
CREATE TABLE IF NOT EXISTS trade_comments (
  id TEXT PRIMARY KEY, trade_id TEXT NOT NULL, author TEXT, body TEXT NOT NULL, created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_comments_trade_idx ON trade_comments (trade_id);
CREATE TABLE IF NOT EXISTS trade_shots (
  id TEXT PRIMARY KEY, trade_id TEXT NOT NULL, data TEXT NOT NULL, caption TEXT, created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_shots_trade_idx ON trade_shots (trade_id);
CREATE TABLE IF NOT EXISTS chart_drawings (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, data TEXT NOT NULL, updated_at BIGINT NOT NULL, deleted BOOLEAN NOT NULL DEFAULT false,
  stored_at BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS chart_drawings_stored_idx ON chart_drawings (stored_at);

CREATE TABLE IF NOT EXISTS news_items (
  id         TEXT PRIMARY KEY,
  kind       TEXT,
  feed       TEXT,
  time       BIGINT NOT NULL,
  title      TEXT NOT NULL,
  summary    TEXT,
  url        TEXT,
  source     TEXT,
  impact     TEXT,
  sentiment  TEXT,
  confidence INTEGER,
  currencies TEXT[],
  topics     TEXT[],
  currency   TEXT,
  actual     TEXT,
  estimate   TEXT,
  previous   TEXT,
  unit       TEXT,
  saved_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS news_items_time_idx ON news_items (time DESC);
CREATE INDEX IF NOT EXISTS news_items_feed_idx ON news_items (feed);
`;

async function rawQuery(text, params) {
  if (status === 'down' && Date.now() - lastAttempt < RETRY_MS) return null;
  lastAttempt = Date.now();
  try {
    const res = await pool.query(text, params);
    status = 'up';
    return res;
  } catch (err) {
    // Only an outage backs off for RETRY_MS. A bad query (a malformed row, a
    // constraint) used to mark the whole archive down for 30 s and drop every
    // other write in that window.
    if (!isOutage(err)) {
      // 42P01 undefined table: the tables were dropped under a running bridge
      // (docker compose down -v); create them again on the next query.
      if (err?.code === '42P01') ready = false;
      console.warn(`[db] query failed — ${err.message}`);
      return null;
    }
    status = 'down';
    console.warn(`[db] PostgreSQL unavailable — ${err.message}`);
    return null;
  }
}

// SQLSTATE classes that mean the server cannot be used, not that one statement
// was wrong: 08 connection, 28 auth, 3D unknown database, 53 resources,
// 57 shutdown. Errors without a SQLSTATE (ECONNREFUSED, timeouts) are outages.
export const isOutage = (err) => {
  const code = String(err?.code ?? '');
  return !/^[0-9A-Z]{5}$/.test(code) || /^(?:08|28|3D|53|57)/.test(code);
};

// Creates the tables on first use and again after any outage that dropped them.
async function ensureSchema() {
  if (ready) return true;
  const res = await rawQuery(SCHEMA);
  if (res) {
    ready = true;
    console.log(`[db] PostgreSQL ready — ${DATABASE_URL.replace(/\/\/[^@]*@/, '//***@')}`);
  }
  return ready;
}

// Returns a pg result, or null when the database is unreachable — callers must
// treat null as "not persisted" rather than an error, so the bridge never 500s
// just because Postgres is stopped.
export async function query(text, params) {
  if (!(await ensureSchema())) return null;
  return rawQuery(text, params);
}

// Rows come back with quoted identifiers for mixed-case columns; callers read
// the lowercase names exactly as declared in the schema above.
export async function initDb() {
  await ensureSchema();
  return status;
}

export async function closeDb() {
  ready = false;
  await pool.end().catch(() => { /* already closed */ });
}
