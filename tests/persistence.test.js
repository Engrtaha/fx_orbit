import { afterEach, describe, expect, it, vi } from 'vitest';
import { engine } from '../src/data/marketEngine';
import { deleteTradeForGood, hydrateTrades, isArchiveLoaded, refreshFromArchive, startTradeSync, syncTrades } from '../src/data/persistence';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('hydrateTrades', () => {
  it('reports null rather than an empty book when the bridge cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await hydrateTrades()).toBeNull();
  });

  it('tells an unreachable archive apart from an archive that is merely empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ ok: false, db: 'down', trades: [] })));
    expect(await hydrateTrades()).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => json({ ok: true, db: 'up', trades: [] })));
    expect(await hydrateTrades()).toBe(0);
  });
});

describe('loading the whole book', () => {
  it('reads every row up to the bridge cap, plus open trades older than that', async () => {
    const urls = [];
    const closed = Array.from({ length: 600 }, (_, i) => ({
      id: `T-C${i}`, symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.01, entry: 3000, exit: 3001, pips: 10, pnl: 1, openedAt: 1000 + i, closedAt: 2000 + i,
    }));
    const oldOpen = { id: 'T-OLD', symbol: 'EUR/USD', side: 'SELL', status: 'open', lots: 0.01, entry: 1.1, sl: 1.11, tp: 1.08, openedAt: 1 };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      urls.push(String(url));
      return json({ ok: true, db: 'up', trades: String(url).includes('status=open') ? [oldOpen] : closed });
    }));
    expect(await hydrateTrades()).toBe(601);
    expect(isArchiveLoaded()).toBe(true);
    expect(urls.some((u) => u.includes('limit=5000'))).toBe(true);
    expect(engine.getTrades().filter((t) => t.status === 'closed')).toHaveLength(600);

    // Every pass re-sends the newest 500 and every open trade, however old.
    const posts = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => { posts.push(JSON.parse(opts.body)); return json({ ok: true }); }));
    await syncTrades();
    const sent = posts[0].trades.map((t) => t.id);
    expect(sent).toContain('T-OLD');
    expect(sent.length).toBeLessThanOrEqual(501);
    engine.loadTrades([]);
    engine.trades = [];
  });
});

describe('journal sync', () => {
  it('cleans the review and sends an edited old trade on the next sync, once', async () => {
    engine.trades = [];
    engine.loadTrades(Array.from({ length: 600 }, (_, i) => ({
      id: `T-J${i}`, symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.01, entry: 3000, exit: 3001, pips: 10, pnl: 1, openedAt: 1000 + i, closedAt: 2000 + i,
    })));
    const old = engine.getTrades().find((t) => t.id === 'T-J0'); // the oldest: outside the newest 500
    engine.setJournal(old, { tags: ['late', 'late', ''], emotion: 'furious', rulesFollowed: false, notes: 'x'.repeat(2000) });
    expect(old.journal).toMatchObject({ tags: ['late'], emotion: null, rulesFollowed: false });
    expect(old.journal.notes).toHaveLength(1500);
    const posts = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => { posts.push(JSON.parse(opts.body)); return json({ ok: true }); }));
    await syncTrades();
    const sent = posts[0].trades.find((t) => t.id === 'T-J0');
    expect(sent.journal.tags).toEqual(['late']);
    expect(sent).not.toHaveProperty('syncDirty');
    await syncTrades();
    expect(posts[1].trades.some((t) => t.id === 'T-J0')).toBe(false);
    engine.trades = [];
  });
});

describe('trade versions', () => {
  it('sends back the version it loaded until it changes the trade', async () => {
    engine.trades = [];
    const row = { id: 'T-V1', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.1, entry: 3000, sl: 2990, tp: 3020, exit: 3010, pips: 100, pnl: 10, exitReason: 'TP Hit', openedAt: 1, closedAt: 2, updatedAt: 5000 };
    vi.stubGlobal('fetch', vi.fn(async () => json({ ok: true, trades: [row] })));
    expect(await hydrateTrades()).toBe(1);
    const posts = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => { posts.push(JSON.parse(opts.body)); return json({ ok: true }); }));
    await syncTrades();
    expect(posts[0].trades[0]).toMatchObject({ id: 'T-V1', updatedAt: 5000 });
    expect(posts[0].trades[0]).not.toHaveProperty('syncSig');
    engine.setJournal(engine.getTrades()[0], { notes: 'late entry' });
    await syncTrades();
    expect(posts[1].trades[0].updatedAt).toBeGreaterThan(5000);
    engine.trades = [];
  });
});

