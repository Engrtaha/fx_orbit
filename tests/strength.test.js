import { describe, expect, it } from 'vitest';
import { currencyStrength, strongestVsWeakest } from '../src/utils/strength.js';
import { checklistRules } from '../src/data/settings.js';

const p = (symbol, changePct, group = 'Major') => {
  const [base, quote] = symbol.split('/');
  return { symbol, base, quote, group, changePct };
};

describe('currency strength', () => {
  it('counts a pair for its base and against its quote, FX only', () => {
    const rank = currencyStrength([
      p('EUR/USD', 0.4), p('USD/JPY', -0.2), p('EUR/JPY', 0.2, 'Cross'), p('XAU/USD', 2, 'Metal'), p('BTC/USD', NaN, 'Crypto'),
    ]);
    // EUR: +0.4, +0.2 · JPY: +0.2, -0.2 · USD: -0.4, -0.2
    expect(rank.map((r) => [r.ccy, +r.score.toFixed(3), r.n])).toEqual([['EUR', 0.3, 2], ['JPY', 0, 2], ['USD', -0.3, 2]]);
  });

  it('finds the listed pair furthest apart, in either quoting', () => {
    const rank = [{ ccy: 'GBP', score: 0.5 }, { ccy: 'EUR', score: 0.1 }, { ccy: 'JPY', score: -0.6 }];
    expect(strongestVsWeakest(rank, ['GBP/JPY', 'EUR/JPY'])).toMatchObject({ symbol: 'GBP/JPY', side: 'BUY', strong: 'GBP', weak: 'JPY' });
    expect(strongestVsWeakest(rank, ['EUR/GBP'])).toMatchObject({ symbol: 'EUR/GBP', side: 'SELL', strong: 'GBP', weak: 'EUR' });
    expect(strongestVsWeakest(rank, ['AUD/NZD'])).toBeNull();
    expect(strongestVsWeakest([], [])).toBeNull();
  });
});

describe('pre-trade checklist', () => {
  it('saves one trimmed rule per non-blank line, capped', () => {
    expect(checklistRules('  With the trend \n\n No news soon\n')).toEqual(['With the trend', 'No news soon']);
    expect(checklistRules(Array.from({ length: 20 }, (_, k) => `r${k}`).join('\n'))).toHaveLength(12);
    expect(checklistRules('x'.repeat(300))[0]).toHaveLength(160);
    expect(checklistRules(null)).toEqual([]);
  });
});
