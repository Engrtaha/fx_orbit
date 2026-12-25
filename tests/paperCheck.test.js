import { describe, expect, it } from 'vitest';
import { paperCheck } from '../server/paperCheck.js';
import { armedReport } from '../src/data/team.js';

const H = 3600;
const T0 = 1_800_000_000; // unix seconds
const book = (over = {}) => ({ id: 'b1', title: 'Gold pullback', pair: 'XAU/USD', timeframes: ['1H'], covered: true, backtestAt: T0 * 1000, ...over });
const defs = [{ symbol: 'XAU/USD', spread: 2.4, pip: 0.1 }];
// The replay: three trades, entered at the close of their signal bars (time + 1 h).
const replayed = [{ time: T0 - 5 * H, side: 'BUY', R: 1 }, { time: T0 + 2 * H, side: 'BUY', R: 2.5 }, { time: T0 + 9 * H, side: 'SELL', R: -1 }];
const fns = { swapCost: () => 0, backtestStrategy: () => ({ trades: replayed }) };
const barsOf = () => [{ time: T0 + 30 * H }];
const trade = (id, at, side, r, over = {}) => ({ id, source: 'Strategy', strategyId: 'b1', side, status: 'closed', openedAt: at * 1000, closedAt: (at + H) * 1000, r, ...over });
const check = (trades, books = [book()]) => paperCheck({ books, trades, defs, fns, barsOf, r: (t) => t.r });

describe('paper fills against the replay', () => {
  it('matches journal trades to replayed ones since the book was armed', () => {
    const out = check([trade('T1', T0 + 3 * H + 20, 'BUY', 2.3), trade('T2', T0 + 10 * H + 5, 'SELL', -1.1)]);
    expect(out.ok).toBe(true);
    // The trade before the book was armed is not expected of the journal.
    expect(out.books[0]).toMatchObject({ replay: 2, journal: 2, matched: 2, missing: [], extra: [], avgRGap: -0.15 });
  });

  it('names a trade the journal lacks and one the replay lacks', () => {
    const out = check([trade('T1', T0 + 3 * H, 'BUY', 2.5), trade('T9', T0 + 20 * H, 'BUY', 1), trade('other', T0 + 10 * H, 'SELL', -1, { strategyId: 'b2' })]);
    expect(out.ok).toBe(false);
    expect(out.books[0].missing).toEqual([{ at: expect.stringMatching(/Z$/), side: 'SELL', R: -1 }]);
    expect(out.books[0].extra.map((t) => t.id)).toEqual(['T9']);
    expect(out.summary).toMatch(/1 match, 1 missing from the journal, 1 not in the replay/);
  });

  it('does not call an open trade, or one closed after the last saved bar, extra', () => {
    const out = check([trade('T1', T0 + 3 * H, 'BUY', 2.5), trade('T2', T0 + 10 * H, 'SELL', -1), trade('open', T0 + 29 * H, 'BUY', null, { status: 'open', closedAt: null }), trade('late', T0 + 30 * H, 'BUY', 1, { closedAt: (T0 + 40 * H) * 1000 })]);
    expect(out.books[0].extra).toEqual([]);
    expect(out.ok).toBe(true);
  });

  it('flags an armed book the engine does not trade', () => {
    const out = check([], [book({ covered: false })]);
    expect(out.ok).toBe(false);
    expect(out.books[0].problem).toMatch(/does not cover it/);
  });

  it('the window reports its armed books with whether each is traded', () => {
    const rows = armedReport([{ id: 'a', armed: true, pair: 'XAU/USD', timeframes: ['1D'], analysis: ['long text'], backtest: { passed: false, at: 5 } }, { id: 'b', armed: false }]);
    expect(rows).toEqual([{ id: 'a', armed: true, pair: 'XAU/USD', timeframes: ['1D'], covered: false, backtestAt: 5 }]);
  });
});
