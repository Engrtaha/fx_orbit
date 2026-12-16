import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';
import { needsReview, verdictOf } from '../src/utils/tradeStats.js';

const { engine } = await import('../src/data/marketEngine.js');
const { loadSettings, startNewAccount } = await import('../src/data/settings.js');

const rep = (n, list) => Array.from({ length: n }, (_, i) => list[i % list.length]);

describe('verdict on results in R', () => {
  it('says nothing before 30 trades, and nothing about a coin toss', () => {
    expect(verdictOf(rep(29, [-1])).verdict).toBe('few');
    expect(verdictOf([]).verdict).toBe('few');
    expect(verdictOf(rep(60, [1, -1])).verdict).toBe('unclear');
    expect(verdictOf(rep(60, [1, -1, -1, -1])).verdict).toBe('losing');
    expect(verdictOf(rep(60, [2, -1])).verdict).toBe('winning');
  });

  it('asks for a review only of trades placed by hand', () => {
    const t = (source, extra) => ({ status: 'closed', source, ...extra });
    expect(needsReview(t('Manual'))).toBe(true);
    expect(needsReview(t('Manual', { journal: { tags: [] } }))).toBe(false);
    expect(needsReview(t('AI Signal'))).toBe(false);
    expect(needsReview({ status: 'open', source: 'Manual' })).toBe(false);
  });
});

describe('a new browser starts its own account', () => {
  it('only when nothing was saved before', () => {
    localStorage.clear();
    startNewAccount();
    expect(Date.now() - loadSettings().accountSince).toBeLessThan(5000);
    localStorage.setItem('fxorbit-settings', JSON.stringify({ initialBalance: 500 }));
    startNewAccount();
    expect(loadSettings()).toMatchObject({ accountSince: 0, initialBalance: 500 }); // an existing user keeps counting
  });
});

describe('auto-trade judges itself', () => {
  const events = [];
  const loss = (k, over = {}) => ({
    id: `T-${k}`, symbol: 'US100', side: 'BUY', source: 'AI Signal', status: 'closed', entry: 100, sl: 90, tp: 120, exit: 90, pnl: -1,
    openedAt: 1000 + k, closedAt: 2000 + k, context: {}, ...over,
  });
  beforeEach(() => {
    seedStorage({ pairs: ['US100'], autoTrade: ['US100'] });
    events.length = 0;
    engine.onOrderEvent = (t) => events.push(t);
  });
  afterEach(() => { engine.onOrderEvent = null; engine.trades = []; vi.useRealTimers(); });

  it('switches off where it clearly loses, and says so', () => {
    engine.trades = Array.from({ length: 40 }, (_, k) => loss(k));
    engine.autoTradeCheck('US100');
    expect(loadSettings().autoTrade).toEqual([]);
    expect(events[0]).toContain('switched off on US100');
  });

  it('ignores trades from the old sizing, another account, and before it was switched on again', () => {
    engine.trades = Array.from({ length: 40 }, (_, k) => loss(k, { context: null }));
    engine.autoTradeCheck('US100');
    expect(loadSettings().autoTrade).toEqual(['US100']);
    engine.trades = Array.from({ length: 40 }, (_, k) => loss(k));
    engine.setAutoTrade('US100', true); // a new record starts now
    engine.autoTradeCheck('US100');
    expect(loadSettings().autoTrade).toEqual(['US100']);
  });
});