describe('delete for good', () => {
  it('asks the bridge, then drops the trade; refuses an open one', async () => {
    engine.trades = [];
    engine.loadTrades([
      { id: 'T-D1', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.1, entry: 3000, exit: 2384, pips: -6160, pnl: -616, openedAt: 1, closedAt: 2 },
      { id: 'T-D2', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.1, entry: 3000, openedAt: 3 },
    ]);
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => { calls.push([url, JSON.parse(opts.body)]); return json({ ok: true, removed: true }); }));
    await deleteTradeForGood('T-D1', 'phantom');
    expect(calls[0][0]).toMatch(/\/api\/trades\/delete$/);
    expect(calls[0][1]).toEqual({ id: 'T-D1', reason: 'phantom' });
    expect(engine.getTrades().map((t) => t.id)).toEqual(['T-D2']);
    await expect(deleteTradeForGood('T-D2', 'x')).rejects.toThrow(/closed/);
    vi.stubGlobal('fetch', vi.fn(async () => json({ ok: false, error: 'database down' }, 503)));
    engine.loadTrades([{ id: 'T-D3', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.1, entry: 1, exit: 2, openedAt: 4, closedAt: 5 }]);
    await expect(deleteTradeForGood('T-D3', 'x')).rejects.toThrow('database down');
    expect(engine.getTrades().some((t) => t.id === 'T-D3')).toBe(true); // kept when the bridge refused
    engine.trades = [];
  });
});

describe('the archive file replaced under the tab', () => {
  it('takes newer rows and deletions from the other machine, and keeps its own newer copy', async () => {
    engine.trades = [];
    const row = (id, o = {}) => ({ id, symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.1, entry: 3000, sl: 2990, tp: 3020, openedAt: 1, updatedAt: 100, ...o });
    let file = 'A';
    let archive = [row('T-R1'), row('T-R2'), row('T-R3', { updatedAt: 500 })];
    let deleted = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      if (opts?.method === 'POST') return json({ ok: true, file });
      if (String(url).includes('/api/trades/deleted')) return json({ ok: true, ids: deleted });
      return json({ ok: true, trades: archive, file, machine: 'M-1' });
    }));
    archive.push(row('T-SIG', { source: 'Trade Signal' }));
    await hydrateTrades();
    expect(engine.machine).toBe('M-1');
    // Open and from before owners: taken here, except a signal's (its signal decides).
    expect(engine.getTrades().find((t) => t.id === 'T-R1').context).toMatchObject({ machine: 'M-1' });
    expect(engine.getTrades().find((t) => t.id === 'T-SIG').context?.machine).toBeUndefined();
    archive.pop();
    engine.getTrades().find((t) => t.id === 'T-R3').updatedAt = 900; // this tab changed it since
    // The other machine closed T-R1, opened T-R4, deleted T-R2; git put that file in place.
    archive = [row('T-R1', { status: 'closed', exit: 3020, pips: 200, pnl: 20, exitReason: 'TP Hit', closedAt: 5, updatedAt: 200 }), row('T-R3', { updatedAt: 600, sl: 1 }), row('T-R4', { updatedAt: 300 })];
    deleted = ['T-R2'];
    file = 'B';
    await syncTrades();
    const book = new Map(engine.getTrades().map((t) => [t.id, t]));
    expect(book.get('T-R1')).toMatchObject({ status: 'closed', exitReason: 'TP Hit' });
    expect(book.has('T-R2')).toBe(false);
    expect(book.get('T-R3').sl).toBe(2990); // its own newer copy stays
    expect(book.has('T-R4')).toBe(true);
    expect(await refreshFromArchive()).toBe(0); // nothing newer the second time
    engine.trades = [];
  });
});

describe('chunked sync', () => {
  it('sends a large import in pushes the bridge accepts', async () => {
    engine.trades = [];
    engine.importTrades(Array.from({ length: 2500 }, (_, i) => ({
      id: `MT-${i}`, symbol: 'EUR/USD', side: 'BUY', status: 'closed', source: 'MT5 Import', lots: 0.1, entry: 1.1, sl: 1.099, exit: 1.101, pnl: 10, openedAt: 1000 + i, closedAt: 2000 + i,
    })));
    const sizes = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => { sizes.push(JSON.parse(opts.body).trades.length); return json({ ok: true }); }));
    await syncTrades();
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1000);
    expect(sizes.reduce((a, n) => a + n, 0)).toBe(2500);
    expect(engine.getTrades().some((t) => t.syncDirty)).toBe(false);
    engine.trades = [];
  });
});

describe('startTradeSync', () => {
  it('never mirrors the local book over an archive it has not read back', async () => {
    engine.loadTrades([
      { id: 'T-400', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.1, entry: 3000, exit: 3010, pips: 10, pnl: 10, openedAt: 1, closedAt: 2 },
    ]);
    const posts = [];
    let archiveUp = false;

    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
      if (String(opts?.method) === 'POST') {
        posts.push(String(url));
        return json({ ok: true, stored: 1 });
      }
      if (!archiveUp) throw new TypeError('Failed to fetch');
      return json({ ok: true, db: 'up', trades: [] });
    }));

    const stop = startTradeSync();
    await vi.advanceTimersByTimeAsync(30000);
    expect(posts).toEqual([]);

    archiveUp = true;
    await vi.advanceTimersByTimeAsync(15000);
    expect(posts.length).toBeGreaterThan(0);
    stop();
  });
});
