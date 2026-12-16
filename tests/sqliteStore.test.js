import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-sqlite-'));
const file = path.join(dir, 'fxorbit.db');
let db;

beforeAll(async () => {
  process.env.FXORBIT_DB_FILE = file;
  db = await import('../server/db/sqlite.js');
  await db.initDb();
});

afterAll(async () => {
  await db.closeDb();
  delete process.env.FXORBIT_DB_FILE;
  fs.rmSync(dir, { recursive: true, force: true });
});

const trade = (over = {}) => ({
  id: 'T-A1', symbol: 'XAU/USD', side: 'BUY', status: 'open', source: 'Manual',
  lots: 0.01, entry: 3000, sl: 2990, tp: 3020, exit: null, pips: 0, pnl: 0,
  openedAt: 1760000000000, closedAt: null, ...over,
});

describe('SQLite archive', () => {
  it('stores in the repo-local file and round-trips trades, keeping a real 0', async () => {
    expect(db.dbStatus()).toBe('up');
    expect(fs.existsSync(file)).toBe(true);
    expect(await db.saveTrades([trade(), { id: 'bad' }])).toBe(1);
    const [t] = await db.loadTrades();
    expect(t).toMatchObject({ id: 'T-A1', symbol: 'XAU/USD', entry: 3000, pnl: 0, exit: null, openedAt: 1760000000000 });
  });

  it('updates a trade in place when it closes', async () => {
    await db.saveTrades([trade({ status: 'closed', exit: 3020, pips: 200, pnl: 20, exitReason: 'TP Hit', closedAt: 1760000100000 })]);
    expect(await db.tradeCount()).toBe(1);
    const [t] = await db.loadTrades({ status: 'closed' });
    expect(t).toMatchObject({ exit: 3020, pnl: 20, exitReason: 'TP Hit' });
    expect(await db.loadTrades({ status: 'open' })).toEqual([]);
  });

  it('never turns a closed trade back into an open one (a stale tab re-sending its book)', async () => {
    await db.saveTrades([trade({ id: 'T-STALE' })]);
    await db.saveTrades([trade({ id: 'T-STALE', status: 'closed', exit: 3010, pnl: 10, exitReason: 'TP Hit', closedAt: 1760000200000 })]);
    await db.saveTrades([trade({ id: 'T-STALE' })]); // the other tab still holds it open
    const t = (await db.loadTrades()).find((x) => x.id === 'T-STALE');
    expect(t).toMatchObject({ status: 'closed', exit: 3010, pnl: 10 });
  });

  it('refuses an older version of a trade (a tab left open across a fix or a pull)', async () => {
    const closed = { id: 'T-VER', status: 'closed', exitReason: 'TP Hit', closedAt: 1760000200000 };
    await db.saveTrades([trade({ ...closed, exit: 2384, pnl: 99, updatedAt: 1000 })]);
    await db.saveTrades([trade({ ...closed, exit: 3010, pnl: 10, updatedAt: 2000 })]); // the fix
    await db.saveTrades([trade({ ...closed, exit: 2384, pnl: 99, updatedAt: 1000 })]); // the stale tab
    const t = (await db.loadTrades()).find((x) => x.id === 'T-VER');
    expect(t).toMatchObject({ exit: 3010, pnl: 10, updatedAt: 2000 });
    await db.saveTrades([trade({ ...closed, exit: 3011, pnl: 11, updatedAt: 3000 })]); // a newer edit still lands
    expect((await db.loadTrades()).find((x) => x.id === 'T-VER').exit).toBe(3011);
  });

  it('keeps its file stamp through its own writes and gets a new one when the file is replaced', async () => {
    const stamp = db.fileStamp();
    expect(stamp).toBeTruthy();
    await db.saveTrades([trade({ id: 'T-STAMP', updatedAt: 1 })]);
    expect(db.fileStamp()).toBe(stamp);
    const copy = `${file}.pulled`;
    fs.copyFileSync(file, copy);
    fs.renameSync(copy, file); // what git does on a pull: a new file in its place
    expect(db.fileStamp()).not.toBe(stamp);
    expect(await db.deletedTradeIds()).toEqual(expect.any(Array));
  });

  it('keeps the entry context and upgrades a file made before the column existed', async () => {
    await db.saveTrades([trade({ id: 'T-CTX', context: { setup: 'trend', sessions: ['London'] } })]);
    expect((await db.loadTrades()).find((t) => t.id === 'T-CTX').context).toEqual({ setup: 'trend', sessions: ['London'] });

    const { DatabaseSync } = await import('node:sqlite');
    const old = path.join(dir, 'old.db');
    const raw = new DatabaseSync(old);
    // The schema as committed before the context column existed.
    raw.exec(`CREATE TABLE trade_history (id TEXT PRIMARY KEY, symbol TEXT NOT NULL, side TEXT NOT NULL,
      status TEXT NOT NULL, source TEXT, strategy_id TEXT, lots REAL, entry REAL, sl REAL, tp REAL, "exit" REAL,
      pips REAL, pnl REAL, exit_reason TEXT, note TEXT, opened_at INTEGER, closed_at INTEGER, max_hold_ms INTEGER,
      updated_at INTEGER NOT NULL)`);
    raw.close();
    process.env.FXORBIT_DB_FILE = old;

    vi.resetModules();
    const fresh = await import('../server/db/sqlite.js');
    expect(await fresh.saveTrades([trade({ id: 'T-OLD', context: { setup: 'news' } })])).toBe(1);
    expect((await fresh.loadTrades())[0].context).toEqual({ setup: 'news' });
    process.env.FXORBIT_DB_FILE = file;
    await db.saveTrades([trade({ id: 'T-CTX' })]); // back to the main test file
  });

  it('moves headlines out of a shared file from before the news cache', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const sub = fs.mkdtempSync(path.join(dir, 'old-news-'));
    const shared = path.join(sub, 'fxorbit.db');
    const raw = new DatabaseSync(shared);
    raw.exec(`CREATE TABLE news_items (id TEXT PRIMARY KEY, kind TEXT, feed TEXT, time INTEGER NOT NULL, title TEXT NOT NULL, saved_at INTEGER NOT NULL);
      INSERT INTO news_items (id, kind, feed, time, title, saved_at) VALUES ('N-OLD', 'event', 'calendar', 1760000000, 'CPI', 1);`);
    raw.close();
    process.env.FXORBIT_DB_FILE = shared;
    vi.resetModules();
    const fresh = await import('../server/db/sqlite.js');
    try {
      await fresh.initDb();
      const check = new DatabaseSync(shared, { readOnly: true });
      const left = check.prepare("SELECT 1 FROM sqlite_master WHERE name = 'news_items'").get();
      check.close();
      expect(left).toBeUndefined();
      expect(fresh.NEWS_DB_FILE).toBe(path.join(sub, 'news.db'));
      expect((await fresh.recentNews({ limit: 5 })).map((n) => n.id)).toEqual(['N-OLD']);
      // A row the cache cannot take (no saved_at): the table stays, nothing is lost.
      const bad = new DatabaseSync(shared);
      bad.exec(`CREATE TABLE news_items (id TEXT PRIMARY KEY, time INTEGER NOT NULL, title TEXT NOT NULL);
        INSERT INTO news_items (id, time, title) VALUES ('N-BAD', 1, 'x');`);
      bad.close();
      expect(await fresh.tradeCount()).toBe(0); // the archive still answers
      const after = new DatabaseSync(shared, { readOnly: true });
      expect(after.prepare('SELECT count(*) AS n FROM news_items').get().n).toBe(1);
      after.close();
    } finally {
      process.env.FXORBIT_DB_FILE = file;
    }
  });

  it('leaves the file untouched when an upsert changes nothing', async () => {
    const t = (await db.loadTrades())[0];
    const before = fs.readFileSync(file);
    await db.saveTrades([t]);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });

  it('archives news with arrays, filters by feed/currency and keeps first-seen time', async () => {
    const item = { id: 'RSS:1', kind: 'headline', feed: 'news', time: 1760000000, title: 'Fed holds', currencies: ['USD', 'EUR'], topics: [], savedAt: 1750000000000 };
    await db.saveNewsItems([item, { id: 'FF:1', feed: 'calendar', time: 1760000500, title: 'CPI', currencies: ['GBP'] }]);
    await db.saveNewsItems([{ ...item, title: 'Fed holds rates', savedAt: undefined }]);
    expect(await db.newsCount()).toBe(2);
    const usd = await db.recentNews({ currency: 'usd' });
    expect(usd).toHaveLength(1);
    expect(usd[0]).toMatchObject({ title: 'Fed holds rates', currencies: ['USD', 'EUR'], topics: [] });
    expect(usd[0].saved_at).toBe(new Date(1750000000000).toISOString());
    expect((await db.recentNews({ feed: 'calendar' })).map((n) => n.id)).toEqual(['FF:1']);
  });

  it('reopens when git replaces the file under the running bridge', async () => {
    const copy = `${file}.pulled`;
    fs.copyFileSync(file, copy);
    fs.rmSync(file);
    fs.renameSync(copy, file);
    await db.saveTrades([trade({ id: 'T-B2' })]);
    expect((await db.loadTrades()).map((t) => t.id).sort()).toEqual(['T-A1', 'T-B2', 'T-CTX', 'T-STALE', 'T-STAMP', 'T-VER']);
  });
});

