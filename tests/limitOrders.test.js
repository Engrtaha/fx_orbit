import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';

const SETTINGS = { pairs: ['EUR/USD', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 10_000 };
seedStorage(SETTINGS);
const { engine } = await import('../src/data/marketEngine.js');
const { loadOrders } = await import('../src/data/orders.js');
const { stopTradingForToday, resumeTrading } = await import('../src/data/settings.js');

// A tab loads the app, waits while another one trades, then takes over.
localStorage.setItem('fxorbit-limit-orders', JSON.stringify([{ id: 'L-LATER', symbol: 'XAU/USD', side: 'BUY', price: 1, slPips: 1, tpPips: 1 }]));
const heldBeforeStart = engine.orders.length;
engine.start();
const heldAfterStart = engine.orders.map((o) => o.id);
clearInterval(engine.timer);
engine.timer = null;
engine.markAllTv(true);

const SYM = 'XAU/USD';
const s = () => engine.getState(SYM);
const price = (p) => engine.applyTvTick(SYM, { price: p });
const buy = (p, over = {}) => engine.placeOrder({ symbol: SYM, side: 'BUY', price: p, slPips: 50, tpPips: 100, ...over });
const events = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T16:00:00Z'));
  engine.trades = [];
  engine.dropOrders(() => true);
  events.length = 0;
  engine.onOrderEvent = (t) => events.push(t);
  price(2400);
});
afterEach(() => { engine.onOrderEvent = null; vi.useRealTimers(); });

