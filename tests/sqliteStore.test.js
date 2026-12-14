import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
    expect((await db.loadTrades()).map((t) => t.id).sort()).toEqual(['T-A1', 'T-B2']);
  });
});
