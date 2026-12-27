import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD' });
const {
  engine, fmt, marketClosed, symbolMarketClosed, volatilityPips, TIMEFRAMES, CHART_TIMEFRAMES, barCloseIn, tfPeriodMs,
  findReversals, latestReversal, reversalAt,
} = await import('../src/data/marketEngine.js');
const { UNIVERSE, stopTradingForToday, resumeTrading, inAccount } = await import('../src/data/settings.js');
const { statR } = await import('../src/utils/tradeStats.js');

engine.start();
clearInterval(engine.timer);
engine.timer = null; // no background ticks — tests drive prices themselves
engine.markAllTv(true); // positions require a live feed; these tests stand in for it

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T16:00:00Z')); // Monday, FX open
});
afterEach(() => vi.useRealTimers());

describe('engine universe', () => {
  it('instantiates only the enabled pairs while keeping the full universe', () => {
    expect(engine.getSnapshot().map((s) => s.symbol).sort()).toEqual(['US100', 'XAU/USD']);
    expect(engine.defs.size).toBe(UNIVERSE.length);
  });

  it('derives bid/ask around mid by the spread', () => {
    for (const s of engine.getSnapshot()) {
      expect(s.ask - s.bid).toBeCloseTo(s.spread * s.pip, 12);
      expect(s.changePct).toBeCloseTo(((s.mid - s.dayOpen) / s.dayOpen) * 100, 12);
    }
  });

  it('computes realised volatility from the 1m history', () => {
    for (const s of engine.getSnapshot()) {
      expect(volatilityPips(s)).toBeGreaterThan(0);
    }
  });

  it('applyUniverse swaps the live set and persists the selection', () => {
    engine.applyUniverse(['XAU/USD']);
    expect(engine.getSnapshot().map((s) => s.symbol)).toEqual(['XAU/USD']);
    expect(JSON.parse(localStorage.getItem('fxorbit-settings')).pairs).toEqual(['XAU/USD']);
    engine.applyUniverse(['US100', 'XAU/USD']);
    expect(engine.getSnapshot()).toHaveLength(2);
  });
});

describe('trade lifecycle', () => {
  it('opens a buy at the ask (mid + spread) with stops sized in pips from the fill', () => {
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20, source: 'Test' });
    const fill = s.mid + s.spread * s.pip;
    expect(t.status).toBe('open');
    expect(t.entry).toBeCloseTo(fill, 9);
    expect(t.sl).toBeCloseTo(fill - 10 * s.pip, 9);
    expect(t.tp).toBeCloseTo(fill + 20 * s.pip, 9);
    expect(engine.openTrade({ symbol: 'NOPE', side: 'BUY', slPips: 5, tpPips: 10 })).toBeNull();
    engine.closeTrade(t, s.mid, 'Manual cleanup');
  });

  it('refuses to open a position while the feed is simulated', () => {
    const s = engine.getState('XAU/USD');
    engine.setTvLive('XAU/USD', false);
    expect(engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull();

    engine.setTvLive('XAU/USD', true);
    const live = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(live).not.toBeNull();
    engine.closeTrade(live, s.mid, 'Manual cleanup');
  });

  it('closes BUY trades at take profit with pip accounting', () => {
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    s.mid = t.tp + s.pip;
    engine.checkTradeExits(s);
    expect(t.status).toBe('closed');
    expect(t.exitReason).toBe('TP Hit');
    expect(t.pips).toBe(20);
    expect(t.pnl).toBeCloseTo(t.pips * t.lots * engine.pipValueUsd('XAU/USD'), 2); // booked in cents
  });

  it('closes SELL trades at stop loss with negative pips', () => {
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'SELL', slPips: 15, tpPips: 25 });
    expect(t.sl).toBeCloseTo(t.entry + 15 * s.pip, 12);
    s.mid = t.sl;
    engine.checkTradeExits(s);
    expect(t.exitReason).toBe('SL Hit');
    expect(t.pips).toBe(-15);
  });

  it('closes a trade at the market when its time stop runs out, and not before', () => {
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20, maxHoldMs: 6 * 3600e3 });
    t.openedAt = Date.now() - 5 * 3600e3; // 5 h of a 6 h hold
    engine.checkTradeExits(s);
    expect(t.status).toBe('open');
    t.openedAt = Date.now() - 6 * 3600e3;
    engine.checkTradeExits(s, s.mid);
    expect(t).toMatchObject({ status: 'closed', exitReason: 'Time Stop', exit: s.mid });

    // No hold set: it stays open however long it has run.
    const u = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    u.openedAt = Date.now() - 7 * 24 * 3600e3;
    engine.checkTradeExits(s);
    expect(u.status).toBe('open');
    u.openedAt = Date.now(); // a week of financing would trip the daily loss limit for later tests
    engine.closeTrade(u, u.entry, 'cleanup');
  });

  it('charges overnight financing on close, as the backtest does', () => {
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    t.openedAt = Date.now() - 4 * 24 * 3600e3; // any 4 days hold a weekday rollover, whatever the (fake) clock says
    t.lots = 0.01; // small, so the charge cannot trip the daily loss limit for later tests
    engine.closeTrade(t, t.entry, 'flat');
    expect(t.context.swapUsd).toBeLessThan(0); // long gold pays the USD rate plus markup
    expect(t.pnl).toBeCloseTo(t.context.swapUsd, 2);
    expect(t.pips).toBe(0);
  });

  it('allows only one open trade per symbol until TP or SL closes it', () => {
    const first = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(first).not.toBeNull();
    expect(engine.openTrade({ symbol: 'XAU/USD', side: 'SELL', slPips: 10, tpPips: 20, source: 'Strategy' })).toBeNull();
    expect(engine.hasOpenTrade('XAU/USD')).toBe(true);
    expect(engine.getTrades().filter((t) => t.status === 'open' && t.symbol === 'XAU/USD')).toHaveLength(1);

    engine.closeTrade(first, first.sl, 'SL Hit');
    expect(engine.hasOpenTrade('XAU/USD')).toBe(false);
    const next = engine.openTrade({ symbol: 'XAU/USD', side: 'SELL', slPips: 10, tpPips: 20 });
    expect(next).not.toBeNull();
    engine.closeTrade(next, next.entry, 'cleanup');
  });

  it('lets each armed book of an instrument hold its own position, at its share of the risk', () => {
    const book = (id) => ({ id, pair: 'XAU/USD', armed: true, backtest: { version: 4, passed: true } });
    engine.syncStrategies([book('a'), book('b')]);
    const of = (strategyId, side = 'BUY') => engine.openTrade({ symbol: 'XAU/USD', side, slPips: 10, tpPips: 20, source: 'Strategy', strategyId });
    const a = of('a');
    const b = of('b', 'SELL'); // another book, even the other way
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(of('a')).toBeNull(); // one position a book
    expect(engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull(); // not a book: one per instrument
    engine.closeTrade(a, a.entry, 'cleanup');
    engine.closeTrade(b, b.entry, 'cleanup');
    const manual = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(a.lots / manual.lots).toBeCloseTo(0.5, 2); // two armed books: half a trade's risk each
    expect(b.lots).toBe(a.lots);
    expect(of('a')).toBeNull(); // a manual position keeps the books out
    engine.closeTrade(manual, manual.entry, 'cleanup');
    engine.syncStrategies([]);
  });

  it('sizes a trial book at its own fraction and leaves the other books\' split alone', () => {
    const book = (id, riskScale = null) => ({ id, pair: 'XAU/USD', armed: true, riskScale, backtest: { version: 4, passed: true } });
    engine.syncStrategies([book('a'), book('b'), book('t', 0.2)]);
    const of = (strategyId) => engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20, source: 'Strategy', strategyId });
    const [a, t] = [of('a'), of('t')];
    engine.closeTrade(a, a.entry, 'cleanup');
    engine.closeTrade(t, t.entry, 'cleanup');
    const manual = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(a.lots / manual.lots).toBeCloseTo(0.5, 2); // still two full books: the trial one is not in the split
    expect(t.lots / manual.lots).toBeCloseTo(0.2, 2);
    engine.closeTrade(manual, manual.entry, 'cleanup');
    engine.syncStrategies([]);
  });

  it('counts an instrument once toward the same-currency limit, however many books hold it', () => {
    const book = (id) => ({ id, pair: 'XAU/USD', armed: true, backtest: { version: 4, passed: true } });
    engine.syncStrategies([book('a'), book('b'), book('c')]);
    const open = ['a', 'b', 'c'].map((strategyId) => engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20, source: 'Strategy', strategyId }));
    expect(open.every(Boolean)).toBe(true); // three longs on gold lean short USD once, under the limit of 2
    expect(engine.riskBlock('US100', 'BUY')).toBeNull();
    for (const t of open) engine.closeTrade(t, t.entry, 'cleanup');
    engine.syncStrategies([]);
  });

  it('blocks new entries while paused but still manages existing exits', () => {
    const s = engine.getState('XAU/USD');
    const open = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    stopTradingForToday();
    try {
      expect(engine.openTrade({ symbol: 'XAU/USD', side: 'SELL', slPips: 10, tpPips: 20 })).toBeNull();
      s.mid = open.tp;
      engine.checkTradeExits(s);
      expect(open).toMatchObject({ status: 'closed', exitReason: 'TP Hit' });

      vi.setSystemTime(new Date('2026-10-13T00:00:00Z'));
      const next = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
      expect(next).not.toBeNull();
      engine.closeTrade(next, next.entry, 'cleanup');
    } finally {
      resumeTrading();
    }
  });

  it('closes a trade manually at the last live price and refuses a simulated mark', () => {
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    const exit = s.mid + 2 * s.pip;
    engine.applyTvTick('XAU/USD', { price: exit });
    // +2 pips of mid, minus the spread paid at entry
    expect(engine.closeTradeManually(t)).toMatchObject({ status: 'closed', exitReason: 'Manual Close', exit, pips: +(2 - s.spread).toFixed(1) });

    const next = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    engine.setTvLive('XAU/USD', false);
    s.lastLiveMid = null;
    expect(engine.closeTradeManually(next)).toBeNull();
    expect(next.status).toBe('open');
    engine.setTvLive('XAU/USD', true);
    engine.closeTrade(next, next.entry, 'cleanup');
  });

  it('ignores repeat closes and keeps stats consistent with the book', () => {
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    engine.closeTrade(t, s.mid + 3 * s.pip, 'Manual');
    const pipsBefore = t.pips;
    engine.closeTrade(t, s.mid, 'Manual again');
    expect(t.pips).toBe(pipsBefore);

    const closed = engine.getTrades().filter((x) => x.status === 'closed');
    const open = engine.getTrades().filter((x) => x.status === 'open');
    const stats = engine.tradeStats();
    expect(stats.closedCount).toBe(closed.length);
    expect(stats.openCount).toBe(open.length);
    expect(stats.netPnl).toBeCloseTo(+closed.reduce((a, x) => a + x.pnl, 0).toFixed(2), 2);
    const wins = closed.filter((x) => x.pnl > 0).length;
    expect(stats.winRate).toBe(Math.round((wins / closed.length) * 100));
  });

  it('books a signal outcome once and notifies dashboard subscribers', () => {
    let heard = 0;
    const off = engine.subscribe(() => { heard += 1; });
    const outcome = {
      id: 'SIG-test-outcome', symbol: 'XAU/USD', side: 'LONG', entry: 2400, sl: 2390, tp: 2420,
      slPips: 100, lots: 0.01, pips: 200, status: 'tp', exitPrice: 2420,
      createdAt: Date.now() - 60_000, closedAt: Date.now(), summary: 'test signal',
    };
    const trade = engine.bookSignalOutcome(outcome);
    expect(trade).toMatchObject({ id: outcome.id, side: 'BUY', status: 'closed', exitReason: 'TP Hit', source: 'Trade Signal' });
    expect(trade.pnl).toBeCloseTo(200 * 0.01 * engine.pipValueUsd('XAU/USD'), 2);
    expect(heard).toBe(1);
    expect(engine.bookSignalOutcome(outcome)).toBeNull();
    expect(engine.getTrades().filter((t) => t.id === outcome.id)).toHaveLength(1);
    expect(heard).toBe(1);
    const idx = engine.getTrades().findIndex((t) => t.id === outcome.id);
    if (idx >= 0) engine.getTrades().splice(idx, 1);
    off();
  });
});

