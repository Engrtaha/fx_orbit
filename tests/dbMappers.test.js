import { describe, expect, it } from 'vitest';
import { newsRow } from '../server/db/news.js';
import { tradeRow, tradeShape } from '../server/db/tradeHistory.js';

// The mappers are pure, so the archive's column contract is testable without
// a running database.
describe('news row mapper', () => {
  it('writes an item in the declared column order', () => {
    const row = newsRow({
      id: 'FF:1760000000:CPI', kind: 'event', feed: 'calendar', time: 1760000000,
      title: 'CPI y/y', summary: '', url: null, source: 'ForexFactory',
      impact: 'high', sentiment: 'neutral', confidence: 80.4,
      currencies: ['USD'], topics: [], currency: 'USD',
      actual: 3.4, estimate: null, previous: '3.0', unit: '%',
    });
    expect(row).toHaveLength(18);
    expect(row[0]).toBe('FF:1760000000:CPI');
    expect(row[3]).toBe(1760000000);
    expect(row[5]).toBeNull(); // empty summary → NULL
    expect(row[10]).toBe(80); // confidence stored as an integer
    expect(row[11]).toEqual(['USD']);
    expect(row[14]).toBe('3.4'); // numeric actual coerced to text
    expect(row[15]).toBeNull();
  });

  it('drops missing ids and caps oversized currency/topic lists', () => {
    const row = newsRow({ id: null, time: null, title: 'x', currencies: new Array(80).fill('USD') });
    expect(row[0]).toBeNull();
    expect(row[3]).toBeNull();
    expect(row[11]).toHaveLength(32);
  });
});

describe('trade row mapper', () => {
  const trade = {
    id: 'T-007', symbol: 'US100', side: 'BUY', status: 'closed', source: 'News AI',
    strategyId: null, lots: 0.1, entry: 30000, sl: 29980, tp: 30050, exit: 30050,
    pips: 50, pnl: 50, exitReason: 'TP Hit', note: 'Gold demand strong',
    openedAt: 1760000000000, closedAt: 1760000001000,
  };

  it('maps the camelCase engine trade onto the 19 columns', () => {
    const row = tradeRow(trade);
    expect(row).toHaveLength(19);
    expect(row[0]).toBe('T-007');
    expect(row[4]).toBe('News AI');
    expect(row[15]).toBe(1760000000000); // opened_at as BIGINT
    expect(row[16]).toBe(1760000001000);
  });

  it('keeps an open trade closed_at as NULL rather than 0', () => {
    const row = tradeRow({ id: 'T-001', symbol: 'US100', side: 'BUY', status: 'open', entry: 30000, openedAt: 1760000000000, closedAt: null });
    expect(row[15]).toBe(1760000000000);
    expect(row[16]).toBeNull();
    expect(row[10]).toBeNull(); // no exit price yet
    expect(row[6]).toBeNull(); // lots unset stays NULL, not 0
  });

  it('reads a database row back into the engine shape, bigint-safe', () => {
    const back = tradeShape({
      id: 'T-007', symbol: 'US100', side: 'BUY', status: 'closed', source: 'News AI',
      strategy_id: null, lots: 0.1, entry: 30000, sl: 29980, tp: 30050, exit: 30050,
      pips: 50, pnl: 50, exit_reason: 'TP Hit', note: 'Gold demand strong',
      opened_at: '1760000000000', closed_at: '1760000001000', // int8 arrives as text
    });
    expect(back.openedAt).toBe(1760000000000);
    expect(back.closedAt).toBe(1760000001000);
    expect(back.exitReason).toBe('TP Hit');
    expect(back.strategyId).toBeNull();
    expect(back.openTick).toBeUndefined(); // recomputed by engine.loadTrades
  });
});

describe('trade hold time column', () => {
  it('round-trips max_hold_ms and leaves it NULL when unset', async () => {
    const { tradeRow, tradeShape } = await import('../server/db/tradeHistory.js');
    const row = tradeRow({ id: 'T-1', symbol: 'XAU/USD', side: 'BUY', status: 'open', maxHoldMs: 6 * 3600e3 });
    expect(row[17]).toBe(21600000);
    expect(tradeRow({ id: 'T-2', symbol: 'XAU/USD', side: 'BUY', status: 'open' })[17]).toBeNull();
    expect(tradeShape({ id: 'T-1', max_hold_ms: '21600000' }).maxHoldMs).toBe(21600000); // int8 arrives as text
    expect(tradeShape({ id: 'T-2', max_hold_ms: null }).maxHoldMs).toBeNull();
  });
});

describe('trade entry context column', () => {
  it('stores the context as JSON text and reads it back as an object', async () => {
    const { tradeRow, tradeShape } = await import('../server/db/tradeHistory.js');
    const context = { setup: 'reversal', sessions: ['London'], newsBias: -0.4 };
    const row = tradeRow({ id: 'T-1', symbol: 'XAU/USD', side: 'BUY', status: 'open', context });
    expect(row[18]).toBe(JSON.stringify(context));
    expect(tradeShape({ id: 'T-1', context: row[18] }).context).toEqual(context);
    expect(tradeRow({ id: 'T-2', symbol: 'XAU/USD', side: 'BUY', status: 'open' })[18]).toBeNull();
    expect(tradeShape({ id: 'T-3', context: '{broken' }).context).toBeNull();
  });
});

describe('PostgreSQL error triage', () => {
  it('backs off only for an outage, not for one bad statement', async () => {
    const { isOutage } = await import('../server/db/index.js');
    expect(isOutage({ code: 'ECONNREFUSED' })).toBe(true);
    expect(isOutage({ code: '08006' })).toBe(true); // connection failure
    expect(isOutage({ code: '3D000' })).toBe(true); // database does not exist
    expect(isOutage(new Error('timeout'))).toBe(true);
    expect(isOutage({ code: '23505' })).toBe(false); // unique violation
    expect(isOutage({ code: '22003' })).toBe(false); // numeric out of range
    expect(isOutage({ code: '21000' })).toBe(false); // ON CONFLICT hit a row twice
  });
});
