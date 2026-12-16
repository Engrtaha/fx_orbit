import { describe, expect, it } from 'vitest';
import { findProblems } from '../scripts/check-db.mjs';

const row = (o) => ({ id: 'T-1', symbol: 'XAU/USD', side: 'SELL', status: 'closed', source: 'Trade Signal', entry: 3620.71, sl: 3633.28, exit: 3600, context: null, ...o });

describe('npm run db:check', () => {
  it('passes a plausible book', () => {
    expect(findProblems([row(), row({ id: 'T-2', status: 'open', exit: null })])).toEqual([]);
  });

  it('catches the phantom shapes', () => {
    const p = findProblems([
      row({ id: 'SEED', exit: 2384.62 }), // closed at the catalog seed
      row({ id: 'SUS', context: JSON.stringify({ suspect: 'exit 1 was 9% from the market (2)' }) }),
      row({ id: 'BIGR', sl: 3620.72 }), // a stop a hair from the entry
      row({ id: 'GONE' }),
    ], new Set(['GONE']));
    expect(p.map((l) => l.split(/[ :]/)[0])).toEqual(['SEED', 'SUS', 'BIGR', 'GONE']);
  });

  it('leaves imported trades their own R', () => {
    expect(findProblems([row({ source: 'MT5 Import', sl: 3620.72 })])).toEqual([]);
  });
});
