import { describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({});
const { alertClock, crossings } = await import('../src/data/drawingAlerts.js');

const hline = (id, price, armed = true, updatedAt = 1) => ({ id, symbol: 'EUR/USD', type: 'hline', points: [{ time: 0, price }], alert: { armed }, updatedAt });

describe('drawing alerts', () => {
  it('fires once the price crosses a line it was on one side of', () => {
    const last = new Map();
    let price = 1.0990;
    const run = () => crossings([hline('a', 1.1)], () => price, () => true, 0, last);
    expect(run()).toEqual([]); // first look: below, remembered
    price = 1.0995;
    expect(run()).toEqual([]);
    price = 1.1003;
    const [hit] = run();
    expect(hit).toMatchObject({ direction: 'above', level: 1.1, price: 1.1003 });
    expect(hit.drawing.id).toBe('a');
  });

  it('does not fire on the first price it sees, without a price, or when not armed', () => {
    const last = new Map();
    expect(crossings([hline('a', 1.1)], () => 1.2, () => true, 0, last)).toEqual([]);
    expect(crossings([hline('a', 1.1)], () => null, () => true, 0, last)).toEqual([]);
    expect(last.has('a')).toBe(false); // no price: forgets the side, so no stale crossing later
    expect(crossings([hline('b', 1.1, false)], () => 1.0, () => true, 0, last)).toEqual([]);
    expect(crossings([{ ...hline('c', 1.1), type: 'rectangle', points: [{ time: 0, price: 1 }, { time: 1, price: 2 }] }], () => 1, () => true, 0, last)).toEqual([]);
  });

  it('fires downward through a rising trendline', () => {
    const last = new Map();
    const line = { id: 't', symbol: 'EUR/USD', type: 'trendline', alert: { armed: true }, points: [{ time: 0, price: 1.0 }, { time: 3600, price: 1.1 }] };
    expect(crossings([line], () => 1.2, () => false, 1800, last)).toEqual([]); // line at 1.05, price above
    const [hit] = crossings([line], () => 1.12, () => false, 7200, last); // line at 1.2 now: price fell through it
    expect(hit).toMatchObject({ direction: 'below' });
    expect(hit.level).toBeCloseTo(1.2, 9);
  });

  it('starts afresh when a line is re-armed or moved, instead of firing on the old side', () => {
    const last = new Map();
    crossings([hline('a', 1.1, true, 1)], () => 1.0, () => true, 0, last); // below
    crossings([hline('a', 1.1, false, 2)], () => 1.2, () => true, 0, last); // disarmed while price rose
    expect(crossings([hline('a', 1.1, true, 3)], () => 1.2, () => true, 0, last)).toEqual([]); // re-armed: no instant fire
    // Dragged from 1.1 to 1.3, across the price: a fresh start, no fire.
    expect(crossings([hline('a', 1.3, true, 4)], () => 1.2, () => true, 0, last)).toEqual([]);
    expect(crossings([hline('a', 1.3, true, 4)], () => 1.31, () => true, 0, last)).toHaveLength(1); // a real crossing still fires
  });

  it('keeps sloped-line alerts off stocks, whose bars skip each night; horizontal lines alert everywhere', () => {
    expect([alertClock('Major'), alertClock('Metal'), alertClock('Index'), alertClock('Crypto'), alertClock('Stock')])
      .toEqual([true, true, true, false, null]);
    const last = new Map();
    const slope = { id: 's', symbol: 'AAPL', type: 'ray', updatedAt: 1, alert: { armed: true }, points: [{ time: 0, price: 1 }, { time: 60, price: 2 }] };
    crossings([slope, { ...hline('h', 1.5), symbol: 'AAPL' }], () => 1.0, () => null, 30, last);
    expect([...last.keys()]).toEqual(['h@1']);
  });
});