describe('risk-based position sizing', () => {
  const big = (over = {}) => seedStorage({
    pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000, ...over,
  });

  it('risks the configured slice of equity whatever the stop width', () => {
    big();
    const eq = engine.accountEquity();
    const pct = engine.riskPct();
    for (const slPips of [25, 60, 237]) {
      const loss = (engine.riskLots(slPips) / 0.1) * slPips; // $ at a stop-out
      expect(Math.abs(loss - eq * pct) / (eq * pct)).toBeLessThan(0.02); // lot rounding
    }
  });

  it('sizes off the Risk Per Trade setting and clamps a wild one', () => {
    big({ riskPerTrade: 1 });
    expect(engine.riskPct()).toBe(0.01);
    const atOne = engine.riskLots(50);
    big({ riskPerTrade: 4 });
    expect(engine.riskPct()).toBe(0.04);
    expect(engine.riskLots(50)).toBeCloseTo(4 * atOne, 2);
    big({ riskPerTrade: 400 });   // a mistyped percentage must not size the account away
    expect(engine.riskPct()).toBe(0.1);
    big({ riskPerTrade: 'nonsense' }); // dropped by the settings boundary, so the default stands
    expect(engine.riskPct()).toBe(0.02);
  });

  it('shrinks the position as the stop widens', () => {
    big();
    expect(engine.riskLots(237)).toBeLessThan(engine.riskLots(25));
  });

  it('opens the trade at the sized lot', () => {
    big();
    engine.setTvLive('XAU/USD', true);
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 40, tpPips: 80, source: 'Test' });
    expect(t.lots).toBe(engine.riskLots(40));
    engine.closeTrade(t, engine.getState('XAU/USD').mid, 'Manual cleanup');
  });

  it('never sizes below the smallest unit when the account is under water', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: -5000 });
    expect(engine.accountEquity()).toBeLessThan(0);
    expect(engine.riskLots(30)).toBe(0.000001);
  });

  it('keeps a small account at its risk on a wide-pip instrument', () => {
    // $126 at 2% risks $2.52. At the old 0.01-lot floor a 600-pip BTC stop
    // lost $60 and its 2.5R target paid $150 — trades bigger than the account.
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 126, riskPerTrade: 2 });
    engine.trades = []; // a clean $126 book: earlier tests' spread costs belong to bigger accounts
    const risk = engine.accountEquity() * 0.02; // ≈ $2.52
    expect(risk).toBeLessThan(3);
    for (const slPips of [25, 112, 600, 2400]) {
      const loss = (engine.riskLots(slPips) / 0.1) * slPips;
      expect(loss).toBeLessThanOrEqual(risk + 1e-9);
      expect(loss).toBeGreaterThan(risk * 0.99);
    }
  });

  it('caps what a paper-thin stop would otherwise demand', () => {
    big();
    expect(engine.riskLots(1)).toBe(10);
  });

  it('treats a missing or nonsense stop as the smallest unit', () => {
    big();
    expect(engine.riskLots(0)).toBe(0.000001);
    expect(engine.riskLots(undefined)).toBe(0.000001);
  });
});

describe('archive hydration', () => {
  it('starts with an empty book — no generated demo trades', () => {
    expect(engine.getTrades().every((t) => /^T-/.test(t.id))).toBe(true);
  });

  it('restores archived rows, re-arms open trades and keeps ids unique', () => {
    const n = engine.loadTrades([
      { id: 'T-120', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.1, entry: 3000, sl: 2980, tp: 3050, openedAt: 1760000000000 },
      { id: 'T-121', symbol: 'XAU/USD', side: 'SELL', status: 'closed', lots: 0.1, entry: 3000, sl: 3020, tp: 2950, exit: 2950, pips: 50, pnl: 50, exitReason: 'TP Hit', openedAt: 1759999000000, closedAt: 1760000000000 },
      { id: 'bogus' }, // incomplete rows are ignored
    ]);
    expect(n).toBe(2);

    const restored = engine.getTrades().find((t) => t.id === 'T-120');
    expect(restored.openTick).toBe(engine.tickCount);
    expect(engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull();

    engine.closeTrade(restored, restored.entry, 'cleanup');
    const fresh = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(fresh.id).toMatch(/^T-[0-9A-Z]{11}$/);
    expect(['T-120', 'T-121']).not.toContain(fresh.id);
    engine.closeTrade(fresh, engine.getState('XAU/USD').mid, 'cleanup');
    expect(engine.loadTrades([])).toBe(0); // nothing to restore leaves the book alone
  });
});

describe('weekend market hours', () => {
  const at = (iso) => marketClosed(new Date(iso));

  // 17:00 New York: 21:00 UTC under US daylight time (October 2026), 22:00 UTC in winter.
  it('stays open through the week and until New York shuts on Friday', () => {
    expect(at('2026-10-09T13:00:00Z').closed).toBe(false); // Fri afternoon
    expect(at('2026-10-09T20:59:59Z').closed).toBe(false); // one second before the close (EDT)
    expect(at('2026-12-11T21:59:59Z').closed).toBe(false); // winter: one second before 22:00
  });

  it('closes at 17:00 New York on Friday and holds through Saturday', () => {
    const fri = at('2026-10-09T21:00:00Z');
    expect(fri.closed).toBe(true);
    expect(fri.reopensAt.toISOString()).toBe('2026-10-11T21:00:00.000Z');
    const sat = at('2026-10-10T16:00:00Z');
    expect(sat.closed).toBe(true);
    expect(sat.reopensAt.toISOString()).toBe('2026-10-11T21:00:00.000Z');
    const winter = at('2026-12-11T22:00:00Z');
    expect(winter.closed).toBe(true);
    expect(winter.reopensAt.toISOString()).toBe('2026-12-13T22:00:00.000Z');
  });

  it('reopens at 17:00 New York on Sunday for the Sydney session', () => {
    expect(at('2026-10-11T20:59:00Z').closed).toBe(true);
    expect(at('2026-10-11T21:00:00Z').closed).toBe(false);
    expect(at('2026-12-13T21:30:00Z').closed).toBe(true); // winter: still shut until 22:00
    expect(at('2026-12-13T22:00:00Z').closed).toBe(false);
    expect(at('2026-10-12T02:00:00Z').closed).toBe(false); // Mon 02:00
  });

  it('keeps normal entries and trade management closed while the tape is shut', () => {
    expect(engine.bookOpenFor(engine.getState('XAU/USD'))).toBe(true);
    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    expect(engine.bookOpenFor(engine.getState('XAU/USD'))).toBe(false);
    vi.setSystemTime(new Date('2026-10-12T16:00:00Z'));
    expect(engine.bookOpenFor(engine.getState('XAU/USD'))).toBe(true);
  });

  it('closes FX and index trades at the weekend boundary with realized profit or loss', () => {
    vi.setSystemTime(new Date('2026-10-09T20:59:00Z'));
    engine.setTvLive('XAU/USD', true);
    engine.setTvLive('US100', true);
    const gold = engine.getState('XAU/USD');
    const index = engine.getState('US100');
    const long = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 50 });
    const short = engine.openTrade({ symbol: 'US100', side: 'SELL', slPips: 20, tpPips: 50 });
    engine.applyTvTick('XAU/USD', { price: long.entry + 5 * gold.pip });
    engine.applyTvTick('US100', { price: short.entry + 7 * index.pip });

    vi.setSystemTime(new Date('2026-10-09T21:00:00Z'));
    engine.tick();

    expect(long).toMatchObject({ status: 'closed', exitReason: 'Weekend Close', pips: 5 });
    expect(long.exit).toBeCloseTo(long.entry + 5 * gold.pip, 8);
    expect(long.pnl).toBeGreaterThan(0);
    expect(short).toMatchObject({ status: 'closed', exitReason: 'Weekend Close', pips: -7 });
    expect(short.exit).toBeCloseTo(short.entry + 7 * index.pip, 8);
    expect(short.pnl).toBeLessThan(0);
    expect(engine.getTrades().filter((t) => t.status === 'open')).toHaveLength(0);
    expect(engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 50 })).toBeNull();

    vi.setSystemTime(new Date('2026-10-11T21:00:00Z'));
    const reopened = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 50 });
    expect(reopened).not.toBeNull();
    engine.closeTrade(reopened, reopened.entry, 'cleanup');
  });

  it('uses a final TP or SL hit before applying the weekend close', () => {
    vi.setSystemTime(new Date('2026-10-09T20:59:00Z'));
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 50 });
    s.mid = t.tp;
    s.liveCandle.close = t.tp;
    s.lastLiveMid = t.tp;

    vi.setSystemTime(new Date('2026-10-09T21:00:00Z'));
    engine.tick();

    expect(t).toMatchObject({ status: 'closed', exitReason: 'TP Hit', exit: t.tp, pips: 50 });
  });

  it('holds a weekend-holding book\'s trade through Friday and fills a gapped stop at the open', () => {
    vi.setSystemTime(new Date('2026-10-09T20:59:00Z'));
    engine.setTvLive('XAU/USD', true);
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 50, context: { holdWeekend: true } });
    engine.applyTvTick('XAU/USD', { price: t.entry + 5 * s.pip });
    vi.setSystemTime(new Date('2026-10-09T21:00:00Z'));
    engine.tick();
    expect(t.status).toBe('open');

    // The stop has trailed above the entry; Monday opens under it. Nobody
    // filled at the level while the market was shut: the fill is the open.
    t.sl = t.entry + 10 * s.pip;
    vi.setSystemTime(new Date('2026-10-11T21:00:05Z'));
    const open = t.entry + 4 * s.pip;
    engine.applyTvTick('XAU/USD', { price: open });
    engine.tick();
    expect(t).toMatchObject({ status: 'closed', exitReason: 'SL Hit' });
    expect(t.exit).toBeCloseTo(open, 6);
  });

  it('never liquidates an FX trade on a simulated weekend price', () => {
    vi.setSystemTime(new Date('2026-10-09T20:59:00Z'));
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 50 });
    engine.setTvLive('XAU/USD', false);
    s.lastLiveMid = null;
    s.mid = t.tp + 100 * s.pip;

    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    engine.tick();

    expect(t.status).toBe('open');
    expect(t.exitReason).toBeUndefined();
    engine.closeTrade(t, t.entry, 'cleanup');
    engine.setTvLive('XAU/USD', true);
  });
});

