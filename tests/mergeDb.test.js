import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mergeDb } from '../scripts/merge-db.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-merge-'));
const base = path.join(dir, 'base.db');
let store;

const trade = (id, over = {}) => ({
  id, symbol: 'XAU/USD', side: 'BUY', status: 'open', source: 'Manual', lots: 0.01, entry: 3000, sl: 2990, tp: 3020,
  exit: null, pips: 0, pnl: 0, openedAt: 1760000000000, closedAt: null, ...over,
});
const news = (id) => ({ kind: 'headline', feed: 'news', id, time: 1760000000, title: `Headline ${id}`, currencies: ['USD'] });
const read = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const out = {
    trades: Object.fromEntries(db.prepare('SELECT id, status FROM trade_history ORDER BY id').all().map((r) => [r.id, r.status])),
    // Headlines stay in each machine's own cache (data/news.db), never in this file.
    news: db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'news_items'").get() ? db.prepare('SELECT id FROM news_items ORDER BY id').all().map((r) => r.id) : [],
    deleted: db.prepare('SELECT id FROM deleted_trades ORDER BY id').all().map((r) => r.id),
  };
  db.close();
  return out;
};
const sql = (file, text) => { const d = new DatabaseSync(file); d.exec(text); d.close(); };
const ins = (id, status, updated) => `INSERT OR REPLACE INTO trade_history (id, symbol, side, status, updated_at) VALUES ('${id}', 'XAU/USD', 'BUY', '${status}', ${updated});`;

