import { describe, expect, it } from 'vitest';
import { deepInstrument, toCandles } from '../server/history.js';

describe('deep backtest history (Dukascopy)', () => {
  it('serves FX and metals on 1m–1H only, never crypto, indices or 4H', async () => {
    expect(await deepInstrument('EUR/USD', '15m')).toBe('eurusd');
    expect(await deepInstrument('XAU/USD', '1H')).toBe('xauusd');
    expect(await deepInstrument('EUR/USD', '4H')).toBeNull(); // Dukascopy 4H opens at other hours
    expect(await deepInstrument('BTC/USD', '15m')).toBeNull(); // the chart reads Coinbase
    expect(await deepInstrument('US100', '15m')).toBeNull();
    expect(await deepInstrument('__proto__', 'constructor')).toBeNull();
  });

  it('turns rows into ascending second-stamped candles without duplicates', () => {
    const row = (ms, close) => ({ timestamp: ms, open: 1, high: 2, low: 0.5, close, volume: 12.345678 });
    expect(toCandles([row(60_000, 1.1), row(60_000, 1.2), row(120_000, 1.3)])).toEqual([
      { time: 60, open: 1, high: 2, low: 0.5, close: 1.1, volume: 12.3457 },
      { time: 120, open: 1, high: 2, low: 0.5, close: 1.3, volume: 12.3457 },
    ]);
  });
});
