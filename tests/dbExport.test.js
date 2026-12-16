import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { exportDb, mergeFile } from '../scripts/db-export.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-export-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const make = (file, rows) => {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE news_items (id TEXT PRIMARY KEY, time INTEGER, title TEXT, saved_at INTEGER)');
  db.exec('CREATE TABLE trade_history (id TEXT PRIMARY KEY, symbol TEXT, side TEXT, status TEXT, updated_at INTEGER)');
  for (const id of rows) db.exec(`INSERT INTO trade_history (id, symbol, side, status, updated_at) VALUES ('${id}', 'XAU/USD', 'BUY', 'closed', 1)`);
  db.close();
};
const ids = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const out = db.prepare('SELECT id FROM trade_history ORDER BY id').all().map((r) => r.id);
  db.close();
  return out;
};

describe('db export and merge-file', () => {
  it('exports a full copy, refuses to overwrite, and merges a copy back in', () => {
    const live = path.join(dir, 'live.db');
    make(live, ['a', 'b']);
    const copy = exportDb(live, path.join(dir, 'out', 'copy.db'));
    expect(ids(copy)).toEqual(['a', 'b']);
    expect(() => exportDb(live, copy)).toThrow(/already exists/);
    // The other machine's copy gains a trade; merging it in keeps both sides.
    const other = new DatabaseSync(copy);
    other.exec("INSERT INTO trade_history (id, symbol, side, status, updated_at) VALUES ('c', 'XAU/USD', 'BUY', 'closed', 2)");
    other.close();
    mergeFile(live, copy);
    expect(ids(live)).toEqual(['a', 'b', 'c']);
  });

  it('refuses a file that is not an SQLite database, or the archive itself', () => {
    const live = path.join(dir, 'live2.db');
    make(live, []);
    const junk = path.join(dir, 'junk.db');
    fs.writeFileSync(junk, 'not a database');
    expect(() => mergeFile(live, junk)).toThrow(/not an SQLite/);
    expect(() => mergeFile(live, live)).toThrow(/archive itself/);
    expect(() => mergeFile(live, path.join(dir, 'missing.db'))).toThrow(/not found/);
  });
});