// The base is written by the app's own store, so its schema is the real one.
beforeAll(async () => {
  process.env.FXORBIT_DB_FILE = base;
  store = await import('../server/db/sqlite.js');
  await store.initDb();
  await store.saveTrades([trade('T-BASE'), trade('T-BOTH')]);
  await store.saveNewsItems([news('N-BASE')]);
  await store.closeDb();
});
afterAll(() => {
  delete process.env.FXORBIT_DB_FILE;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('database merge driver', () => {
  it('keeps every comment and screenshot from both sides, and theirs\' journal', async () => {
    const ours = path.join(dir, 'review-ours.db');
    const theirs = path.join(dir, 'review-theirs.db');
    fs.copyFileSync(base, ours);
    fs.copyFileSync(base, theirs);
    // Make sure both files have the newer tables (the base store creates them).
    sql(ours, `INSERT INTO trade_comments (id, trade_id, author, body, created_at) VALUES ('C-OURS', 'T-BASE', 'Trader', 'mine', 1);`);
    sql(theirs, `INSERT INTO trade_comments (id, trade_id, author, body, created_at) VALUES ('C-THEIRS', 'T-BASE', 'Mentor', 'theirs', 2);
      INSERT INTO trade_shots (id, trade_id, data, caption, created_at) VALUES ('S-1', 'T-BASE', 'data:image/jpeg;base64,AA', NULL, 3);
      UPDATE trade_history SET journal = '{"tags":["late"]}', updated_at = updated_at + 10 WHERE id = 'T-BASE';`);
    mergeDb(ours, theirs);
    const d = new DatabaseSync(ours, { readOnly: true });
    const comments = d.prepare('SELECT id FROM trade_comments ORDER BY id').all().map((r) => r.id);
    const shots = d.prepare('SELECT count(*) AS n FROM trade_shots').get().n;
    const journal = d.prepare("SELECT journal FROM trade_history WHERE id = 'T-BASE'").get().journal;
    d.close();
    expect(comments).toEqual(['C-OURS', 'C-THEIRS']);
    expect(shots).toBe(1);
    expect(journal).toBe('{"tags":["late"]}');
  });

  it('keeps every day-journal day from both sides, the newer copy of a shared one', () => {
    const ours = path.join(dir, 'days-ours.db');
    const theirs = path.join(dir, 'days-theirs.db');
    fs.copyFileSync(base, ours);
    fs.copyFileSync(base, theirs);
    sql(ours, `INSERT INTO day_journal (day, data, updated_at) VALUES ('2026-12-01', 'ours-old', 1), ('2026-12-02', 'ours', 5);`);
    sql(theirs, `INSERT INTO day_journal (day, data, updated_at) VALUES ('2026-12-01', 'theirs-new', 9), ('2026-12-03', 'theirs', 2);`);
    mergeDb(ours, theirs);
    const d = new DatabaseSync(ours, { readOnly: true });
    const days = d.prepare('SELECT day, data FROM day_journal ORDER BY day').all().map((r) => `${r.day}:${r.data}`);
    d.close();
    expect(days).toEqual(['2026-12-01:theirs-new', '2026-12-02:ours', '2026-12-03:theirs']);
  });

  it('upgrades an older copy before merging, keeping theirs\' context and tombstones', () => {
    const ours = path.join(dir, 'old-ours.db');
    const theirs = path.join(dir, 'new-theirs.db');
    fs.copyFileSync(base, theirs);
    // Ours: the schema from before the context column and the tombstone table.
    sql(ours, `CREATE TABLE trade_history (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, side TEXT NOT NULL,
      status TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE news_items (id TEXT PRIMARY KEY, time INTEGER, title TEXT, saved_at INTEGER);
      ${ins('T-OLD', 'open', 1)}`);
    sql(theirs, `UPDATE trade_history SET context = '{"setup":"trend"}' WHERE id = 'T-BASE';
      INSERT INTO deleted_trades (id, deleted_at, reason) VALUES ('T-OLD', 2, 'bad');`);
    mergeDb(ours, theirs);
    const d = new DatabaseSync(ours, { readOnly: true });
    const ctx = d.prepare("SELECT context FROM trade_history WHERE id = 'T-BASE'").get()?.context;
    const ids = d.prepare('SELECT id FROM trade_history ORDER BY id').all().map((r) => r.id);
    d.close();
    expect(ctx).toBe('{"setup":"trend"}');
    expect(ids).not.toContain('T-OLD'); // theirs' tombstone applied
    expect(ids).toContain('T-BASE');
  });

  it('keeps both sides: new trades, closes and deletions (headlines are not shared)', async () => {
    const ours = path.join(dir, 'ours.db');
    const theirs = path.join(dir, 'theirs.db');
    fs.copyFileSync(base, ours);
    fs.copyFileSync(base, theirs);
    sql(ours, `${ins('T-OURS', 'open', 5)}
      INSERT INTO deleted_trades (id, deleted_at, reason) VALUES ('T-BASE', 1, 'bad fill'); DELETE FROM trade_history WHERE id = 'T-BASE';`);
    sql(theirs, `${ins('T-THEIRS', 'open', 5)} ${ins('T-BOTH', 'closed', 1)}`);
    mergeDb(ours, theirs);
    expect(read(ours)).toEqual({
      trades: { 'T-BOTH': 'closed', 'T-OURS': 'open', 'T-THEIRS': 'open' }, // T-BASE stays deleted
      news: [], // saveNewsItems wrote N-BASE to the news cache, not the shared file
      deleted: ['T-BASE'],
    });
    expect(store).toBeTruthy();
  });

  it('runs as git\'s merge driver so a merge of two database commits succeeds', () => {
    const repo = path.join(dir, 'repo');
    fs.mkdirSync(path.join(repo, 'data'), { recursive: true });
    const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'user.name', 'test');
    git('config', 'merge.fxorbit-db.driver', `node "${path.resolve('scripts/merge-db.mjs')}" %O %A %B`);
    fs.writeFileSync(path.join(repo, '.gitattributes'), 'data/*.db binary merge=fxorbit-db\n');
    const db = path.join(repo, 'data', 'fxorbit.db');
    fs.copyFileSync(base, db);
    git('add', '.');
    git('commit', '-qm', 'base');
    git('checkout', '-qb', 'student');
    const edit = (sql) => { const d = new DatabaseSync(db); d.exec(sql); d.close(); };
    edit(ins('T-STUDENT', 'open', 5));
    git('commit', '-qam', 'student');
    git('checkout', '-q', 'main');
    edit(ins('T-TEACHER', 'open', 6));
    git('commit', '-qam', 'teacher');
    git('merge', '-q', '--no-edit', 'student');
    expect(Object.keys(read(db).trades)).toEqual(expect.arrayContaining(['T-STUDENT', 'T-TEACHER', 'T-BASE']));
  });

  it('keeps the newer copy of each drawing, so a delete on either side stays deleted', () => {
    const ours = path.join(dir, 'draw-ours.db');
    const theirs = path.join(dir, 'draw-theirs.db');
    fs.copyFileSync(base, ours);
    fs.copyFileSync(base, theirs);
    const row = (id, updated, deleted = 0) => `INSERT INTO chart_drawings (id, symbol, data, updated_at, deleted, stored_at) VALUES ('${id}', 'EUR/USD', '{"v":${updated}}', ${updated}, ${deleted}, 1);`;
    sql(ours, row('D-MOVED', 10) + row('D-DELETED', 30, 1) + row('D-OURS', 5));
    sql(theirs, row('D-MOVED', 20) + row('D-DELETED', 25) + row('D-THEIRS', 7));
    mergeDb(ours, theirs);
    const d = new DatabaseSync(ours, { readOnly: true });
    const all = d.prepare('SELECT id, updated_at, deleted, stored_at FROM chart_drawings').all();
    d.close();
    const rows = Object.fromEntries(all.map((r) => [r.id, [r.updated_at, r.deleted]]));
    expect(rows).toEqual({ 'D-MOVED': [20, 0], 'D-DELETED': [30, 1], 'D-OURS': [5, 0], 'D-THEIRS': [7, 0] });
    // Rows taken from theirs are stamped now, so a running app pulls them even
    // though their edit times are older than what it has already seen.
    const stored = Object.fromEntries(all.map((r) => [r.id, r.stored_at]));
    expect(stored['D-MOVED']).toBeGreaterThan(1e12);
    expect(stored['D-THEIRS']).toBeGreaterThan(1e12);
    expect(stored['D-OURS']).toBe(1);
    expect(stored['D-DELETED']).toBe(1);
  });
});
