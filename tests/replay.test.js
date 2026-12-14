import { describe, expect, it } from 'vitest';
import { closeReplayTrade, openReplayTrade, replayStats, stepReplayTrade } from '../src/utils/replay.js';

const bar = (time, open, high, low, close) => ({ time, open, high, low, close });

describe('bar replay trades', () => {
  it('opens at the close plus the spread and sizes the target from the stop', () => {
    const t = openReplayTrade({ side: 'BUY', bar: bar(100, 1, 1.01, 0.99, 1.0), stopDist: 0.01, rr: 2, spread: 0.0002 });
    expect(t).toMatchObject({ entry: 1.0002, sl: 0.9902, tp: 1.0202, status: 'open' });
    expect(openReplayTrade({ side: 'BUY', bar: bar(100, 1, 1, 1, 1), stopDist: 0, rr: 2 })).toBeNull();
  });

  it('takes the stop first when one bar reaches both, and fills a gap at the open', () => {
    const t = openReplayTrade({ side: 'SELL', bar: bar(100, 2, 2, 2, 2), stopDist: 0.1, rr: 1 });
    expect(stepReplayTrade(t, bar(100, 2, 3, 1, 2))).toBe(t); // the entry bar itself is not replayed
    expect(stepReplayTrade(t, bar(200, 2, 2.2, 1.8, 2))).toMatchObject({ status: 'closed', reason: 'SL', R: -1 });
    expect(stepReplayTrade(t, bar(200, 2.3, 2.4, 2.25, 2.3))).toMatchObject({ reason: 'SL', exit: 2.3, R: -3 });
    expect(stepReplayTrade(t, bar(200, 2, 2.05, 1.85, 1.9))).toMatchObject({ reason: 'TP', R: 1 });
    expect(stepReplayTrade(t, bar(200, 2, 2.05, 1.95, 2))).toBe(t);
  });

  it('closes by hand at the close and sums the session', () => {
    const t = openReplayTrade({ side: 'BUY', bar: bar(100, 1, 1, 1, 1), stopDist: 0.01, rr: 3 });
    const c = closeReplayTrade(t, bar(200, 1, 1.02, 1, 1.005));
    expect(c).toMatchObject({ reason: 'Manual', R: 0.5 });
    expect(replayStats([c, { status: 'closed', R: -1 }, t])).toEqual({ count: 2, winRate: 0.5, avgR: -0.25, totalR: -0.5 });
  });
});