describe('paper limit orders', () => {
  it('waits, then fills at its own price once the ask reaches it', () => {
    const spread = s().spread * s().pip;
    const o = buy(2390);
    expect(loadOrders()).toHaveLength(1); // survives a reload
    price(2390 + spread / 2); // the mid is close, the ask is not there yet
    expect(engine.getTrades()).toHaveLength(0);
    price(2390 - spread);
    const [t] = engine.getTrades();
    expect(t).toMatchObject({ status: 'open', side: 'BUY', entry: 2390, source: 'Manual' });
    expect(t.sl).toBeCloseTo(2390 - 50 * s().pip, 9);
    expect(t.tp).toBeCloseTo(2390 + 100 * s().pip, 9);
    expect(t.context.setup).toBe('limit order');
    expect(engine.orders.some((x) => x.id === o.id)).toBe(false);
    expect(loadOrders()).toEqual([]);
    expect(events[0]).toContain('filled');
  });

  it('a sell waits above the price and fills on a wick that reached it', () => {
    engine.placeOrder({ symbol: SYM, side: 'SELL', price: 2410, slPips: 50, tpPips: 100 });
    const at = Date.now() / 1000;
    const bar = (time, high) => ({ time, open: 2400, high, low: 2399, close: 2401, volume: 1 });
    engine.checkOrders(s(), 2401, bar(at - 30, 2420)); // this bar opened before the order
    expect(engine.getTrades()).toHaveLength(0);
    engine.checkOrders(s(), 2401, bar(at + 30, 2420));
    expect(engine.getTrades()[0]).toMatchObject({ side: 'SELL', entry: 2410 });
  });

  it('reads the saved orders when trading starts, not when the page loads', () => {
    expect(heldBeforeStart).toBe(0);
    expect(heldAfterStart).toEqual(['L-LATER']);
  });

  it('is a limit on the better side of the market and a stop on the other', () => {
    expect(engine.orderKind(SYM, 'BUY', 2390)).toBe('limit');
    expect(engine.orderKind(SYM, 'BUY', 2410)).toBe('stop');
    expect(engine.orderKind(SYM, 'SELL', 2410)).toBe('limit');
    expect(engine.orderKind(SYM, 'SELL', 2390)).toBe('stop');
    expect(engine.orderRefusal('NOPE', 'BUY', 1)).toContain('not enabled');
    expect(engine.orderRefusal(SYM, 'BUY', 0)).toContain('missing');
    expect(buy(2390, { slPips: 0 })).toBeNull();
    expect(engine.orders).toEqual([]);
  });

  it('a stop order fills at its price, or past it when the market jumps', () => {
    const spread = s().spread * s().pip;
    buy(2410);
    price(2409);
    expect(engine.getTrades()).toHaveLength(0);
    price(2410);
    expect(engine.getTrades()[0].entry).toBeCloseTo(2410 + spread, 9); // the ask there
    engine.trades = [];
    engine.placeOrder({ symbol: SYM, side: 'SELL', price: 2400, slPips: 50, tpPips: 100 });
    price(2380); // jumped straight over it
    expect(engine.getTrades()[0]).toMatchObject({ side: 'SELL' });
    expect(engine.getTrades()[0].entry).toBeCloseTo(2380 - spread, 9);
  });

  it('moves: the price takes its stop and target along, and a limit stays a limit', () => {
    const o = buy(2390);
    const now = () => engine.orders.find((x) => x.id === o.id);
    expect(engine.moveOrder(o.id, 'entry', 2385.004)).toBeNull();
    expect(now()).toMatchObject({ price: 2385, slPips: 50, tpPips: 100, kind: 'limit' });
    expect(engine.moveOrder(o.id, 'entry', 2420)).toContain('must stay below');
    expect(engine.moveOrder(o.id, 'sl', 2390)).toContain('losing side');
    expect(engine.moveOrder(o.id, 'tp', 2400)).toBeNull();
    expect(now().tpPips).toBeCloseTo(15 / s().pip, 6);
    expect(loadOrders()[0].price).toBe(2385);
    expect(engine.moveOrder('L-GONE', 'entry', 1)).toContain('gone');
  });

  it('is cancelled, with the reason, when the account rules refuse it at its price', () => {
    buy(2390, { slPips: 500 });
    buy(2380);
    price(2385);
    price(2375); // the first one is open: one trade per instrument
    expect(engine.getTrades().filter((t) => t.side === 'BUY')).toHaveLength(1);
    expect(engine.orders).toEqual([]);
    expect(events.at(-1)).toMatch(/cancelled at its price: .*open trade/);
    engine.trades = [];
    price(2400);
    buy(2390);
    stopTradingForToday();
    price(2380);
    expect(engine.getTrades()).toEqual([]);
    expect(events.at(-1)).toContain('paused');
    resumeTrading();
  });

  it('cancels by hand, and with its instrument', () => {
    const o = buy(2390);
    engine.cancelOrder(o.id);
    expect(engine.orders).toEqual([]);
    buy(2390);
    engine.applyUniverse(['EUR/USD']);
    expect(engine.orders).toEqual([]);
    engine.applyUniverse(SETTINGS.pairs);
    engine.markAllTv(true);
  });

  it('a gap the app did not watch: fills at its price, and the stop at its level', () => {
    buy(2390);
    vi.setSystemTime(new Date('2026-10-12T20:00:00Z')); // asleep for four hours
    price(2300);
    const [t] = engine.getTrades();
    expect(t.entry).toBe(2390);
    expect(t).toMatchObject({ status: 'closed', exitReason: 'SL Hit' });
    expect(t.exit).toBeCloseTo(t.sl, 9);
  });

  it('drops a damaged record instead of trading it', () => {
    localStorage.setItem('fxorbit-limit-orders', JSON.stringify([{ id: 'L-ABCDE', symbol: SYM, side: 'BUY', price: 'x', slPips: 1, tpPips: 1 }, null, 5]));
    expect(loadOrders()).toEqual([]);
    localStorage.setItem('fxorbit-limit-orders', '{broken');
    expect(loadOrders()).toEqual([]);
  });
});

