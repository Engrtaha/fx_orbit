import { describe, expect, it } from 'vitest';
import { breakdown, tradeR, GROUPINGS } from '../src/utils/tradeStats.js';

const closed = (over) => ({ status: 'closed', symbol: 'XAU/USD', side: 'BUY', entry: 100, sl: 99, exit: 102, pnl: 20, source: 'Strategy', ...over });

describe('what works breakdown', () => {
  it('measures each trade in R of its own stop', () => {
    expect(tradeR(closed({}))).toBe(2);
    expect(tradeR(closed({ side: 'SELL', sl: 101, exit: 101.5 }))).toBe(-1.5);
    expect(tradeR(closed({ sl: 0, entry: 0 }))).toBeNull();
  });

  it('groups by social alignment apart from the news', () => {
    const trades = [
      closed({ context: { newsBias: -0.6, socialBias: 0.6 } }),
      closed({ side: 'SELL', sl: 101, exit: 101, pnl: -10, context: { socialBias: 0.6 } }),
      closed({ context: { socialBias: 0 } }),
      closed({ context: { newsBias: 0.6 } }), // taken before posts were collected
    ];
    const rows = Object.fromEntries(breakdown(trades, 'social').map((r) => [r.key, r.count]));
    expect(rows).toMatchObject({ 'With the chatter': 1, 'Against the chatter': 1, 'No clear chatter': 1 });
    expect(Object.keys(rows)).toHaveLength(4); // the last is the not-recorded group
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

describe('journal numbers', () => {
  it('reports expectancy, breakeven win rate and the longest losing streak', async () => {
    const { journalStats } = await import('../src/utils/tradeStats.js');
    const t = (exit, pnl, i) => ({ status: 'closed', side: 'BUY', entry: 100, sl: 99, exit, pnl, closedAt: i });
    const j = journalStats([t(102.5, 25, 1), t(99, -10, 2), t(99, -10, 3), t(99, -10, 4), t(102.5, 25, 5)]);
    expect(j.expectancyR).toBeCloseTo((2.5 * 2 - 3) / 5, 2);
    expect(j.breakevenWinRate).toBeCloseTo(1 / 3.5, 3);
    expect(j.longestLosing).toBe(3);
    expect(j.avgMfeR).toBeNull(); // no excursions recorded
  });
});

describe('R after a trailing stop', () => {
  it('measures against the first stop, not the trailed one', () => {
    expect(tradeR(closed({ sl: 101.5, context: { initialSl: 99 } }))).toBe(2);
  });
});

describe('journal groupings', () => {
  it('reports P&L by tag (a trade in each of its tags), mistake and rule-following', async () => {
    const { breakdown } = await import('../src/utils/tradeStats.js');
    const t = (pnl, journal) => ({ status: 'closed', pnl, side: 'BUY', entry: 1, sl: 0.9, exit: 1 + pnl / 100, journal });
    const trades = [
      t(10, { tags: ['A+', 'London'], mistakes: [], rulesFollowed: true }),
      t(-10, { tags: ['London'], mistakes: ['Moved stop'], rulesFollowed: false }),
      t(5, null),
    ];
    const byTag = Object.fromEntries(breakdown(trades, 'tag').map((g) => [g.key, g]));
    expect(byTag.London.count).toBe(2);
    expect(byTag['A+'].pnl).toBe(10);
    expect(byTag['Not journaled'].count).toBe(1);
    const byRule = Object.fromEntries(breakdown(trades, 'rules').map((g) => [g.key, g.pnl]));
    expect(byRule).toEqual({ 'Followed the plan': 10, 'Broke a rule': -10, 'Not journaled': 5 });
    const byMistake = Object.fromEntries(breakdown(trades, 'mistake').map((g) => [g.key, g.count]));
    expect(byMistake).toEqual({ 'No mistake': 1, 'Moved stop': 1, 'Not journaled': 1 });
  });
});