describe('crypto universe (24/7)', () => {
  it('lists crypto pairs in their own group with the alwaysOpen flag', () => {
    const crypto = UNIVERSE.filter((d) => d.group === 'Crypto');
    expect(crypto.length).toBeGreaterThanOrEqual(7);
    expect(crypto.map((d) => d.symbol)).toEqual(
      expect.arrayContaining(['BTC/USD', 'ETH/USD', 'SOL/USD', 'BNB/USD', 'XRP/USD', 'DOGE/USD', 'ADA/USD']),
    );
    expect(crypto.every((d) => d.alwaysOpen && d.pip > 0 && d.decimals > 0)).toBe(true);
  });

  it('keeps crypto open through the weekend while FX and indices stay shut', () => {
    const sat = new Date('2026-10-10T16:00:00Z');
    expect(symbolMarketClosed('BTC/USD', sat).closed).toBe(false);
    expect(symbolMarketClosed('ETH/USD', sat).closed).toBe(false);
    expect(symbolMarketClosed('EUR/USD', sat).closed).toBe(true);
    expect(symbolMarketClosed('US100', sat).closed).toBe(true);
  });

  it('opens and manages a crypto trade on a Saturday', () => {
    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    engine.applyUniverse(['BTC/USD']);
    engine.setTvLive('BTC/USD', true);
    const s = engine.getState('BTC/USD');
    expect(engine.bookOpenFor(s)).toBe(true);
    const t = engine.openTrade({ symbol: 'BTC/USD', side: 'BUY', slPips: 150, tpPips: 400 });
    expect(t).not.toBeNull();
    engine.closeWeekendPositions(s);
    expect(t.status).toBe('open');
    s.mid = t.tp;
    s.lastLiveMid = t.tp;
    engine.checkTradeExits(s);
    expect(t).toMatchObject({ status: 'closed', exitReason: 'TP Hit' });
    engine.applyUniverse(['US100', 'XAU/USD']);
  });
});

describe('bar close countdown', () => {
  it('gives every timeframe a period in milliseconds', () => {
    expect(TIMEFRAMES.map(tfPeriodMs)).toEqual([60000, 300000, 900000, 3600000, 14400000, 86400000]);
  });

  it('counts down to the epoch-aligned boundary the candles roll on', () => {
    expect(barCloseIn('1m', 75000)).toBe(45000);            // 15s into the minute
    expect(barCloseIn('5m', 340000)).toBe(260000);          // 40s into the 5m bar
    expect(barCloseIn('1D', Date.UTC(2026, 9, 12, 22, 0, 0))).toBe(7200000); // to midnight UTC
    expect(barCloseIn('4H', Date.UTC(2026, 9, 12, 5, 30, 0))).toBe(9000000); // to 08:00 UTC
  });

  it('ends the weekly bar with the trading week, not on the epoch grid', () => {
    expect(CHART_TIMEFRAMES.map(tfPeriodMs)).toEqual(
      [1, 2, 3, 5, 10, 15, 30, 60, 240, 1440, 10080].map((m) => m * 60000));
    const at = (iso) => Date.parse(iso);
    const closes = (iso, symbol) => new Date(at(iso) + barCloseIn('1W', at(iso), symbol)).toISOString().slice(0, 16);
    expect(closes('2026-12-16T13:00:00Z', 'EUR/USD')).toBe('2026-12-18T22:00'); // Friday 17:00 New York
    expect(closes('2026-12-18T22:30:00Z', 'EUR/USD')).toBe('2026-12-25T22:00'); // after the close: next week's
    expect(closes('2026-07-01T13:00:00Z', 'EUR/USD')).toBe('2026-07-03T21:00'); // daylight time
    expect(closes('2026-12-16T13:00:00Z', 'BTC/USD')).toBe('2026-12-21T00:00'); // Monday 00:00 UTC
    expect(closes('2026-12-21T00:00:00Z', 'BTC/USD')).toBe('2026-12-28T00:00');
    expect(closes('2026-12-20T09:00:00Z', 'BTC/USD')).toBe('2026-12-21T00:00'); // Sunday
  });

  it('hands a brand new bar the full period', () => {
    expect(barCloseIn('15m', 900000)).toBe(900000);
    expect(barCloseIn('1m', 0)).toBe(60000);
  });
});

describe('a dropped live feed invents nothing', () => {
  it('holds every price and bar while the link is down, and walks only when the feed is switched off', () => {
    seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.applyUniverse([]);
    engine.applyUniverse(['XAU/USD']);
    engine.markAllTv(false);
    const snap = () => JSON.stringify([engine.getState('XAU/USD').mid, engine.getCandles('XAU/USD', '1m').at(-1)]);
    try {
      engine.feedWanted = true;
      const before = snap();
      for (let i = 0; i < 40; i += 1) engine.tick();
      expect(snap()).toBe(before);
      engine.feedWanted = false;
      for (let i = 0; i < 40; i += 1) engine.tick();
      expect(snap()).not.toBe(before);
    } finally { engine.feedWanted = false; }
  });
});

describe('simulated bars follow the wall clock', () => {
  const bucket = (ms, stepSec) => Math.floor(ms / 1000 / stepSec) * stepSec;

  it('never paints a bar ahead of the clock, and rolls on its own boundary', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const t0 = Date.parse('2026-10-12T10:00:30Z');
      vi.setSystemTime(new Date(t0));
      seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
      // Rebuild the state under the pinned clock: its seeded history was
      // generated at import time, so an existing state carries real-world bars.
      engine.applyUniverse([]);
      engine.applyUniverse(['XAU/USD']);
      engine.markAllTv(false); // drive the simulated walk, not the feed

      // 40 ticks is ~5 simulated minutes: rolling every 8 ticks used to stamp
      // bars a quarter of an hour into the future on every timeframe.
      for (let i = 0; i < 40; i += 1) engine.tick();
      for (const [tf, step] of [['1m', 60], ['15m', 900], ['1D', 86400]]) {
        const arr = engine.getCandles('XAU/USD', tf);
        expect(arr[arr.length - 1].time).toBe(bucket(t0, step));
      }

      vi.setSystemTime(new Date(t0 + 65_000)); // one minute boundary passed
      for (let i = 0; i < 3; i += 1) engine.tick();
      const m1 = engine.getCandles('XAU/USD', '1m');
      expect(m1[m1.length - 1].time).toBe(bucket(t0 + 65_000, 60));
      const m15 = engine.getCandles('XAU/USD', '15m');
      expect(m15[m15.length - 1].time).toBe(bucket(t0, 900)); // 15m has not rolled yet
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('archive rows and hostile listeners', () => {
  it('turns NULL archive columns into values the pages can format', () => {
    const n = engine.loadTrades([
      { id: 'T-900', symbol: 'XAU/USD', side: 'BUY', status: 'open' },
      { id: 'T-901', symbol: 'XAU/USD', side: 'SELL', status: 'closed' },
    ]);
    expect(n).toBe(2);
    const open = engine.getTrades().find((t) => t.id === 'T-900');
    const closed = engine.getTrades().find((t) => t.id === 'T-901');
    expect(() => fmt(open.exit, 2)).not.toThrow();
    expect(() => fmt(open.pnl, 2)).not.toThrow();
    expect(open.closedAt).toBeNull();
    expect(open.openTick).toBe(engine.tickCount);
    expect(() => closed.exitReason.toUpperCase()).not.toThrow();
    expect(engine.tradeStats().closedCount).toBe(
      engine.getTrades().filter((t) => t.status === 'closed').length,
    );
    engine.closeTrade(open, open.entry, 'cleanup');
  });

  it('prices a close in the instrument\'s own pip even with no live state', () => {
    expect(engine.pipFor('USD/JPY')).toBe(0.01);
    expect(engine.pipFor('US100')).toBe(1);
    expect(engine.pipFor('DOGE/USD')).toBe(0.00001);
    const t = {
      id: 'T-902', symbol: 'DOGE/USD', side: 'BUY', status: 'open',
      entry: 0.08, exit: null, pips: null, pnl: null, lots: 0.1, closedAt: null,
    };
    engine.trades.push(t);
    engine.closeTrade(t, 0.09, 'Manual');
    // a 0.01 move is 1000 DOGE pips; the old 0.0001 guess booked it 100x smaller
    expect(t.pips).toBeCloseTo(1000, 6);
  });

  it('keeps every other subscriber alive when one of them throws', () => {
    let heard = 0;
    const offBad = engine.subscribe(() => { throw new Error('a page broke mid-render'); });
    const offGood = engine.subscribe(() => { heard += 1; });
    engine.emit();
    engine.emit();
    offBad();
    offGood();
    expect(heard).toBe(2);
  });

  it('closes an open trade when its pair is switched off', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.setTvLive('XAU/USD', true);
    const spread = engine.getState('XAU/USD').spread;
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 40 });
    expect(t.status).toBe('open');
    engine.applyUniverse(['US100']);
    expect(engine.getState('XAU/USD')).toBeUndefined();
    expect(t.status).toBe('closed');
    expect(t.exitReason).toBe('Pair disabled');
    expect(t.pips).toBe(-spread); // closed at mid: only the spread paid at entry is lost
    expect(engine.getTrades().filter((x) => x.status === 'open').length).toBe(0);
  });
});