describe('time nobody was watching is replayed', () => {
  const T0 = Date.parse('2026-10-12T16:00:00Z');
  const MIN = 60_000;
  // One-minute bars from `from`: [open, high, low, close] each.
  const bars = (from, rows) => rows.map(([open, high, low, close], k) => ({ time: from / 1000 + k * 60, open, high, low, close, volume: 1 }));
  const flat = (p, n) => Array.from({ length: n }, () => [p, p, p, p]);
  let feed;
  const settle = async () => { for (let k = 0; k < 10; k++) await Promise.resolve(); };
  const wake = async (minutes, p) => {
    vi.setSystemTime(new Date(T0 + minutes * MIN));
    price(p);
    await settle();
    price(p);
  };

  beforeEach(() => {
    feed = vi.fn();
    engine.catchUpLoader = async (...a) => { feed(...a); return { bars: feed.bars, stepSec: 60 }; };
    price(2400);
  });
  afterEach(() => { engine.catchUpLoader = null; });

  it('fills an order and takes its target at the times they were reached', async () => {
    buy(2390, { tpPips: 100 });
    feed.bars = bars(T0, [...flat(2400, 5), [2400, 2400, 2385.5, 2391], ...flat(2395, 10), [2395, 2405, 2395, 2404], ...flat(2404, 43)]);
    await wake(60, 2404);
    const [t] = engine.getTrades();
    expect(t).toMatchObject({ entry: 2390, status: 'closed', exitReason: 'TP Hit', exit: 2400 });
    expect(new Date(t.openedAt).toISOString()).toBe('2026-10-12T16:05:59.999Z');
    expect(new Date(t.closedAt).toISOString()).toBe('2026-10-12T16:16:59.999Z');
    expect(t.context.rsi).toBeUndefined(); // today's indicators are not that moment's
    expect(events[0]).toContain('while you were away, Mon 16:05 UTC');
    expect(engine.orders).toEqual([]);
    expect(feed).toHaveBeenCalledTimes(1);
  });

  it('a bar that fills it and runs on to the stop is a loss', async () => {
    buy(2390);
    feed.bars = bars(T0, [...flat(2400, 5), [2400, 2401, 2380, 2400], ...flat(2400, 10)]);
    await wake(16, 2400);
    expect(engine.getTrades()[0]).toMatchObject({ exitReason: 'SL Hit', exit: 2385 });
  });

  it('closes an open trade at the target it touched, though the price came back', async () => {
    const t = engine.openTrade({ symbol: SYM, side: 'BUY', slPips: 100, tpPips: 100 });
    price(2400);
    const { tp } = t;
    feed.bars = bars(T0, [...flat(2400, 3), [2400, tp + 1, 2400, 2402], ...flat(2399, 20)]);
    await wake(24, 2399);
    expect(t).toMatchObject({ status: 'closed', exitReason: 'TP Hit', exit: tp });
    expect(events.at(-1)).toContain('closed while you were away: TP Hit');
  });

  it('a gap through the stop fills at the open after the gap, not at the level', async () => {
    const t = engine.openTrade({ symbol: SYM, side: 'BUY', slPips: 100, tpPips: 100 });
    feed.bars = bars(T0, [...flat(2400, 3), ...flat(2350, 20)]);
    await wake(23, 2350);
    expect(t).toMatchObject({ exitReason: 'SL Hit', exit: 2350 });
  });

  it('closes FX trades with the week', async () => {
    const friday = Date.parse('2026-10-16T20:50:00Z'); // ten minutes before the close
    vi.setSystemTime(new Date(friday));
    price(2400);
    const t = engine.openTrade({ symbol: SYM, side: 'BUY', slPips: 1000, tpPips: 1000 });
    price(2400);
    feed.bars = bars(friday, flat(2401, 10));
    vi.setSystemTime(new Date('2026-10-18T22:30:00Z'));
    price(2410);
    await settle();
    expect(t).toMatchObject({ exitReason: 'Weekend Close', exit: 2401 });
  });

  it('touches nothing on the instrument until the replay is in, and goes on without it when it fails', async () => {
    buy(2390);
    let fail;
    engine.catchUpLoader = () => new Promise((_, reject) => { fail = reject; });
    vi.setSystemTime(new Date(T0 + 60 * MIN));
    price(2380);
    await settle();
    price(2380);
    expect(engine.getTrades()).toEqual([]); // held
    fail(new Error('bridge down'));
    await settle();
    price(2380);
    expect(engine.getTrades()[0]).toMatchObject({ entry: 2390 }); // the old way: filled at its level
  });

  it('waits for the archived trades before filling anything', async () => {
    engine.bookReady = false;
    buy(2390);
    price(2380);
    expect(engine.orders).toHaveLength(1);
    engine.bookReady = true;
    price(2380);
    expect(engine.orders).toEqual([]);
  });

  it('ignores what happened before an order was placed', async () => {
    vi.setSystemTime(new Date(T0 + 10 * MIN));
    price(2400);
    buy(2390);
    feed.bars = bars(T0, [...flat(2400, 5), [2400, 2400, 2380, 2400], ...flat(2400, 60)]);
    await wake(40, 2400);
    expect(engine.getTrades()).toEqual([]);
    expect(engine.orders).toHaveLength(1);
  });
});
