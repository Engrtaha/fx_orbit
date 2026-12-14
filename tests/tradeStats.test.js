import { describe, expect, it } from 'vitest';
import { breakdown, tradeR, GROUPINGS } from '../src/utils/tradeStats.js';

const closed = (over) => ({ status: 'closed', symbol: 'XAU/USD', side: 'BUY', entry: 100, sl: 99, exit: 102, pnl: 20, source: 'Strategy', ...over });

describe('what works breakdown', () => {
  it('measures each trade in R of its own stop', () => {
    expect(tradeR(closed({}))).toBe(2);
    expect(tradeR(closed({ side: 'SELL', sl: 101, exit: 101.5 }))).toBe(-1.5);
    expect(tradeR(closed({ sl: 0, entry: 0 }))).toBeNull();
  });

  it('groups by news alignment against the trade side', () => {
    const trades = [
      closed({ context: { newsBias: 0.6 } }), // BUY with bullish news
      closed({ side: 'SELL', sl: 101, exit: 101, pnl: -10, context: { newsBias: 0.6 } }), // SELL into bullish news
      closed({ context: { newsBias: 0.05 } }),
      closed({}),
      { status: 'open', side: 'BUY', context: { newsBias: 0.9 } }, // open trades are left out
    ];
    const rows = Object.fromEntries(breakdown(trades, 'news').map((r) => [r.key, r]));
    expect(rows['With the news']).toMatchObject({ count: 1, winRate: 1, avgR: 2 });
    expect(rows['Against the news']).toMatchObject({ count: 1, winRate: 0, avgR: -1 });
    expect(rows['No clear news'].count).toBe(1);
    expect(rows['Not recorded'].count).toBe(1);
  });

  it('separates AI and engine signals and sessions', () => {
    const trades = [
      closed({ context: { origin: 'ai', sessions: ['London', 'New York'] } }),
      closed({ context: { origin: 'engine', sessions: [] }, pnl: -5, exit: 99 }),
      closed({ context: { setup: 'news' } }),
    ];
    expect(breakdown(trades, 'origin').map((r) => r.key).sort()).toEqual(['AI model', 'Built-in engine', 'Not a signal']);
    expect(breakdown(trades, 'session').map((r) => r.key)).toContain('London + New York');
    expect(breakdown(trades, 'session').map((r) => r.key)).toContain('Off-session');
    expect(Object.keys(GROUPINGS)).toContain('setup');
  });
});