describe('trades are only managed on live prices', () => {
  it('never closes a trade on the simulated walk', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.setTvLive('XAU/USD', true);
    const s = engine.getState('XAU/USD');
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 40 });
    // Feed drops; the walk restarts far below the stop (as after a reload,
    // where it starts from the catalog seed). Only live prices may close it.
    engine.setTvLive('XAU/USD', false);
    s.liveCandle.close = t.sl - 500 * s.pip;
    engine.tickCount = t.openTick + 1000;
    engine.tick();
    expect(t.status).toBe('open');
    engine.setTvLive('XAU/USD', true);
    engine.closeTrade(t, t.entry, 'cleanup');
  });

  it('does not rescale a restored trade when the feed reprices the symbol', () => {
    engine.markAllTv(false);
    engine.loadTrades([
      { id: 'T-950', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.01, entry: 4100, sl: 4090, tp: 4145, openedAt: Date.now() },
    ]);
    const t = engine.getTrades().find((x) => x.id === 'T-950');
    engine.applyTvTick('XAU/USD', { price: 4101 }); // the seed sits near 2384
    expect(t.entry).toBe(4100);
    expect(t.sl).toBe(4090);
    expect(t.tp).toBe(4145);
    engine.closeTrade(t, t.entry, 'cleanup');
  });

  it('closes a disabled pair flat when there is no live price', () => {
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.setTvLive('XAU/USD', true);
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 40 });
    engine.setTvLive('XAU/USD', false);
    engine.getState('XAU/USD').lastLiveMid = null; // no feed price yet (earlier tests leave one)
    engine.getState('XAU/USD').mid += 300;
    engine.applyUniverse(['US100']);
    expect(t.exitReason).toBe('Pair disabled');
    expect(t.pnl).toBe(0);
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.markAllTv(true);
  });
});

describe('account window', () => {
  it('counts only trades closed since the account started', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 126 });
    engine.trades = [];
    engine.loadTrades([
      { id: 'T-960', symbol: 'BTC/USD', side: 'BUY', status: 'closed', lots: 0.01, entry: 1, exit: 2, pips: 2030, pnl: 203, openedAt: 1000, closedAt: 2000 },
      { id: 'T-961', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.001, entry: 1, exit: 2, pips: 50, pnl: 5, openedAt: 5000, closedAt: 6000 },
    ]);
    expect(engine.accountEquity()).toBe(334);
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 126, accountSince: 3000 });
    expect(engine.accountEquity()).toBe(131);
    expect(engine.tradeStats().closedCount).toBe(1);
    expect(engine.getTrades()).toHaveLength(2); // history itself is untouched
    engine.trades = [];
  });
});

describe('reversal detection', () => {
  const flat = (n) => Array.from({ length: n }, (_, i) => ({
    time: i * 60, open: 100.4, high: 101, low: 100, close: 100.6,
  }));

  it('marks a swept high that closes back inside the range', () => {
    const bars = [...flat(25), { time: 25 * 60, open: 100.8, high: 102, low: 100.1, close: 100.2 }, { time: 26 * 60, open: 100.2, high: 100.3, low: 100.1, close: 100.2 }];
    const r = reversalAt(bars, 25);
    expect(r).toMatchObject({ side: 'SHORT', kind: 'sweep', level: 101, extreme: 102 });
    expect(findReversals(bars).map((x) => x.time)).toEqual([25 * 60]);
    expect(latestReversal(bars, 100.3)?.side).toBe('SHORT');
    expect(latestReversal(bars, 102.5)).toBeNull(); // price already ran through the sweep
  });

  it('marks a swept low that closes back inside the range', () => {
    const bars = [...flat(25), { time: 25 * 60, open: 100.2, high: 100.9, low: 99, close: 100.8 }, { time: 26 * 60, open: 100.8, high: 100.9, low: 100.7, close: 100.8 }];
    expect(reversalAt(bars, 25)).toMatchObject({ side: 'LONG', kind: 'sweep' });
  });

  it('ignores a breakout that holds beyond the range and the forming bar', () => {
    const breakout = [...flat(25), { time: 25 * 60, open: 100.6, high: 102, low: 100.5, close: 101.9 }];
    expect(reversalAt(breakout, 25)).toBeNull();
    expect(findReversals([...flat(25), { time: 25 * 60, open: 100.8, high: 102, low: 100.1, close: 100.2 }])).toEqual([]);
  });

  it('marks RSI exhaustion broken by a close through the prior bar', () => {
    const up = Array.from({ length: 30 }, (_, i) => ({
      time: i * 60, open: 100 + i, high: 101.2 + i, low: 99.9 + i, close: 101 + i,
    }));
    const bar = { time: 30 * 60, open: 130, high: 130.1, low: 127.5, close: 128 }; // no new high: not a sweep
    const r = reversalAt([...up, bar], 30);
    expect(r).toMatchObject({ side: 'SHORT', kind: 'exhaustion' });
    expect(r.rsi).toBeGreaterThanOrEqual(70);
  });
});

describe('live higher timeframes', () => {
  it('asks the feed for a timeframe once and folds live prices into it', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.markAllTv(true);
    const s = engine.getState('XAU/USD');
    const asked = [];
    engine.historyAsked = new Map();
    engine.historyLoader = async (sym, tf) => { asked.push(`${sym}:${tf}`); };
    try {
      expect(engine.liveCandles('XAU/USD', '1H')).toBeNull(); // walk only — not usable yet
      engine.getCandles('XAU/USD', '1H');
      await Promise.resolve();
      expect(asked).toEqual(['XAU/USD:1H']); // throttled: one request, not one per call

      const hour = 3600;
      const t0 = Math.floor(Date.now() / 1000 / hour) * hour;
      engine.applyTvHistory('XAU/USD', '1H', [
        { time: t0 - hour, open: 4000, high: 4010, low: 3990, close: 4005 },
        { time: t0, open: 4005, high: 4008, low: 4001, close: 4006 },
      ]);
      expect(engine.liveCandles('XAU/USD', '1H')).toHaveLength(2);
      engine.applyTvHistory('XAU/USD', '1m', [{ time: t0 + 60, open: 4006, high: 4007, low: 4005, close: 4006 }]);
      engine.applyTvCandle('XAU/USD', '1m', { time: t0 + 120, open: 4006, high: 4020, low: 4004, close: 4018 });
      const bars = engine.getCandles('XAU/USD', '1H');
      expect(bars).toHaveLength(2);
      expect(bars[1]).toMatchObject({ high: 4020, close: 4018 });
      engine.applyTvCandle('XAU/USD', '1m', { time: t0 + hour, open: 4018, high: 4019, low: 4015, close: 4016 });
      expect(engine.getCandles('XAU/USD', '1H')).toHaveLength(3); // next hour opened
      expect(s.liveTfs.has('1H')).toBe(true);
    } finally {
      engine.historyLoader = null;
    }
  });
});

describe('armed reversal strategies', () => {
  it('trades a live reversal at the book\'s R:R and hold time, once per print', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.trades = [];
    engine.reversalSeen = new Map();
    engine.markAllTv(true);
    const s = engine.getState('XAU/USD');
    const p = s.mid;
    const step = 900;
    const now = Math.floor(Date.now() / 1000 / step) * step;
    const bars = [];
    for (let i = 0; i < 30; i++) bars.push({ time: now - (31 - i) * step, open: p * 0.9998, high: p * 1.001, low: p * 0.998, close: p * 1.0002 });
    bars.push({ time: now - step, open: p * 1.0008, high: p * 1.004, low: p * 0.9992, close: p * 0.9995 });
    bars.push({ time: now, open: p * 0.9995, high: p * 0.9998, low: p * 0.9993, close: p * 0.9996 });
    engine.applyTvHistory('XAU/USD', '15m', bars);
    const book = {
      id: 'st-rev', pair: 'XAU/USD', armed: true, directions: ['bull', 'bear'], timeframes: ['15m'],
      entryRules: ['Sell the liquidity sweep of buy-side highs'],
      riskRules: ['Stop beyond the sweep wick', 'TP at 1:4.5 risk to reward', 'Time-stop: exit after 6 hours'],
    };
    // Armed but never backtested: it must not trade.
    engine.syncStrategies([book]);
    engine.checkStrategies(s);
    expect(engine.getTrades().find((x) => x.strategyId === 'st-rev')).toBeUndefined();

    book.backtest = { version: 4, passed: true, avgR: 0.4 };
    engine.reversalSeen = new Map();
    engine.syncStrategies([book]);
    engine.checkStrategies(s);
    const t = engine.getTrades().find((x) => x.strategyId === 'st-rev');
    expect(t.context).toMatchObject({ setup: 'reversal', tf: '15m', rr: 4.5, backtestAvgR: 0.4 });
    expect(t).toBeTruthy();
    expect(t.side).toBe('SELL');
    expect(t.sl).toBeGreaterThan(p * 1.004); // beyond the swept high
    expect((t.entry - t.tp) / (t.sl - t.entry)).toBeCloseTo(4.5, 1);
    expect(t.maxHoldMs).toBe(6 * 3600e3);

    engine.closeTrade(t, t.entry, 'cleanup');
    engine.syncStrategies([book]);
    engine.checkStrategies(s);
    expect(engine.getTrades().filter((x) => x.strategyId === 'st-rev')).toHaveLength(1); // same print, no re-entry
    engine.syncStrategies([]);
    engine.trades = [];
  });
});

describe('momentum score', () => {
  it('does not count a stretched RSI as trend strength', () => {
    const s = engine.getState('XAU/USD');
    const saved = s.candlesByTf.get('1m');
    try {
      // Straight up, then flat for 11 bars: RSI 100 with no momentum left.
      const bars = Array.from({ length: 40 }, (_, i) => {
        const c = 4000 + Math.min(i, 28) * 2;
        return { time: i * 60, open: c - 1, high: c + 1, low: c - 2, close: c };
      });
      s.candlesByTf.set('1m', bars);
      engine.refreshIndicators(s);
      expect(s.rsi).toBeGreaterThanOrEqual(75);
      expect(s.score).toBe(0);
      expect(engine.getDetail({ ...s, detailTick: -1 }).reasons[0]).toContain('reversal risk');
    } finally {
      s.candlesByTf.set('1m', saved);
      engine.refreshIndicators(s);
    }
  });
});

