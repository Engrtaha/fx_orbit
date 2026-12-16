import { beforeEach, describe, expect, it } from 'vitest';
import { recentTicks, resetTickCache, toTicks } from '../server/ticks.js';

const row = (ms, mid) => ({ timestamp: ms, askPrice: mid + 0.1, bidPrice: mid - 0.1 });
const H = 3600e3;

beforeEach(() => resetTickCache());

describe('recent ticks for 1m footprints', () => {
  it('reads mid prices', () => {
    expect(toTicks([row(5, 10), { timestamp: 6, askPrice: 'x', bidPrice: 1 }], 0)).toEqual([{ t: 5, p: 10, bid: 9.9, ask: 10.1, bv: 0, av: 0 }]);
  });

  it('downloads the window once, then only what is new, and not more than every 8 s', async () => {
    const calls = [];
    const fetchTicks = async (from, to) => {
      calls.push([from, to]);
      return [row(to - 2000, 1), row(to - 1000, 2)];
    };
    const now = 100 * H;
    const a = await recentTicks('xauusd', 4, { now, fetchTicks });
    expect(calls).toEqual([[now - 4 * H, now]]);
    expect(a).toHaveLength(2);
    await recentTicks('xauusd', 4, { now: now + 3000, fetchTicks }); // too soon: from memory
    expect(calls).toHaveLength(1);
    const b = await recentTicks('xauusd', 4, { now: now + 10_000, fetchTicks });
    expect(calls[1]).toEqual([now - 1000, now + 10_000]); // from the last tick held
    expect(b.map((t) => t.t)).toEqual([now - 2000, now - 1000, now + 8000, now + 9000]);
    // Asked for more history than held: the whole window again.
    await recentTicks('xauusd', 6, { now: now + 20_000, fetchTicks });
    expect(calls[2][0]).toBe(now + 20_000 - 6 * H);
  });
});
