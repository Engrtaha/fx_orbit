import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';
import { tiltState } from '../src/utils/tilt.js';
import { propCheck } from '../src/utils/propFirm.js';
import { challengeEquity, challengeRisk, judgeChallenge, newChallenge } from '../src/utils/replay.js';
import { journalFacts, journalMessages } from '../src/utils/journalFacts.js';

seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 10_000 });
const { engine } = await import('../src/data/marketEngine.js');
engine.start();
clearInterval(engine.timer);
engine.timer = null;
engine.markAllTv(true);

const NOW = Date.parse('2026-10-12T16:00:00Z');
const MIN = 60e3;
const closed = (minsAgo, pnl, over = {}) => {
  const dir = over.side === 'SELL' ? -1 : 1;
  return {
    id: `T${minsAgo}${pnl}`, symbol: 'EUR/USD', side: 'BUY', source: 'Manual', status: 'closed', pnl,
    openedAt: NOW - (minsAgo + 30) * MIN, closedAt: NOW - minsAgo * MIN,
    entry: 1.1, sl: 1.1 - dir * 0.001, exit: 1.1 + dir * (pnl > 0 ? 0.002 : -0.001), ...over,
  };
};

describe('tilt guard', () => {
  it('pauses after a losing streak, longer with each further loss', () => {
    const two = tiltState([closed(50, 10), closed(20, -10), closed(5, -10)], NOW);
    expect(two.streak).toBe(2);
    expect(two.block).toMatch(/2 losses in a row: a pause until 16:25 UTC/);
    expect(two.until).toBe(NOW + 25 * MIN);
    const three = tiltState([closed(60, -10), closed(40, -10), closed(35, -10)], NOW);
    expect(three.until).toBe(NOW - 35 * MIN + 60 * MIN); // 2 × 30 minutes after the third loss
    expect(tiltState([closed(90, -10), closed(31, -10)], NOW).block).toBeNull(); // the pause is over
  });

  it('warns soon after a loss, caps trades a day, and ignores signals and strategies', () => {
    const one = tiltState([closed(4, -10)], NOW);
    expect(one.block).toBeNull();
    expect(one.warnings[0]).toMatch(/^4 min after a loss on EUR\/USD/);
    const busy = Array.from({ length: 8 }, (_, i) => closed(300 + i, 5));
    expect(tiltState(busy, NOW).block).toMatch(/8 trades placed by hand today \(limit 8\)/);
    expect(tiltState([closed(20, -10, { source: 'Signal' }), closed(5, -10, { source: 'Signal' })], NOW).block).toBeNull();
    expect(tiltState([closed(20, -10), closed(5, -10)], NOW, { on: false }).block).toBeNull();
  });

  describe('in the engine', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(NOW));
      engine.applyTvTick('XAU/USD', { price: 2400 });
    });
    afterEach(() => { engine.trades = []; vi.useRealTimers(); });

    it('refuses hand-placed trades and orders during the pause, not signals', () => {
      engine.trades = [closed(20, -10), closed(5, -10)];
      expect(engine.entryRefusal('XAU/USD', 'BUY', 'Manual')).toMatch(/losses in a row/);
      expect(engine.entryRefusal('XAU/USD', 'BUY', 'Signal')).toBeNull();
      expect(engine.orderRefusal('XAU/USD', 'BUY', 2300)).toMatch(/losses in a row/);
      engine.trades = [];
      expect(engine.entryRefusal('XAU/USD', 'BUY', 'Manual')).toBeNull();
    });
  });
});

describe('prop challenge on replay bars', () => {
  const rules = { target: 10, dailyLoss: 5, maxLoss: 10, trailing: false, minDays: 2 };
  const bar = (time, low = 99, high = 101) => ({ time, open: 100, close: 100, low, high });

  it('counts an open trade\'s worst point against the daily loss', () => {
    const day = Date.parse('2026-10-12T10:00:00Z');
    expect(propCheck([], { balance: 10_000, ...rules, open: { pnl: -400, at: day } }).status).toBe('in progress');
    expect(propCheck([], { balance: 10_000, ...rules, open: { pnl: -500, at: day } }))
      .toMatchObject({ status: 'failed', reason: expect.stringMatching(/Daily loss limit \(5%\).*open trade/) });
  });

  it('turns R into money at the risk taken, and fails on a breach or the time limit', () => {
    const t0 = Date.parse('2026-10-12T08:00:00Z') / 1000;
    let ch = newChallenge({ name: 'Test', rules, balance: 10_000, riskPct: 1, limitDays: 3, symbol: 'EUR/USD', tf: '1H', at: t0 });
    expect(challengeRisk(ch)).toBe(100);
    ch = { ...ch, trades: [{ closedAt: t0 + 3600, pnl: 300, R: 3 }] };
    expect(challengeEquity(ch)).toBe(10_300);
    expect(challengeRisk(ch)).toBe(103);
    // An open buy from 100 with 1.0 of risk, $103 at stake: a bar down to 99 is -1R.
    const open = { side: 'BUY', entry: 100, risk: 1, cash: 103, openedAt: t0 + 7200 };
    expect(judgeChallenge(ch, open, bar(t0 + 10800, 99)).status).toBe('in progress');
    const late = judgeChallenge(ch, null, bar(t0 + 4 * 86400));
    expect(late).toMatchObject({ status: 'failed', reason: expect.stringMatching(/^Time limit \(3 days\)/) });
    const won = judgeChallenge({ ...ch, trades: [{ closedAt: t0 + 3600, pnl: 600 }, { closedAt: t0 + 90000, pnl: 500 }] }, null, bar(t0 + 100000));
    expect(won).toMatchObject({ status: 'passed' });
  });
});

describe('ask your journal', () => {
  it('works the numbers out itself and tells the model to use only them', () => {
    const trades = [closed(100, 20), closed(50, -10, { side: 'SELL', journal: { emotion: 'Rushed', mistakes: ['Moved stop'] } }), { status: 'open', source: 'Manual' }];
    const facts = journalFacts(trades);
    expect(facts).toMatch(/^All closed trades together: 2 trades, 50% won/);
    expect(facts).toMatch(/By Side: \[Buy\] 1 trades, 100% won, average result \+2\.00R per trade \(too few to judge\)/);
    expect(facts).toMatch(/\[Rushed, Moved stop\]/);
    expect(journalFacts([])).toBe('');
    const [sys, user] = journalMessages('Why do I lose on Fridays?', facts);
    expect(sys.content).toMatch(/Answer only from the journal numbers given/);
    expect(user.content).toMatch(/Question: Why do I lose on Fridays\?$/);
  });
});
