import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookColumn, bookStep, depthTotal, heatOf, heatScale, quoteColumns, quotedWalls, restingWalls, sizeText, tickOf } from '../src/utils/depth.js';
import { BookRecorder, bookProduct, orderBook, stopOrderBooks } from '../server/orderBook.js';

const book = (rows) => new Map(rows);

describe('order book columns', () => {
  it('reads the tick from the prices and never makes rows finer than it', () => {
    expect(tickOf(['55.020', '55.1'])).toBeCloseTo(0.01, 12);
    expect(tickOf(['0.04367'])).toBeCloseTo(0.00001, 12);
    expect(bookStep(43811, 0.01)).toBe(5);
    expect(bookStep(0.04367, 0.00001)).toBeCloseTo(0.00001, 12); // 0.01% is finer than the tick
  });

  it('adds sizes per row, buyers up to the best bid and sellers from the best ask', () => {
    const c = bookColumn(book([[99.4, 2], [99.9, 1], [98.2, 5]]), book([[100.1, 3], [100.7, 1], [102, 7]]), 1, 10);
    expect(c).toMatchObject({ t: 10, bid: 99.9, ask: 100.1, alo: 100, tr: null });
    expect(c.b.at(-1)).toBe(3); // 99.x
    expect(c.b.at(-2)).toBe(5); // 98.x
    expect(c.blo + c.b.length - 1).toBe(99);
    expect(c.a.slice(0, 3)).toEqual([4, 0, 7]);
  });

  it('gives nothing for an empty or crossed book', () => {
    expect(bookColumn(book([]), book([[1, 1]]), 1, 0)).toBeNull();
    expect(bookColumn(book([[101, 1]]), book([[100, 1]]), 1, 0)).toBeNull();
  });

  it('finds the orders that stand out near the price, not the far ones', () => {
    const bids = book(Array.from({ length: 40 }, (_, k) => [999.5 - k, 1]));
    const asks = book(Array.from({ length: 40 }, (_, k) => [1000.5 + k, 1]));
    bids.set(990.5, 50);
    asks.set(1012.5, 80);
    asks.set(1500, 9999); // 50% away
    expect(restingWalls(bids, asks)).toEqual([{ side: 'buy', price: 990.5, size: 50 }, { side: 'sell', price: 1012.5, size: 80 }]);
  });

  it('averages the quoted sizes per price row and time column', () => {
    const tick = (t, bid, ask, bv, av) => ({ t: t * 1000, bid, ask, bv, av });
    const out = quoteColumns([tick(0, 10, 11, 2, 4), tick(5, 10, 11, 4, 6), tick(9, 12, 13, 1, 1), tick(31, 10, 11, 9, 9)], 30, 1);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ t: 0, blo: 10, b: [3, 0, 1], alo: 11, a: [5, 0, 1], bid: 12, ask: 13 });
    expect(out[1].t).toBe(30);
  });

  it('picks the biggest quoted sizes: buyers below the price, sellers above, not neighbours', () => {
    const cols = [
      { t: 0, blo: 10, b: [1, 2, 50, 40, 1, 1, 1, 30], alo: 20, a: [5, 60, 1, 1, 1, 9], bid: 17, ask: 20 },
      { t: 120, blo: 15, b: [3, 90], alo: 17, a: [80, 2], bid: 16.5, ask: 17.5 }, // the price now
    ];
    expect(quotedWalls(cols, 1)).toEqual([
      // 90 at row 16 is where the price stands, 40 is beside the 50
      { side: 'buy', price: 12.5, size: 50, t: 0 }, { side: 'buy', price: 15.5, size: 3, t: 120 },
      { side: 'sell', price: 21.5, size: 60, t: 0 }, { side: 'sell', price: 25.5, size: 9, t: 0 }, { side: 'sell', price: 18.5, size: 2, t: 120 },
    ]);
    expect(quotedWalls([], 1)).toEqual([]);
  });

  it('colours by size on a log scale and hides the small ones', () => {
    const cols = [{ b: Array.from({ length: 100 }, (_, k) => k + 1), a: [] }];
    const s = heatScale(cols, 50);
    expect(s.lo).toBe(51);
    expect(heatOf(20, s)).toBe(0);
    expect(heatOf(60, s)).toBeGreaterThan(0);
    expect(heatOf(1e9, s)).toBe(1);
    expect(heatScale([{ b: [0], a: [] }])).toBeNull();
    expect(depthTotal([{ blo: 1, b: [1, 2], alo: 5, a: [3] }, { blo: 2, b: [4], alo: 4, a: [1, 1] }])).toEqual({ blo: 1, b: [1, 6], alo: 4, a: [1, 4] });
    expect([1_830_000, 12_400, 120, 0.0532].map(sizeText)).toEqual(['1.83M', '12.4k', '120', '0.0532']);
  });
});

