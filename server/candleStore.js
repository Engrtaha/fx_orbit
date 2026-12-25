// ── Saved price history ──────────────────────────────────────────────────────
// Closed bars the bridge has fetched, kept in a local SQLite file so a backtest,
// a track record or Claude Code reads the same bars every time, offline too,
// and the history grows past what a feed serves in one request (TradingView:
// 5,000 bars). This machine's own, never committed (data/history.db is in
// .gitignore): it is tens of megabytes and any machine can download it again.
// One series per instrument, timeframe and source, because two venues' prices
// for one instrument must not be mixed into one series.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './db/sqlite.js';

export const HISTORY_DB_FILE = process.env.FXORBIT_HISTORY_DB_FILE || path.join(path.dirname(DB_FILE), 'history.db');
export const TF_SEC = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1H': 3600, '4H': 14400, '1D': 86400 };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS candles (
  symbol TEXT NOT NULL,
  tf     TEXT NOT NULL,
  source TEXT NOT NULL,
  time   INTEGER NOT NULL, -- the bar's open, seconds
  open   REAL NOT NULL,
  high   REAL NOT NULL,
  low    REAL NOT NULL,
  close  REAL NOT NULL,
  volume REAL,
  spread REAL,             -- ask - bid at the close, where the source has it
  PRIMARY KEY (symbol, tf, source, time)
) WITHOUT ROWID;
-- When a series was last brought up to date (ms), whether or not it grew.
CREATE TABLE IF NOT EXISTS candle_sync (
  symbol    TEXT NOT NULL,
  tf        TEXT NOT NULL,
  source    TEXT NOT NULL,
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (symbol, tf, source)
) WITHOUT ROWID;
`;

const num = (v) => (Number.isFinite(Number(v)) && v != null ? Number(v) : null);

// Opens the file and returns its operations. readOnly: for a second process
// (the MCP server) that must never create or change it; throws when the file
// is not there yet.
export function openCandleStore(file = HISTORY_DB_FILE, { readOnly = false } = {}) {
  if (!readOnly && file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { readOnly });
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!readOnly) db.exec(`PRAGMA journal_mode = DELETE; ${SCHEMA}`);
  const key = 'symbol = ? AND tf = ? AND source = ?';

  return {
    // Keeps the CLOSED bars of `bars` (a bar still forming would be saved with
    // a close it does not end on) and marks the series as synced now. A bar
    // already saved is overwritten: sources revise their last bars. Returns how
    // many were written.
    save(symbol, tf, source, bars, now = Date.now()) {
      const step = TF_SEC[tf];
      if (!step) throw new Error(`no saved history for timeframe "${tf}"`);
      const lastClosed = Math.floor(now / 1000) - step;
      const put = db.prepare(`INSERT INTO candles (symbol, tf, source, time, open, high, low, close, volume, spread)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (symbol, tf, source, time) DO UPDATE SET
          open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
          volume = excluded.volume, spread = excluded.spread`);
      let n = 0;
      db.exec('BEGIN');
      try {
        for (const c of bars ?? []) {
          const row = [c?.time, c?.open, c?.high, c?.low, c?.close].map(num);
          if (row.includes(null) || !Number.isInteger(row[0]) || row[0] > lastClosed) continue;
          put.run(symbol, tf, source, ...row, num(c.volume), num(c.spread));
          n += 1;
        }
        db.prepare(`INSERT INTO candle_sync (symbol, tf, source, synced_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (symbol, tf, source) DO UPDATE SET synced_at = excluded.synced_at`).run(symbol, tf, source, now);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return n;
    },

    // Bars in ascending time. `limit` keeps the newest that many.
    read(symbol, tf, source, { from = 0, to = Number.MAX_SAFE_INTEGER, limit = 1_000_000 } = {}) {
      const rows = db.prepare(`SELECT time, open, high, low, close, volume, spread FROM candles
        WHERE ${key} AND time >= ? AND time <= ? ORDER BY time DESC LIMIT ?`).all(symbol, tf, source, from, to, limit);
      return rows.reverse().map(({ volume, spread, ...c }) => ({ ...c, volume: volume ?? 0, ...(spread == null ? {} : { spread }) }));
    },

    // The newest saved bar's time (seconds), or null.
    last(symbol, tf, source) {
      return db.prepare(`SELECT MAX(time) AS t FROM candles WHERE ${key}`).get(symbol, tf, source)?.t ?? null;
    },

    syncedAt(symbol, tf, source) {
      return db.prepare(`SELECT synced_at FROM candle_sync WHERE ${key}`).get(symbol, tf, source)?.synced_at ?? null;
    },

    // What is saved: one row per series, with its span and how many holes of
    // more than four days it has (a weekend is three).
    coverage() {
      const rows = db.prepare(`SELECT c.symbol, c.tf, c.source, COUNT(*) AS bars, MIN(c.time) AS first, MAX(c.time) AS last,
          (SELECT synced_at FROM candle_sync s WHERE s.symbol = c.symbol AND s.tf = c.tf AND s.source = c.source) AS syncedAt
        FROM candles c GROUP BY c.symbol, c.tf, c.source ORDER BY c.symbol, c.tf, c.source`).all();
      const holes = db.prepare(`SELECT COUNT(*) AS n FROM (
          SELECT time - LAG(time) OVER (ORDER BY time) AS d FROM candles WHERE ${key}
        ) WHERE d > ?`);
      return rows.map((r) => ({ ...r, gaps: holes.get(r.symbol, r.tf, r.source, 4 * 86400 + (TF_SEC[r.tf] ?? 0)).n }));
    },

    // Every series ever synced, saved bars or not.
    series() {
      return db.prepare('SELECT symbol, tf, source, synced_at AS syncedAt FROM candle_sync ORDER BY symbol, tf, source').all();
    },

    close() { try { db.close(); } catch { /* already closed */ } },
  };
}