describe('per-instrument pip value', () => {
  it('prices a pip from the contract and the quote currency', () => {
    expect(engine.pipValueUsd('EUR/USD')).toBeCloseTo(10, 9);   // 100,000 × 0.0001
    expect(engine.pipValueUsd('XAU/USD')).toBeCloseTo(10, 9);   // 100 oz × 0.1
    expect(engine.pipValueUsd('XAG/USD')).toBeCloseTo(50, 9);   // 5,000 oz × 0.01
    expect(engine.pipValueUsd('US100')).toBe(1);                // $1 per point per CFD lot
    expect(engine.pipValueUsd('BTC/USD')).toBe(1);              // 1 coin × $1
    expect(engine.pipValueUsd('AAPL')).toBeCloseTo(1, 9);       // 100 shares × $0.01
    const jpy = engine.pipValueUsd('USD/JPY');                  // 1,000 JPY → USD
    expect(jpy).toBeGreaterThan(5);
    expect(jpy).toBeLessThan(9);
    expect(engine.pipValueUsd('GER40')).toBeGreaterThan(1);     // 1 EUR per point
  });

  it('risks the same dollars on an index as on gold', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 126, riskPerTrade: 2 });
    engine.markAllTv(true);
    const risk = engine.accountEquity() * 0.02;
    for (const [symbol, slPips] of [['US100', 238], ['XAU/USD', 112]]) {
      const t = engine.openTrade({ symbol, side: 'BUY', slPips, tpPips: slPips * 4.5 });
      engine.closeTrade(t, t.sl, 'SL Hit');
      expect(-t.pnl).toBeLessThanOrEqual(risk + 0.01);
      expect(-t.pnl).toBeGreaterThan(risk * 0.95);
    }
  });

  it('caps a paper-thin stop by exposure, not by a lot count', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 1000, riskPerTrade: 2 });
    const s = engine.getState('XAU/USD');
    const lots = engine.riskLots(0.5, 'XAU/USD'); // a 0.5-pip stop would ask for 4 lots of gold
    const notional = lots * 100 * s.mid;
    expect(notional).toBeLessThanOrEqual(engine.accountEquity() * 30 + 1);
  });
});

describe('reversal backtest', () => {
  const range = (n, t0 = 0) => Array.from({ length: n }, (_, i) => ({
    time: t0 + i * 60, open: 100.4, high: 101, low: 100, close: 100.6,
  }));
  const sweepHigh = (t) => ({ time: t, open: 100.8, high: 102, low: 100.1, close: 100.2 });

  it('books a target hit at +rr and a stop at -1R, pessimistically', async () => {
    const { backtestReversals } = await import('../src/data/marketEngine.js');
    // Short after the sweep, then price falls far: target.
    const win = [...range(25), sweepHigh(25 * 60)];
    for (let k = 1; k <= 20; k++) win.push({ time: (25 + k) * 60, open: 100.2 - k * 0.3, high: 100.3 - k * 0.3, low: 99.9 - k * 0.3, close: 100 - k * 0.3 });
    const w = backtestReversals(win, { rr: 2, maxBars: 16 });
    expect(w.trades[0]).toMatchObject({ side: 'SHORT', outcome: 'tp', R: 2 });

    // Same sweep, then one bar spanning both levels: counted as the stop.
    const both = [...range(25), sweepHigh(25 * 60), { time: 26 * 60, open: 100.2, high: 110, low: 90, close: 100 }, ...range(20, 27 * 60)];
    expect(backtestReversals(both, { rr: 2 }).trades[0]).toMatchObject({ outcome: 'sl', R: -1 });
  });

  it('closes at market after the hold and leaves an unfinished window out', async () => {
    const { backtestReversals } = await import('../src/data/marketEngine.js');
    const flatAfter = [...range(25), sweepHigh(25 * 60), ...range(30, 26 * 60)];
    const t = backtestReversals(flatAfter, { rr: 4.5, maxBars: 5 }).trades[0];
    expect(t.outcome).toBe('time');
    expect(t.R).toBeGreaterThan(-1);
    expect(t.R).toBeLessThan(4.5);
    const short = [...range(25), sweepHigh(25 * 60), ...range(3, 26 * 60)];
    expect(backtestReversals(short, { maxBars: 16 }).count).toBe(0);
  });
});

describe('higher-timeframe backfill before any live price', () => {
  it('never exits or fills on the seeded catalog price', () => {
    seedStorage({ pairs: ['XAU/USD', 'US100'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.trades = [];
    const s = engine.getState('XAU/USD');
    const idx = engine.getState('US100');
    for (const st of [s, idx]) { st.tv = false; st.lastLiveMid = null; st.liveTfs = new Set(); }
    const seed = s.mid;
    // Restored from the archive: the real market is 50% above the seed.
    engine.loadTrades([{ id: 'T-R1', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.01, entry: seed * 1.5, sl: seed * 1.4, tp: seed * 1.6, openedAt: Date.now() }]);
    const step = 900;
    const t0 = Math.floor(Date.now() / 1000 / step) * step;
    const bar = { time: t0, open: seed * 1.5, high: seed * 1.51, low: seed * 1.49, close: seed * 1.5 };
    engine.applyTvHistory('XAU/USD', '15m', [bar]);
    engine.applyTvHistory('US100', '15m', [bar]);
    expect(s.tv).toBe(true);

    engine.tick();
    expect(engine.getTrades().find((t) => t.id === 'T-R1').status).toBe('open');
    expect(engine.openTrade({ symbol: 'US100', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull();
    // Feed dropped after a live price: the stale price is no fill either.
    idx.lastLiveMid = seed * 1.5;
    idx.tv = false;
    expect(engine.openTrade({ symbol: 'US100', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull();
    engine.trades = [];
  });
});

describe('exits: wicks, gaps and missing levels', () => {
  const setup = () => {
    seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.trades = [];
    const s = engine.getState('XAU/USD');
    s.tv = true;
    s.lastLiveMid = s.mid;
    return s;
  };
  const bar = (time, o, h, l, c) => ({ time, open: o, high: h, low: l, close: c, volume: 1 });

  it('hits a target on a 1m wick, but not on a wick from before the fill', () => {
    const s = setup();
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 50, tpPips: 20 });
    const opened = Math.floor(t.openedAt / 1000);
    // The bar the trade opened in: its earlier wick predates the fill.
    engine.checkTradeExits(s, t.entry, bar(opened - 30, t.entry, t.tp + s.pip, t.entry, t.entry));
    expect(t.status).toBe('open');
    engine.checkTradeExits(s, t.entry, bar(opened + 60, t.entry, t.tp + s.pip, t.entry, t.entry));
    expect(t).toMatchObject({ status: 'closed', exitReason: 'TP Hit', exit: t.tp });
  });

  it('fills a stop at the gapped price, not at the level', () => {
    const s = setup();
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 30 });
    engine.checkTradeExits(s, t.sl - 5 * s.pip);
    expect(t.exitReason).toBe('SL Hit');
    expect(t.pips).toBe(-15);
  });

  it('widens a stop inside the spread to twice the spread, keeping the R:R', () => {
    const s = setup();
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: s.spread / 2, tpPips: s.spread });
    expect((t.entry - t.sl) / s.pip).toBeCloseTo(2 * s.spread, 6);
    expect((t.tp - t.entry) / (t.entry - t.sl)).toBeCloseTo(2, 6);
    engine.checkTradeExits(s, s.mid); // the next tick at the same mid does not stop it out
    expect(t.status).toBe('open');
  });

  it('fills the stop at its level when the trade was not watched for a while (sleep, feed down)', () => {
    const s = setup();
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 30 });
    engine.checkTradeExits(s, t.entry); // watched now
    t.checkedAt = Date.now() - 8 * 3600_000; // then the laptop slept 8 hours
    engine.checkTradeExits(s, t.sl - 500 * s.pip);
    expect(t).toMatchObject({ status: 'closed', exitReason: 'SL Hit', exit: t.sl, pips: -10 });
  });

  it('never fires a missing (0) stop or target on a restored trade', () => {
    const s = setup();
    engine.loadTrades([{ id: 'T-NULL', symbol: 'XAU/USD', side: 'SELL', status: 'open', lots: 0.01, entry: s.mid, sl: null, tp: null, openedAt: Date.now() }]);
    engine.checkTradeExits(s, s.mid * 1.2);
    engine.checkTradeExits(s, s.mid * 0.8);
    expect(engine.getTrades().find((t) => t.id === 'T-NULL').status).toBe('open');
    engine.trades = [];
  });
});

describe('feed outage', () => {
  it('forgets loaded timeframes so they are refetched instead of keeping walk bars', () => {
    const s = engine.getState('XAU/USD');
    s.tv = true;
    s.liveTfs.add('15m');
    engine.historyAsked = new Map([['XAU/USD:15m', Date.now()]]);
    engine.markAllTv(false);
    expect(s.liveTfs.size).toBe(0);
    expect(engine.historyAsked.has('XAU/USD:15m')).toBe(false);
  });
});

describe('higher timeframes anchored off the epoch grid', () => {
  it("rolls 4H bars from the feed's own 22:00 UTC anchor", () => {
    const s = engine.getState('XAU/USD');
    s.tv = true;
    const h4 = 4 * 3600;
    // 22:00 UTC: not a multiple of 4h since the epoch (that grid is 20:00, 00:00…).
    const anchor = Math.floor(Date.now() / 1000 / 86400) * 86400 - 2 * 3600;
    engine.applyTvHistory('XAU/USD', '4H', [
      { time: anchor - h4, open: 4000, high: 4010, low: 3990, close: 4005 },
      { time: anchor, open: 4005, high: 4008, low: 4001, close: 4006 },
    ]);
    engine.foldLive(s, 4020, anchor + 3600, 4021, 4004);
    let bars = engine.getCandles('XAU/USD', '4H');
    expect(bars).toHaveLength(2);
    expect(bars[1]).toMatchObject({ time: anchor, high: 4021, close: 4020 });
    engine.foldLive(s, 4030, anchor + h4 + 60);
    bars = engine.getCandles('XAU/USD', '4H');
    expect(bars).toHaveLength(3);
    expect(bars[2].time).toBe(anchor + h4); // 02:00, not the epoch-grid 00:00
    s.liveTfs.delete('4H');
  });
});

describe('quote ticks carry their own time', () => {
  it('leaves a closed 1m bar alone when the tick belongs to the next minute', () => {
    const s = engine.getState('XAU/USD');
    const t0 = Math.floor(Date.now() / 1000 / 60) * 60;
    engine.applyTvHistory('XAU/USD', '1m', [{ time: t0 - 60, open: 4000, high: 4001, low: 3999, close: 4000 }]);
    engine.applyTvTick('XAU/USD', { price: 4050, time: t0 + 5 }); // past last.time + 60
    const m1 = engine.getCandles('XAU/USD', '1m');
    expect(m1[m1.length - 1]).toMatchObject({ time: t0 - 60, high: 4001, close: 4000 });
    expect(s.lastLiveMid).toBe(4050);
    engine.applyTvTick('XAU/USD', { price: 4002, time: t0 - 30 }); // inside the bar: folded in
    expect(m1[m1.length - 1]).toMatchObject({ high: 4002, close: 4002 });
    // a stamp far from the clock (ms-scaled) is not trusted; nor is a missing
    // one (the live feed sends none): the clock says this bar has closed
    engine.applyTvTick('XAU/USD', { price: 4003, time: Date.now() });
    engine.applyTvTick('XAU/USD', { price: 4004 });
    expect(m1[m1.length - 1].close).toBe(4002);
    expect(s.lastLiveMid).toBe(4004);
  });
});

describe('higher-timeframe bars built from live 1m candles', () => {
  it('match a direct aggregation: gapped opens and fractional volume included', () => {
    const s = engine.getState('US100');
    s.tv = true;
    s.liveTfs = new Set();
    s.candlesByTf = new Map();
    s.foldVol = null;
    const t0 = Math.floor(Date.now() / 1000 / 900) * 900 - 1800; // two 15m periods ago
    // Every 1m bar opens away from the previous close, as an index CFD does.
    const m1 = Array.from({ length: 30 }, (_, i) => {
      const o = 30000 + i * 3 + (i % 2 ? 1.5 : -1.5);
      return { time: t0 + i * 60, open: o, high: o + 4, low: o - 3, close: o + 1, volume: 0.25 + i / 8 };
    });
    engine.applyTvHistory('US100', '1m', [{ time: t0 - 60, open: 29990, high: 29995, low: 29985, close: 29992, volume: 1 }]);
    engine.applyTvHistory('US100', '15m', [{ time: t0 - 900, open: 29980, high: 29999, low: 29970, close: 29992, volume: 10 }]);
    for (const c of m1) {
      // The feed resends the forming minute with a running volume total.
      engine.applyTvCandle('US100', '1m', { ...c, close: c.open, high: c.open, low: c.open, volume: c.volume / 2 });
      engine.applyTvCandle('US100', '1m', c);
    }
    const built = engine.getCandles('US100', '15m').filter((b) => b.time >= t0);
    expect(built).toHaveLength(2);
    for (const [k, b] of built.entries()) {
      const part = m1.slice(k * 15, k * 15 + 15);
      expect(b).toEqual({
        time: t0 + k * 900,
        open: part[0].open, // not the previous bar's close
        high: Math.max(...part.map((c) => c.high)),
        low: Math.min(...part.map((c) => c.low)),
        close: part.at(-1).close,
        volume: +part.reduce((a, c) => a + c.volume, 0).toFixed(4),
      });
    }
    s.liveTfs.delete('15m');
  });
});

describe('armed trend strategies', () => {
  it('trade a closed-bar EMA cross on their own timeframe, once, with a 1.4×ATR stop', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.trades = [];
    engine.crossSeen = new Map();
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const p = s.mid;
    const step = 3600;
    const now = Math.floor(Date.now() / 1000 / step) * step;
    // A slow slide, then one strong closed bar that lifts EMA 9 over EMA 21,
    // then the bar now forming.
    const bars = [];
    for (let i = 0; i < 40; i++) {
      const c = p - i * p * 0.0004; // falling: EMA 9 sits under EMA 21
      bars.push({ time: now - (41 - i) * step, open: c + p * 0.0002, high: c + p * 0.0006, low: c - p * 0.0006, close: c });
    }
    bars.push({ time: now - step, open: p - p * 0.0004, high: p + p * 0.03, low: p - p * 0.0006, close: p + p * 0.028 });
    bars.push({ time: now, open: p + p * 0.028, high: p + p * 0.0285, low: p + p * 0.0275, close: p + p * 0.028 });
    engine.applyTvHistory('XAU/USD', '1H', bars);
    s.lastLiveMid = s.mid; // applyTvHistory(1H) leaves the 1m price alone
    const book = {
      id: 'st-trend', pair: 'XAU/USD', armed: true, directions: [], timeframes: ['1H'], setup: 'trend', rr: 2,
      entryRules: ['Trade the 9/21 EMA cross'], riskRules: [], backtest: { version: 4, passed: true, avgR: 0.2 },
    };
    engine.syncStrategies([book]);
    engine.checkStrategies(s);
    const t = engine.getTrades().find((x) => x.strategyId === 'st-trend');
    expect(t).toBeTruthy();
    expect(t.side).toBe('BUY');
    expect(t.context).toMatchObject({ setup: 'trend', tf: '1H', rr: 2 });
    expect((t.tp - t.entry) / (t.entry - t.sl)).toBeCloseTo(2, 6);
    // ATR(14) of the closed 1H bars, as the engine and the backtest read it
    const closed = bars.slice(0, -1);
    let tr = 0;
    for (let k = closed.length - 14; k < closed.length; k++) {
      const c = closed[k], prev = closed[k - 1];
      tr += Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    }
    expect(t.entry - t.sl).toBeCloseTo(1.4 * (tr / 14), 6);

    engine.closeTrade(t, t.entry, 'cleanup');
    engine.checkStrategies(s);
    expect(engine.getTrades().filter((x) => x.strategyId === 'st-trend')).toHaveLength(1); // same cross, no re-entry

    // A later cross after the first trade closed trades again, with no page
    // reload or Strategies-page save in between (no syncStrategies call).
    engine.crossSeen = new Map();
    engine.checkStrategies(s);
    const again = engine.getTrades().filter((x) => x.strategyId === 'st-trend');
    expect(again).toHaveLength(2);
    // ...and while that one is open, a further cross does not stack a third.
    engine.crossSeen = new Map();
    engine.checkStrategies(s);
    expect(engine.getTrades().filter((x) => x.strategyId === 'st-trend')).toHaveLength(2);
    engine.syncStrategies([]);
    engine.trades = [];
    s.liveTfs.delete('1H');
  });
});