describe('order book recorder', () => {
  const snapshot = { type: 'snapshot', bids: [['100.00', '2'], ['99.99', '1']], asks: [['100.02', '3']] };

  it('follows updates, and reads who was buying from the resting side', () => {
    const r = new BookRecorder();
    expect(r.sample(0)).toBe(false); // nothing yet
    r.onMessage(snapshot);
    r.onMessage({ type: 'l2update', changes: [['buy', '100.00', '0'], ['sell', '100.02', '5']] });
    r.onMessage({ type: 'match', side: 'sell', size: '0.5', price: '100.02' }); // a resting sell: a buyer took it
    r.onMessage({ type: 'match', side: 'buy', size: '0.2', price: '99.99' });
    expect(r.sample(4000)).toBe(true);
    expect(r.columns[0]).toMatchObject({ t: 4, bid: 99.99, ask: 100.02, tr: [0.5, 100.02, 0.2, 99.99] });
    r.sample(6000);
    expect(r.columns[1].tr).toBeNull(); // trades count once
  });

  it('keeps the columns over a reconnect but not the old book', () => {
    const r = new BookRecorder();
    r.onMessage(snapshot);
    r.sample(2000);
    r.reset();
    expect(r.sample(4000)).toBe(false);
    expect(r.walls()).toEqual([]);
    expect(r.columns).toHaveLength(1);
  });

  it('knows which instruments have a book', () => {
    expect(bookProduct('BTC/USD')).toBe('BTC-USD');
    for (const s of ['EUR/USD', 'XAU/USD', 'US100', 'AAPL', '__proto__']) expect(bookProduct(s)).toBeNull();
  });
});

describe('order book connection', () => {
  afterEach(() => { stopOrderBooks(); vi.useRealTimers(); });

  it('opens one connection per product, comes back after a drop and stops when nobody looks', () => {
    vi.useFakeTimers();
    const socks = [];
    const connect = () => {
      const s = Object.assign(new EventEmitter(), { readyState: 1, sent: [], send(x) { this.sent.push(JSON.parse(x)); }, terminate() { this.readyState = 3; this.emit('close'); } });
      socks.push(s);
      return s;
    };
    const a = orderBook('BTC-USD', { connect });
    expect(orderBook('BTC-USD', { connect })).toBe(a);
    expect(socks).toHaveLength(1);
    socks[0].emit('open');
    expect(socks[0].sent[0].product_ids).toEqual(['BTC-USD']);
    socks[0].emit('message', JSON.stringify(snapshotMsg));
    vi.advanceTimersByTime(2000);
    expect(a.rec.columns).toHaveLength(1);
    socks[0].terminate();
    vi.advanceTimersByTime(2000);
    expect(socks).toHaveLength(2); // reconnected
    vi.advanceTimersByTime(20_000); // silent: dropped and opened again
    expect(socks.length).toBeGreaterThan(2);
    vi.advanceTimersByTime(6 * 60_000);
    const n = socks.length;
    vi.advanceTimersByTime(10 * 60_000);
    expect(socks).toHaveLength(n); // idle: closed for good
    expect(orderBook('BTC-USD', { connect })).not.toBe(a);
  });
});
const snapshotMsg = { type: 'snapshot', bids: [['100.00', '2']], asks: [['100.02', '3']] };