describe('deleting a trade for good', () => {
  it('removes the row and refuses a stale book that sends it again', async () => {
    const { deleteTrade, saveTrades, loadTrades } = await import('../server/db/sqlite.js');
    await saveTrades([trade({ id: 'T-GONE' })]);
    expect(await deleteTrade('T-GONE', 'bad price')).toBe(true);
    expect(await saveTrades([trade({ id: 'T-GONE' }), trade({ id: 'T-STAYS' })])).toBe(1);
    const ids = (await loadTrades()).map((t) => t.id);
    expect(ids).not.toContain('T-GONE');
    expect(ids).toContain('T-STAYS');
  });
});

describe('a stale tab without the context column', () => {
  it('does not wipe the stored context', async () => {
    const { saveTrades, loadTrades } = await import('../server/db/sqlite.js');
    await saveTrades([trade({ id: 'T-KEEP', context: { setup: 'trend' } })]);
    await saveTrades([trade({ id: 'T-KEEP' })]); // an older client sends no context
    expect((await loadTrades()).find((t) => t.id === 'T-KEEP').context).toEqual({ setup: 'trend' });
  });
});

describe('trade journal, comments and screenshots', () => {
  it('stores the journal and keeps it when a row without one arrives', async () => {
    const journal = { tags: ['A+ setup'], mistakes: ['Moved stop'], emotion: 'calm', rulesFollowed: false, notes: 'Late entry' };
    await db.saveTrades([trade({ id: 'T-J1', journal })]);
    await db.saveTrades([trade({ id: 'T-J1', note: 'updated' })]); // an older tab, no journal
    const t = (await db.loadTrades()).find((x) => x.id === 'T-J1');
    expect(t.journal).toEqual(journal);
    expect(t.note).toBe('updated');
  });

  it('keeps comments and screenshots per trade, in order', async () => {
    await db.saveComment({ id: 'C-1', tradeId: 'T-J1', author: 'Mentor', body: 'Stop was too tight', createdAt: 2 });
    await db.saveComment({ id: 'C-0', tradeId: 'T-J1', author: 'Trader', body: 'Entered late', createdAt: 1 });
    await db.saveComment({ id: 'C-1', tradeId: 'T-J1', author: 'Mentor', body: 'dupe', createdAt: 3 }); // same id: ignored
    expect((await db.loadComments('T-J1')).map((c) => c.body)).toEqual(['Entered late', 'Stop was too tight']);
    await db.saveShot({ id: 'S-1', tradeId: 'T-J1', data: 'data:image/jpeg;base64,AAAA', caption: null, createdAt: 1 });
    expect(await db.shotCount('T-J1')).toBe(1);
    expect((await db.loadShots('T-J1'))[0].data).toBe('data:image/jpeg;base64,AAAA');
    expect(await db.loadComments('T-NONE')).toEqual([]);
  });
});

describe('day journal table', () => {
  it('keeps the newer copy of each day', async () => {
    expect(await db.saveDays([{ day: '2026-12-01', data: '{"plan":"a"}', updatedAt: 10 }])).toBe(1);
    expect(await db.saveDays([{ day: '2026-12-01', data: '{"plan":"old"}', updatedAt: 5 }])).toBe(0);
    expect(await db.saveDays([{ day: '2026-12-01', data: '{"plan":"b"}', updatedAt: 20 }, { day: '2026-12-02', data: '{}', updatedAt: 1 }])).toBe(2);
    const days = await db.loadDays();
    expect(days.map((d) => d.day)).toEqual(['2026-12-02', '2026-12-01']);
    expect(JSON.parse(days[1].data).plan).toBe('b');
  });
});
