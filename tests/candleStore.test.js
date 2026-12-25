import { describe, expect, it } from 'vitest';
import { openCandleStore } from '../server/candleStore.js';
import { createHistory, SYNC_MS } from '../server/historySync.js';
import { createHandler } from '../server/mcp.js';

const H = 3600;
const T0 = 1_700_000_000 - (1_700_000_000 % H);
const bar = (i, close = 1 + i / 1000, extra = {}) => ({ time: T0 + i * H, open: close, high: close + 0.001, low: close - 0.001, close, volume: 5, ...extra });
const at = (i) => (T0 + i * H) * 1000; // the clock when bar i opens

describe('saved price history', () => {
  it('keeps closed bars only, overwrites a revised bar and reads them back in order', () => {
    const s = openCandleStore(':memory:');
    // At the open of bar 3, bars 0-2 are closed and bar 3 is still forming.
    expect(s.save('EUR/USD', '1H', 'dukascopy', [bar(2), bar(0), bar(1, 1.5, { spread: 0.0001 }), bar(3), { time: 'x' }], at(3))).toBe(3);
    expect(s.read('EUR/USD', '1H', 'dukascopy').map((c) => c.time)).toEqual([T0, T0 + H, T0 + 2 * H]);
    expect(s.read('EUR/USD', '1H', 'dukascopy')[1]).toMatchObject({ close: 1.5, spread: 0.0001 });
    expect(s.read('EUR/USD', '1H', 'dukascopy')[0].spread).toBeUndefined();

    s.save('EUR/USD', '1H', 'dukascopy', [bar(1, 1.7)], at(3));
    expect(s.read('EUR/USD', '1H', 'dukascopy')).toHaveLength(3);
    expect(s.read('EUR/USD', '1H', 'dukascopy')[1].close).toBe(1.7);
    expect(s.last('EUR/USD', '1H', 'dukascopy')).toBe(T0 + 2 * H);
    expect(s.read('EUR/USD', '1H', 'dukascopy', { limit: 2 }).map((c) => c.time)).toEqual([T0 + H, T0 + 2 * H]);
    // Another venue's bars for the same instrument are another series.
    expect(s.read('EUR/USD', '1H', 'tradingview')).toEqual([]);
    expect(() => s.save('EUR/USD', '3m', 'dukascopy', [bar(0)])).toThrow(/timeframe/);
    s.close();
  });

  it('reports each series with its span and its holes', () => {
    const s = openCandleStore(':memory:');
    s.save('XAU/USD', '1H', 'dukascopy', [bar(0), bar(1), bar(60), bar(200), bar(201)], at(300)); // 60 h: a weekend; 140 h: a hole
    expect(s.coverage()).toEqual([expect.objectContaining({ symbol: 'XAU/USD', tf: '1H', source: 'dukascopy', bars: 5, first: T0, last: T0 + 201 * H, gaps: 1, syncedAt: at(300) })]);
    s.close();
  });
});