describe('armed breakout strategies', () => {
  const setup = () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    engine.trades = [];
    engine.crossSeen = new Map();
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const p = s.mid;
    const step = 3600;
    const now = Math.floor(Date.now() / 1000 / step) * step;
    // A tight range, then one closed bar far above its 20-bar high, then the bar forming.
    const bars = [];
    for (let i = 0; i < 40; i++) {
      const c = p + (i % 2 ? 1 : -1) * p * 0.0003;
      bars.push({ time: now - (41 - i) * step, open: c, high: c + p * 0.0005, low: c - p * 0.0005, close: c });
    }
    bars.push({ time: now - step, open: p, high: p * 1.012, low: p * 0.9995, close: p * 1.01 });
    bars.push({ time: now, open: p * 1.01, high: p * 1.0105, low: p * 1.0095, close: p * 1.01 });
    engine.applyTvHistory('XAU/USD', '1H', bars);
    s.lastLiveMid = s.mid;
    return s;
  };
  const book = (over = {}) => ({
    id: 'st-bo', pair: 'XAU/USD', armed: true, directions: [], timeframes: ['1H'], setup: 'breakout', rr: 2,
    entryRules: ['Buy a close above the 20-bar Donchian high'], riskRules: [],
    backtest: { version: 4, passed: true, setup: 'breakout', avgR: 0.2 }, ...over,
  });
  const cleanup = (s) => { engine.syncStrategies([]); engine.trades = []; s.liveTfs.delete('1H'); };

  it('buy the first close beyond the prior 20-bar range with a 2×ATR stop', () => {
    const s = setup();
    engine.syncStrategies([book()]);
    engine.checkStrategies(s);
    const t = engine.getTrades().find((x) => x.strategyId === 'st-bo');
    expect(t?.side).toBe('BUY');
    expect(t.context).toMatchObject({ setup: 'breakout', adxFilter: false, tf: '1H' });
    expect((t.tp - t.entry) / (t.entry - t.sl)).toBeCloseTo(2, 6);
    cleanup(s);
  });

  it('do not trade on a pass recorded for a different rule', () => {
    const s = setup();
    engine.syncStrategies([book({ id: 'st-old', backtest: { version: 4, passed: true, setup: 'trend' } })]);
    engine.checkStrategies(s);
    engine.syncStrategies([book({ id: 'st-adx', adxFilter: true })]); // filter on, pass recorded without it
    engine.checkStrategies(s);
    expect(engine.getTrades().filter((x) => x.source === 'Strategy')).toHaveLength(0);
    cleanup(s);
  });

  it('skip the breakout when the ADX filter reads a ranging market', () => {
    const s = setup();
    engine.syncStrategies([book({ adxFilter: true, backtest: { version: 4, passed: true, setup: 'breakout', adxFilter: true } })]);
    engine.checkStrategies(s);
    expect(engine.getTrades().filter((x) => x.strategyId === 'st-bo')).toHaveLength(0);
    cleanup(s);
  });
});

describe('a setup with its own exit', () => {
  it('is due once a bar that closed after the entry closes above the bar before\'s high', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    const s = engine.getState('US100');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const p = s.mid;
    const step = 86400;
    const now = Math.floor(Date.now() / 1000 / step) * step;
    // 30 flat days; `lift` bars back from the forming one, a day closes above the day before's high.
    const days = (lift) => Array.from({ length: 31 }, (_, i) => {
      const c = i === 30 - lift ? p * 1.01 : p;
      return { time: now - (30 - i) * step, open: p, high: Math.max(p * 1.002, c), low: p * 0.998, close: c };
    });
    const trade = (openedBarsAgo) => ({
      id: 'T-DIP', symbol: 'US100', side: 'BUY', lots: 1, entry: p, sl: p * 0.9, tp: 0, status: 'open', source: 'Strategy',
      openedAt: (now - openedBarsAgo * step) * 1000, context: { setup: 'dip', tf: '1D' },
    });
    engine.applyTvHistory('US100', '1D', days(1));
    expect(engine.ruleExitDue(trade(3))).toBe(true); // the last closed day lifted, after the entry
    expect(engine.ruleExitDue(trade(0))).toBe(false); // opened at that day's close: it is the entry bar
    expect(engine.ruleExitDue({ ...trade(3), context: { setup: 'donchian55', tf: '1D' } })).toBe(false);
    // A lift two days back that the app was not running for still takes the trade out.
    engine.applyTvHistory('US100', '1D', days(2));
    expect(engine.ruleExitDue(trade(5))).toBe(true);
    s.liveTfs.delete('1D');
  });
});

