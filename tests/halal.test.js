import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/data/halal.js', () => ({ HALAL: true }));

localStorage.clear();
localStorage.setItem('fxorbit-halal-settings', JSON.stringify({ slippageSpreads: 0, initialBalance: 100, riskPerTrade: 2 }));
const { engine } = await import('../src/data/marketEngine.js');
const { UNIVERSE, GROUPS, HALAL_STOCKS } = await import('../src/data/settings.js');
const { toTvSymbol } = await import('../server/feed.js');

engine.start();
clearInterval(engine.timer);
engine.timer = null;
engine.markAllTv(true);

const notional = (t) => t.lots * 100 * t.entry; // a stock lot is 100 shares, quoted in USD

describe('halal build', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T16:00:00Z')); // Monday, market open

  it('lists only the screened companies, in their own settings', () => {
    expect(UNIVERSE.map((d) => d.symbol).sort()).toEqual([...HALAL_STOCKS].sort());
    expect(GROUPS).toEqual(['Stock']);
    expect(engine.getSnapshot().map((s) => s.symbol).sort()).toEqual([...HALAL_STOCKS].sort());
  });

  it('refuses every way to sell short', () => {
    expect(engine.openTrade({ symbol: 'AAPL', side: 'SELL', slPips: 200, tpPips: 400, source: 'Test' })).toBeNull();
    expect(engine.entryRefusal('AAPL', 'SELL', 'Manual')).toMatch(/short selling/);
    expect(engine.orderRefusal('AAPL', 'SELL', engine.getState('AAPL').mid * 1.05)).toMatch(/short selling/);
    expect(engine.openSignalTrade({ id: 'SIG-short', symbol: 'AAPL', side: 'SHORT', entry: 1, sl: 2, tp: 0.5, lots: 0.01 })).toBeNull();
    expect(engine.trades.filter((t) => t.status === 'open')).toHaveLength(0);
  });

  it('pays for a position with the balance, never more, and only once', () => {
    // A 1-cent stop asks for far more shares than $100 buys: the size stops at the balance.
    const first = engine.openTrade({ symbol: 'AAPL', side: 'BUY', slPips: 1, tpPips: 2, source: 'Test' });
    expect(first).not.toBeNull();
    expect(notional(first)).toBeLessThanOrEqual(engine.accountEquity() + 1e-6);
    expect(notional(first)).toBeGreaterThan(engine.accountEquity() * 0.99);
    // Nothing left to buy with.
    expect(engine.entryRefusal('NVDA', 'BUY', 'Manual')).toMatch(/whole balance/);
    expect(engine.openTrade({ symbol: 'NVDA', side: 'BUY', slPips: 1, tpPips: 2, source: 'Test' })).toBeNull();
    engine.closeTrade(first, first.entry, 'Manual');
  });

  it('sizes a second position from the cash the first left', () => {
    const wide = engine.openTrade({ symbol: 'XOM', side: 'BUY', slPips: 500, tpPips: 1000, source: 'Test' });
    const used = notional(wide);
    const next = engine.openTrade({ symbol: 'CSCO', side: 'BUY', slPips: 1, tpPips: 2, source: 'Test' });
    expect(used + notional(next)).toBeLessThanOrEqual(engine.accountEquity() + 1e-6);
  });

  it('reads NYSE companies from their own exchange', () => {
    expect(toTvSymbol('LLY')).toBe('NYSE:LLY');
    expect(toTvSymbol('XOM')).toBe('NYSE:XOM');
    expect(toTvSymbol('AAPL')).toBe('NASDAQ:AAPL');
  });
});
