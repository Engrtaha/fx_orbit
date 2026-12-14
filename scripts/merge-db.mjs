#!/usr/bin/env node
// Git merge driver for the shared SQLite archive (data/fxorbit.db).
//
// Git cannot merge a binary file: when both collaborators commit the database,
// one side's new trades and headlines would be lost. Git runs this instead
// (see .gitattributes and `npm run db:merge-setup`) with
//   %O = common ancestor, %A = ours (the result is written here), %B = theirs
// and it combines the two:
//   - news_items: every headline from either side (same id = same item);
//   - deleted_trades: tombstones from either side, and their trades removed;
//   - trade_comments, trade_shots: every row from either side;
//   - trade_history: every trade from either side; a trade on both keeps the
//     closed copy over an open one, else the more recently updated one.
// Columns only one side has (an older checkout) are matched by name.

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function mergeDb(ours, theirs) {
  const db = new DatabaseSync(ours);
  try {
    db.exec(`ATTACH DATABASE '${theirs.replace(/'/g, "''")}' AS theirs`);
    const cols = (schema, table) => db.prepare(`PRAGMA ${schema}.table_info(${table})`).all().map((c) => c.name);
    const shared = (table) => {
      const mine = new Set(cols('main', table));
      return cols('theirs', table).filter((c) => mine.has(c));
    };
    const has = (table) => db.prepare("SELECT 1 FROM theirs.sqlite_master WHERE type = 'table' AND name = ?").get(table);
    const q = (c) => `"${c}"`;
    db.exec('BEGIN');
    // Bring ours up to theirs' schema first: a file from before a column (or
    // the tombstone table) existed would otherwise drop theirs' values for it,
    // or fail the merge outright.
    db.exec('CREATE TABLE IF NOT EXISTS main.deleted_trades (id TEXT PRIMARY KEY, deleted_at INTEGER NOT NULL, reason TEXT)');
    for (const table of ['news_items', 'trade_history']) {
      if (!has(table)) continue;
      const mine = new Set(cols('main', table));
      if (!mine.size) continue;
      for (const c of db.prepare(`PRAGMA theirs.table_info(${table})`).all()) {
        if (!mine.has(c.name)) db.exec(`ALTER TABLE main.${table} ADD COLUMN ${q(c.name)} ${c.type || ''}`);
      }
    }
    if (has('news_items')) {
      const c = shared('news_items').map(q).join(', ');
      db.exec(`INSERT OR IGNORE INTO main.news_items (${c}) SELECT ${c} FROM theirs.news_items`);
    }
    // Comments and screenshots are only ever added: keep every row from both sides.
    for (const table of ['trade_comments', 'trade_shots']) {
      if (!has(table)) continue;
      const exists = db.prepare("SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ?").get(table);
      if (!exists) {
        const ddl = db.prepare('SELECT sql FROM theirs.sqlite_master WHERE type = ? AND name = ?').get('table', table).sql;
        db.exec(ddl.replace(/CREATE TABLE\s+("?\w+"?)/i, `CREATE TABLE main.$1`));
      }
      const c = shared(table).map(q).join(', ');
      db.exec(`INSERT OR IGNORE INTO main.${table} (${c}) SELECT ${c} FROM theirs.${table}`);
    }
    if (has('deleted_trades')) {
      db.exec('INSERT OR IGNORE INTO main.deleted_trades (id, deleted_at, reason) SELECT id, deleted_at, reason FROM theirs.deleted_trades');
    }
    if (has('trade_history')) {
      const names = shared('trade_history');
      const c = names.map(q).join(', ');
      // Theirs wins when ours is missing, or theirs is closed and ours open, or
      // both have the same status and theirs was updated later.
      // A winning row without a context keeps ours (an older checkout sends none).
      const pick = (n) => (n === 'context' || n === 'journal' ? `COALESCE(t.${q(n)}, m.${q(n)})` : `t.${q(n)}`);
      db.exec(`INSERT OR REPLACE INTO main.trade_history (${c})
        SELECT ${names.map(pick).join(', ')} FROM theirs.trade_history t
        LEFT JOIN main.trade_history m ON m.id = t.id
        WHERE m.id IS NULL
           OR (t.status = 'closed' AND m.status <> 'closed')
           OR (t.status = m.status AND t.updated_at > m.updated_at)`);
    }
    db.exec('DELETE FROM main.trade_history WHERE id IN (SELECT id FROM main.deleted_trades)');
    db.exec('COMMIT');
    const ok = db.prepare('PRAGMA integrity_check').get().integrity_check;
    if (ok !== 'ok') throw new Error(`integrity check: ${ok}`);
  } finally {
    try { db.exec('DETACH DATABASE theirs'); } catch { /* not attached */ }
    db.close();
  }
}

// Run as a git merge driver: node scripts/merge-db.mjs %O %A %B
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , , ours, theirs] = process.argv;
  if (!ours || !theirs || !existsSync(ours) || !existsSync(theirs)) {
    console.error('usage: merge-db.mjs <ancestor> <ours> <theirs>');
    process.exit(2);
  }
  try {
    mergeDb(ours, theirs);
    console.log('[merge-db] combined both sides of data/fxorbit.db');
  } catch (err) {
    console.error(`[merge-db] could not merge: ${err.message}`);
    process.exit(1); // git then reports a conflict and keeps both versions
  }
}