describe('Chandelier trailing stop', () => {
  it('moves the stop up on each closed bar of the book timeframe, never back', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const p = s.mid;
    const step = 3600;
    const now = Math.floor(Date.now() / 1000 / step) * step;
    const climb = (k) => Array.from({ length: 40 }, (_, i) => {
      const c = p * (1 + (i - 40) * 0.001 * k);
      return { time: now - (40 - i) * step, open: c, high: c * 1.0005, low: c * 0.9995, close: c };
    }).concat([{ time: now, open: p, high: p, low: p, close: p }]);
    const t = {
      id: 'T-TRAIL', symbol: 'XAU/USD', side: 'BUY', lots: 1, entry: p * 0.9, sl: p * 0.8, tp: 0,
      openedAt: (now - 50 * step) * 1000, status: 'open', source: 'Strategy',
      context: { trail: 'chandelier', tf: '1H', initialSl: p * 0.8 },
    };
    engine.trades = [t];
    engine.applyTvHistory('XAU/USD', '1H', climb(1));
    engine.trailStops(s);
    const raised = t.sl;
    expect(raised).toBeGreaterThan(p * 0.8);
    expect(raised).toBeLessThan(p);
    // A later bar whose Chandelier level is lower leaves the stop where it was.
    t.trailedAt = null;
    engine.applyTvHistory('XAU/USD', '1H', climb(3));
    engine.trailStops(s);
    expect(t.sl).toBe(raised);
    engine.trades = [];
    s.liveTfs.delete('1H');
  });

  it('trails from the bar the trade opened in, as the backtest does', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const p = s.mid;
    const step = 3600;
    const now = Math.floor(Date.now() / 1000 / step) * step;
    const bars = Array.from({ length: 40 }, (_, i) => {
      const c = p * (1 + (i - 40) * 0.001);
      return { time: now - (40 - i) * step, open: c, high: c * 1.0005, low: c * 0.9995, close: c };
    }).concat([{ time: now, open: p, high: p, low: p, close: p }]);
    // Opened 5 s into the last closed bar: that bar's close trails it.
    const t = {
      id: 'T-TRAIL1', symbol: 'XAU/USD', side: 'BUY', lots: 1, entry: p * 0.9, sl: p * 0.8, tp: 0,
      openedAt: (now - step + 5) * 1000, status: 'open', source: 'Strategy',
      context: { trail: 'chandelier', tf: '1H', initialSl: p * 0.8 },
    };
    engine.trades = [t];
    engine.applyTvHistory('XAU/USD', '1H', bars);
    engine.trailStops(s);
    expect(t.sl).toBeGreaterThan(p * 0.8);
    engine.trades = [];
    s.liveTfs.delete('1H');
  });
});

describe('background tab', () => {
  it('runs strategy checks on the clock and on feed candles, not every 8th tick', () => {
    seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid, cadenceAt: 0 });
    const ran = [];
    const orig = engine.checkStrategies;
    engine.checkStrategies = (st) => { ran.push(st.symbol); };
    try {
      // A hidden tab: one timer a minute. Each of those ticks is due.
      for (let k = 0; k < 3; k++) {
        vi.setSystemTime(Date.now() + 60_000);
        engine.tick();
      }
      expect(ran.filter((x) => x === 'XAU/USD')).toHaveLength(3);
      // A feed candle a minute later runs it without any timer.
      vi.setSystemTime(Date.now() + 60_000);
      const t = Math.floor(Date.now() / 60000) * 60;
      engine.applyTvCandle('XAU/USD', '1m', { time: t, open: s.mid, high: s.mid, low: s.mid, close: s.mid });
      expect(ran.filter((x) => x === 'XAU/USD')).toHaveLength(4);
      // ...but not again within the cadence.
      engine.applyTvCandle('XAU/USD', '1m', { time: t, open: s.mid, high: s.mid, low: s.mid, close: s.mid });
      expect(ran.filter((x) => x === 'XAU/USD')).toHaveLength(4);
    } finally {
      engine.checkStrategies = orig;
    }
  });
});

describe('slippage on paper fills', () => {
  it('slips the entry and a stop by the configured share of the spread, never a target', () => {
    seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000, slippageSpreads: 0.5 });
    engine.trades = [];
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const slip = 0.5 * s.spread * s.pip;
    expect(engine.slippagePrice('XAU/USD')).toBeCloseTo(slip, 9);
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 50, tpPips: 100 });
    expect(t.entry).toBeCloseTo(s.mid + s.spread * s.pip + slip, 6);
    engine.checkTradeExits(s, t.sl);
    expect(t.exit).toBeCloseTo(t.sl - slip, 6);
    const u = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 50, tpPips: 100 });
    engine.checkTradeExits(s, u.tp);
    expect(u.exit).toBe(u.tp);
    engine.trades = [];
  });
});

describe('swap in a trade\'s R', () => {
  it('counts the overnight swap in R, as the backtest does', async () => {
    const { tradeR } = await import('../src/utils/tradeStats.js');
    const t = { side: 'BUY', entry: 100, sl: 99, exit: 101, context: { initialSl: 99, swapR: -0.08 } };
    expect(tradeR(t)).toBeCloseTo(0.92, 9);
    expect(tradeR({ ...t, context: { initialSl: 99 } })).toBeCloseTo(1, 9);
  });
});

describe('forward test', () => {
  it('disarms an armed book whose live trades fall far short of its backtest', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    const book = { id: 'st-fwd', pair: 'XAU/USD', armed: true, setup: 'trend', entryRules: [], riskRules: [],
      backtest: { version: 4, passed: true, setup: 'trend', avgR: 0.4, sdR: 1, at: 1 } };
    localStorage.setItem('fxorbit-strategies', JSON.stringify([book]));
    engine.syncStrategies([book]);
    engine.trades = Array.from({ length: 20 }, (_, k) => ({
      id: `T-F${k}`, symbol: 'XAU/USD', side: 'BUY', entry: 100, sl: 99, exit: 99, status: 'closed',
      source: 'Strategy', strategyId: 'st-fwd', openedAt: 1000 + k, pnl: -1,
    }));
    engine.forwardCheck('st-fwd');
    const saved = JSON.parse(localStorage.getItem('fxorbit-strategies'))[0];
    expect(saved.armed).toBe(false);
    expect(saved.forward).toMatchObject({ status: 'below', n: 20, avgR: -1 });
    expect(engine.strategies[0].armed).toBe(false);
    engine.trades = [];
    engine.syncStrategies([]);
  });

  it('ignores Signals-page outcomes that carry the same strategy id', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000 });
    const book = { id: 'st-sig', pair: 'XAU/USD', armed: true, setup: 'trend', entryRules: [], riskRules: [],
      backtest: { version: 4, passed: true, setup: 'trend', avgR: 0.4, sdR: 1, count: 40, at: 1 } };
    localStorage.setItem('fxorbit-strategies', JSON.stringify([book]));
    engine.syncStrategies([book]);
    engine.trades = Array.from({ length: 25 }, (_, k) => ({
      id: `T-S${k}`, symbol: 'XAU/USD', side: 'BUY', entry: 100, sl: 99, exit: 99, status: 'closed',
      source: 'Trade Signal', strategyId: 'st-sig', openedAt: 1000 + k, pnl: -1,
    }));
    engine.forwardCheck('st-sig');
    const saved = JSON.parse(localStorage.getItem('fxorbit-strategies'))[0];
    expect(saved.armed).toBe(true);
    expect(saved.forward).toMatchObject({ status: 'collecting', n: 0 });
    engine.trades = [];
    engine.syncStrategies([]);
  });
});

describe('higher-timeframe bars across a market closure', () => {
  it('restart at the session open and refetch the feed\'s own closed bar', async () => {
    const s = engine.getState('US100');
    s.tv = true;
    s.liveTfs = new Set();
    s.candlesByTf = new Map();
    const fri = Date.parse('2026-10-09T16:00:00Z') / 1000; // Friday's last 4H bar (grid 16:00)
    const sun = Date.parse('2026-10-11T23:00:00Z') / 1000; // Sunday-night reopen
    engine.applyTvHistory('US100', '4H', [{ time: fri, open: 1, high: 2, low: 0.5, close: 1.5 }]);
    const asked = [];
    engine.historyLoader = async (sym, tf) => { asked.push(`${sym}:${tf}`); };
    try {
      engine.foldLive(s, 1.6, sun, 1.7, 1.55, 1.6);
      engine.foldLive(s, 1.8, sun + 4 * 3600, 1.8, 1.8, 1.8);
      const bars = engine.getCandles('US100', '4H');
      expect(bars.map((b) => new Date(b.time * 1000).toISOString().slice(11, 16))).toEqual(['16:00', '23:00', '03:00']);
      await Promise.resolve();
      await Promise.resolve();
      expect(asked).toEqual(['US100:4H']); // the second close came while the first refetch was in flight
    } finally {
      engine.historyLoader = null;
      s.liveTfs.delete('4H');
    }
  });
});

describe('ticks never roll a higher-timeframe bar', () => {
  it('leave the next 15m bar to the feed\'s 1m candle and its open', () => {
    const s = engine.getState('XAU/USD');
    s.tv = true;
    s.liveTfs = new Set();
    s.candlesByTf = new Map();
    const p15 = Math.floor(Date.now() / 1000 / 900) * 900; // the 15m period now running
    engine.applyTvHistory('XAU/USD', '1m', [{ time: p15 - 60, open: 4000, high: 4001, low: 3999, close: 4000 }]);
    engine.applyTvHistory('XAU/USD', '15m', [{ time: p15 - 900, open: 3990, high: 4001, low: 3985, close: 4000 }]);
    engine.applyTvTick('XAU/USD', { price: 4010 }); // the clock is already in the new period
    expect(engine.getCandles('XAU/USD', '15m')).toHaveLength(1);
    engine.applyTvCandle('XAU/USD', '1m', { time: p15, open: 4004, high: 4011, low: 4003, close: 4010, volume: 2 });
    const bars = engine.getCandles('XAU/USD', '15m');
    expect(bars).toHaveLength(2);
    expect(bars[1]).toMatchObject({ time: p15, open: 4004, high: 4011, low: 4003, close: 4010 });
    s.liveTfs.delete('15m');
  });
});

