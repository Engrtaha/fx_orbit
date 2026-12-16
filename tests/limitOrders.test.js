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
const buy = (p, over = {}) => engine.placeLimit({ symbol: SYM, side: 'BUY', price: p, slPips: 50, tpPips: 100, ...over });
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
    engine.placeLimit({ symbol: SYM, side: 'SELL', price: 2410, slPips: 50, tpPips: 100 });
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

  it('refuses a price on the wrong side of the market', () => {
    expect(engine.limitRefusal(SYM, 'BUY', 2405)).toContain('below');
    expect(engine.limitRefusal(SYM, 'SELL', 2395)).toContain('above');
    expect(engine.limitRefusal('NOPE', 'BUY', 1)).toContain('not enabled');
    expect(buy(2405)).toBeNull();
    expect(buy(2390, { slPips: 0 })).toBeNull();
    expect(engine.orders).toEqual([]);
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
