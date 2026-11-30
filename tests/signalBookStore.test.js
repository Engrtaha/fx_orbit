import { describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD' });

// The book is read lazily on first use, so the stored record has to be in place
// before signalEngine is imported.
localStorage.setItem('fxorbit-signals', JSON.stringify({
  active: [
    { id: 'good', symbol: 'XAU/USD', side: 'LONG', entry: 3000, sl: 2990, tp: 3020, decimals: 2 },
    { id: 'duplicate', symbol: 'XAU/USD', side: 'SHORT', entry: 3000, sl: 3010, tp: 2980, decimals: 2 },
    { id: 'no-levels', symbol: 'XAU/USD', side: 'LONG' },
    { id: 'wrong-side', symbol: 'XAU/USD', side: 'MAYBE', entry: 1, sl: 2, tp: 3, decimals: 2 },
    { id: 'nan-entry', symbol: 'XAU/USD', side: 'SHORT', entry: 'x', sl: 2, tp: 3, decimals: 2 },
    null,
  ],
  closed: [
    { symbol: 'XAU/USD', status: 'tp', pips: 20, closedAt: 1760000000000 },
    { symbol: 'US100', status: 'weekend', pips: -7, closedAt: 1760000001000 },
    { symbol: 'EUR/USD', status: 'manual', pips: 3, closedAt: 1760000002000 },
    { symbol: 'XAU/USD', status: 'sideways', pips: 1, closedAt: 1760000000000 },
    { symbol: 'XAU/USD', status: 'sl', pips: null, closedAt: 1760000000000 },
    'junk',
  ],
}));

const { activeSignals, discardSignal, recentOutcomes } = await import('../src/data/signalEngine.js');

describe('signal book read back from localStorage', () => {
  it('keeps only a signal the hit monitor can actually score', () => {
    expect(activeSignals().map((s) => s.id)).toEqual(['good']);
  });

  it('keeps only outcomes the page can render', () => {
    const kept = recentOutcomes(10);
    expect(kept.length).toBe(3);
    expect(kept.map((o) => o.status)).toEqual(['tp', 'weekend', 'manual']);
    expect(typeof kept[0].pips).toBe('number');
    expect(() => kept[0].status.toUpperCase()).not.toThrow();
  });

  it('discards an unplayed signal without booking an outcome', () => {
    expect(discardSignal('good')).toMatchObject({ id: 'good', symbol: 'XAU/USD' });
    expect(activeSignals()).toEqual([]);
    expect(recentOutcomes(10)).toHaveLength(3);
    expect(JSON.parse(localStorage.getItem('fxorbit-signals')).active).toEqual([]);
    expect(discardSignal('missing')).toBeNull();
  });
});