describe('account risk limits', () => {
  const live = (sym) => { const s = engine.getState(sym); Object.assign(s, { tv: true, lastLiveMid: s.mid }); return s; };

  it('stops new entries for the day once today\'s loss reaches the limit', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 1000, dailyLossLimitPct: 3 });
    engine.trades = [];
    live('XAU/USD');
    engine.trades.push({ id: 'T-LOSS', symbol: 'XAU/USD', side: 'BUY', status: 'closed', entry: 1, sl: 0.9, tp: 1.2, exit: 0.9, pnl: -35, pips: -1, openedAt: Date.now() - 1000, closedAt: Date.now() });
    expect(engine.dailyResult().pct).toBeCloseTo(-3.5, 6); // -35 on a day that started at 1000
    expect(engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull();
    expect(engine.entryRefusal('XAU/USD', 'BUY')).toMatch(/daily loss limit \(3%\)|paused/);
    resumeTrading();
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 1000, dailyLossLimitPct: 0 });
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(t).not.toBeNull(); // 0 turns the limit off
    engine.trades = [];
  });

  it('caps positions leaning the same way on one currency', () => {
    seedStorage({ pairs: ['EUR/USD', 'GBP/USD', 'AUD/USD', 'USD/JPY', 'XAU/USD'], defaultPair: 'EUR/USD', initialBalance: 100000, maxSameCurrency: 2, dailyLossLimitPct: 0 });
    engine.applyUniverse(['EUR/USD', 'GBP/USD', 'AUD/USD', 'USD/JPY', 'XAU/USD']);
    engine.trades = [];
    for (const sym of ['EUR/USD', 'GBP/USD', 'AUD/USD', 'USD/JPY']) live(sym);
    expect(engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20 })).not.toBeNull(); // short USD #1
    expect(engine.openTrade({ symbol: 'GBP/USD', side: 'BUY', slPips: 10, tpPips: 20 })).not.toBeNull(); // short USD #2
    expect(engine.openTrade({ symbol: 'AUD/USD', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull(); // a third is refused
    expect(engine.entryRefusal('AUD/USD', 'BUY')).toMatch(/lean short USD \(limit 2\)/);
    expect(engine.openTrade({ symbol: 'USD/JPY', side: 'BUY', slPips: 10, tpPips: 20 })).not.toBeNull(); // long USD is the other way
    engine.trades = [];
  });
});

describe('trade excursions', () => {
  it('track MAE/MFE while open and store them at close only', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000, dailyLossLimitPct: 0 });
    engine.trades = [];
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const t = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 10, tpPips: 30 });
    const r = 10 * s.pip;
    engine.checkTradeExits(s, t.entry + 2 * r); // +2R
    engine.checkTradeExits(s, t.entry - 0.5 * r); // -0.5R
    expect(t.context.mfeR).toBeUndefined(); // the archived row does not change while open
    engine.closeTrade(t, t.entry, 'cleanup');
    expect(t.context).toMatchObject({ mfeR: 2, maeR: -0.5 });
    engine.trades = [];
  });
});

describe('history replies that lag the feed', () => {
  it('keep the bar already forming instead of dropping it', () => {
    const s = engine.getState('XAU/USD');
    s.tv = true;
    s.liveTfs = new Set();
    s.candlesByTf = new Map();
    const h = 3600;
    const t0 = Math.floor(Date.now() / 1000 / h) * h;
    engine.applyTvHistory('XAU/USD', '1H', [{ time: t0 - h, open: 1, high: 2, low: 1, close: 2 }, { time: t0, open: 2, high: 3, low: 2, close: 3 }]);
    engine.applyTvHistory('XAU/USD', '1H', [{ time: t0 - 2 * h, open: 1, high: 1, low: 1, close: 1 }, { time: t0 - h, open: 1, high: 2.5, low: 1, close: 2.2 }]);
    const bars = engine.getCandles('XAU/USD', '1H');
    expect(bars.map((b) => b.time)).toEqual([t0 - 2 * h, t0 - h, t0]);
    expect(bars[1].close).toBe(2.2); // the feed's own closed bar wins
    s.liveTfs.delete('1H');
  });
});

describe('strategy entries only at a fresh close', () => {
  it('skip a cross whose bar closed long ago (armed late, or after a reload)', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000, dailyLossLimitPct: 0 });
    engine.trades = [];
    engine.crossSeen = new Map();
    const s = engine.getState('XAU/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const p = s.mid;
    const step = 3600;
    const now = Math.floor(Date.now() / 1000 / step) * step - 600; // forming bar opened 10 min ago
    const bars = [];
    for (let i = 0; i < 40; i++) { const c = p - i * p * 0.0004; bars.push({ time: now - (41 - i) * step, open: c, high: c + 1, low: c - 1, close: c }); }
    bars.push({ time: now - step, open: p * 0.984, high: p * 1.03, low: p * 0.983, close: p * 1.028 });
    bars.push({ time: now, open: p * 1.028, high: p * 1.029, low: p * 1.027, close: p * 1.028 });
    engine.applyTvHistory('XAU/USD', '1H', bars);
    s.lastLiveMid = s.mid;
    engine.syncStrategies([{ id: 'st-late', pair: 'XAU/USD', armed: true, directions: [], timeframes: ['1H'], setup: 'trend', rr: 2, entryRules: ['EMA cross'], riskRules: [], backtest: { version: 4, passed: true } }]);
    engine.checkStrategies(s);
    expect(engine.getTrades().find((x) => x.strategyId === 'st-late')).toBeUndefined();
    engine.syncStrategies([]);
    s.liveTfs.delete('1H');
  });
});

describe('limits and restored trades, edge cases', () => {
  it('does not count indices or crypto as dollar bets', () => {
    seedStorage({ pairs: ['US100', 'US500', 'BTC/USD', 'EUR/USD'], defaultPair: 'US100', initialBalance: 100000, maxSameCurrency: 2, dailyLossLimitPct: 0 });
    engine.applyUniverse(['US100', 'US500', 'BTC/USD', 'EUR/USD']);
    engine.trades = [];
    for (const sym of ['US100', 'US500', 'BTC/USD', 'EUR/USD']) { const s = engine.getState(sym); Object.assign(s, { tv: true, lastLiveMid: s.mid }); }
    expect(engine.openTrade({ symbol: 'US100', side: 'BUY', slPips: 50, tpPips: 100 })).not.toBeNull();
    expect(engine.openTrade({ symbol: 'US500', side: 'BUY', slPips: 50, tpPips: 100 })).not.toBeNull();
    expect(engine.openTrade({ symbol: 'BTC/USD', side: 'BUY', slPips: 500, tpPips: 1000 })).not.toBeNull();
    expect(engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20 })).not.toBeNull();
    engine.trades = [];
  });

  it('records why the engine paused trading', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 1000, dailyLossLimitPct: 3 });
    engine.trades = [{ id: 'T-L', symbol: 'XAU/USD', side: 'BUY', status: 'closed', entry: 1, sl: 0.9, tp: 1.2, exit: 0.9, pnl: -50, closedAt: Date.now() }];
    expect(engine.checkDailyLoss()).toBe(true);
    expect(JSON.parse(localStorage.getItem('fxorbit-settings')).tradingPausedReason).toMatch(/Daily loss limit: today is at -5.0% \(limit 3%\)/);
    resumeTrading();
    expect(JSON.parse(localStorage.getItem('fxorbit-settings')).tradingPausedReason).toBe('');
    engine.trades = [];
  });

  it('fills a restored trade whose stop passed while the app was closed at the stop', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 100000, dailyLossLimitPct: 0 });
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.trades = [];
    const s = engine.getState('XAU/USD');
    engine.loadTrades([{ id: 'T-AWAY', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.01, entry: 4000, sl: 3990, tp: 4030, openedAt: Date.now() - 86400e3 }]);
    engine.checkTradeExits(s, 3950); // first live price, far past the stop
    const t = engine.getTrades().find((x) => x.id === 'T-AWAY');
    expect(t).toMatchObject({ status: 'closed', exitReason: 'SL Hit', exit: 3990 });
    engine.trades = [];
  });
});

describe('suspect exits', () => {
  it('books a close far from the feed price but keeps it out of the account and the statistics', () => {
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.setTvLive('XAU/USD', true);
    const s = engine.getState('XAU/USD');
    s.lastLiveMid = s.mid;
    const far = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 40 });
    engine.closeTrade(far, s.mid * 1.2, 'TP Hit');
    expect(far.status).toBe('closed');
    expect(far.context.suspect).toMatch(/from the market/);
    expect(inAccount(far, {})).toBe(false);
    expect(statR(far)).toBeNull();
    const near = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 40 });
    engine.closeTrade(near, near.tp, 'TP Hit');
    expect(near.context?.suspect).toBeUndefined();
    expect(inAccount(near, {})).toBe(true);
    engine.trades = engine.trades.filter((t) => t !== far && t !== near);
    s.lastLiveMid = null;
    engine.markAllTv(true);
  });
});

describe('feed status', () => {
  it('says whether a symbol has a real, fresh price', () => {
    const s = engine.getState('XAU/USD');
    const saved = { mid: s.lastLiveMid, at: s.lastLiveAt };
    s.lastLiveMid = null;
    expect(engine.feedStatus(s)).toBe('waiting');
    const mid = s.mid;
    engine.applyTvTick('XAU/USD', { price: 3600 });
    s.mid = mid;
    expect(engine.feedStatus(s)).toBe('live');
    s.lastLiveAt = Date.now() - 5 * 60e3;
    expect(engine.feedStatus(s)).toBe('stale');
    s.lastLiveMid = saved.mid;
    s.lastLiveAt = saved.at;
  });
});

describe('one owning machine per trade', () => {
  it('stamps the trades it opens and never closes the other machine\'s', () => {
    engine.applyUniverse(['US100', 'XAU/USD']);
    engine.setTvLive('XAU/USD', true);
    const s = engine.getState('XAU/USD');
    s.lastLiveMid = s.mid;
    const was = engine.machine;
    engine.machine = 'M-HERE';
    try {
      const mine = engine.openTrade({ symbol: 'XAU/USD', side: 'BUY', slPips: 20, tpPips: 40 });
      expect(mine.context.machine).toBe('M-HERE');
      engine.closeTrade(mine, mine.entry, 'cleanup');
      // An open trade the other machine opened, synced into this book.
      engine.loadTrades([{ id: 'T-THERE', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.1, entry: s.mid, sl: s.mid - 1, tp: s.mid + 1, openedAt: 1, context: { machine: 'M-THERE' } }]);
      const theirs = engine.getTrades().find((t) => t.id === 'T-THERE');
      engine.checkTradeExits(s, s.mid + 5); // through its target
      engine.closeWeekendPositions(s);
      expect(theirs.status).toBe('open');
      expect(engine.closeTradeManually(theirs)).toBeNull();
      expect(engine.manages(theirs)).toBe(false);
      engine.machine = null; // id not known yet: managed here, as before
      expect(engine.manages(theirs)).toBe(true);
    } finally {
      engine.machine = was;
      engine.trades = engine.trades.filter((t) => t.id !== 'T-THERE');
      s.lastLiveMid = null;
      engine.markAllTv(true);
    }
  });
});