describe('keeping the saved history current', () => {
  const setup = () => {
    const store = openCandleStore(':memory:');
    const clock = { now: at(10) };
    const calls = [];
    const feed = { fail: false };
    const history = createHistory({
      store,
      now: () => clock.now,
      deepInstrument: async (symbol, tf) => (symbol === 'EUR/USD' && tf !== '1D' ? 'eurusd' : null),
      deepCandles: async (symbol, tf, id, opts) => {
        calls.push(['deep', symbol, tf, id, opts?.from ?? null]);
        if (feed.fail) throw new Error('refused');
        return Array.from({ length: 12 }, (_, i) => bar(i)).filter((c) => c.time * 1000 >= (opts?.from ?? 0));
      },
      tvBars: async (symbol, tf, count) => { calls.push(['tv', symbol, tf, count]); return [bar(0), bar(1)]; },
    });
    return { store, clock, calls, feed, history };
  };

  it('downloads a series whole once, then only from its last saved bar', async () => {
    const { store, clock, calls, history } = setup();
    const first = await history.stored('EUR/USD', '1H');
    expect(first.source).toBe('dukascopy');
    expect(first.candles).toHaveLength(10); // bars 0-9 are closed at the open of bar 10
    expect(calls).toEqual([['deep', 'EUR/USD', '1H', 'eurusd', null]]);

    await history.stored('EUR/USD', '1H'); // synced a moment ago: served from the file
    expect(calls).toHaveLength(1);

    clock.now = at(12) + SYNC_MS;
    const later = await history.stored('EUR/USD', '1H');
    expect(calls[1][4]).toBe((T0 + 9 * H - 3 * 86400) * 1000);
    expect(later.candles).toHaveLength(12);
    store.close();
  });

  it('serves what is saved, with a warning, when a refresh fails', async () => {
    const { store, clock, feed, history } = setup();
    await history.stored('EUR/USD', '1H');
    feed.fail = true;
    clock.now += 2 * SYNC_MS;
    const out = await history.stored('EUR/USD', '1H');
    expect(out.candles).toHaveLength(10);
    expect(out.warning).toMatch(/refused/);
    await expect(history.stored('EUR/USD', '15m')).rejects.toThrow('refused'); // nothing saved to fall back on
    store.close();
  });

  it('keeps the chart\'s series and Dukascopy\'s apart for an index, and skips timeframes it does not keep', async () => {
    const { store, clock, calls, history } = setup();
    clock.now = at(100); // late enough for the stand-in daily bars to count as closed
    expect((await history.seriesOf('US100', '1H')).map((s) => s.source)).toEqual(['tradingview', 'dukascopy']);
    expect((await history.seriesOf('US100', '1D')).map((s) => s.source)).toEqual(['tradingview']);
    expect(await history.stored('EUR/USD', '1m')).toBeNull();
    const tally = await history.backfill(['US100', 'EUR/USD'], ['1H', '1D']);
    expect(tally).toMatchObject({ done: 4, total: 4, failed: [], finished: true });
    expect(calls.filter((c) => c[0] === 'deep').map((c) => c[3])).toEqual(['usatechidxusd', 'eurusd']);
    expect(store.coverage().map((r) => `${r.symbol} ${r.tf} ${r.source}`)).toEqual([
      'EUR/USD 1D tradingview', 'EUR/USD 1H dukascopy', 'US100 1D tradingview', 'US100 1H dukascopy', 'US100 1H tradingview',
    ]);
    expect(await history.refresh()).toEqual({ series: 4, failed: 0 });
    store.close();
  });
});

describe('price history for Claude Code (MCP)', () => {
  const call = async (handle, name, args = {}) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result.content[0].text;

  it('lists what is saved and returns bars for a window', async () => {
    const store = openCandleStore(':memory:');
    store.save('XAU/USD', '1H', 'dukascopy', [bar(0), bar(1), bar(2, 1.9, { spread: 0.3 })], at(10));
    const handle = createHandler({}, {}, () => ({ ...store, close() {} }));
    expect(JSON.parse(await call(handle, 'history_coverage'))).toEqual([expect.objectContaining({ symbol: 'XAU/USD', tf: '1H', bars: 3, gaps: 0 })]);
    const out = JSON.parse(await call(handle, 'price_history', { symbol: 'xau/usd', tf: '1H', limit: 2 }));
    expect(out.rows).toHaveLength(2);
    expect([out.rows[1][0], out.rows[1][4], out.rows[1][6]]).toEqual([new Date((T0 + 2 * H) * 1000).toISOString().replace(':00.000Z', 'Z'), 1.9, 0.3]);
    expect(await call(handle, 'price_history', { symbol: 'EUR/USD', tf: '1H' })).toMatch(/No saved 1H history for EUR\/USD/);
    expect(await call(handle, 'price_history', { symbol: 'XAU/USD', tf: '1H', from: 'yesterday-ish' })).toMatch(/not a date/);
    store.close();
  });

  it('says how to get history when none is saved, and has no tool that trades', async () => {
    const handle = createHandler({}, {}, () => { throw new Error('no file'); });
    expect(await call(handle, 'price_history', { symbol: 'XAU/USD', tf: '1D' })).toMatch(/npm run history/);
    const { tools } = (await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result;
    expect(tools.map((t) => t.name).filter((n) => /order|trade$|close|place/.test(n))).toEqual([]);
  });
});
