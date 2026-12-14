import { describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';
import { decodeReport, mtSymbol, parseMtHistory } from '../src/utils/mtImport.js';

seedStorage({ pairs: ['EUR/USD', 'XAU/USD'], defaultPair: 'EUR/USD', initialBalance: 1000 });
const { engine } = await import('../src/data/marketEngine.js');
const { UNIVERSE } = await import('../src/data/settings.js');

// The shape of an MT5 "Trade History Report": a Positions section, its header
// row (Time and Price twice), then an Orders section.
const MT5 = `<html><body><table>
<tr><th colspan="13"><div><b>Positions</b></div></th></tr>
<tr><td>Time</td><td>Position</td><td>Symbol</td><td>Type</td><td>Volume</td><td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>Price</td><td>Commission</td><td>Swap</td><td>Profit</td></tr>
<tr><td>2026.12.01 08:00:05</td><td>51234</td><td>EURUSD.m</td><td>buy</td><td>0.10</td><td>1.08500</td><td>1.08300</td><td>1.08900</td><td>2026.12.01 11:30:00</td><td>1.08900</td><td>-0.70</td><td>0.00</td><td>40.00</td></tr>
<tr><td>2026.12.02 14:10:00</td><td>51240</td><td>XAUUSD</td><td>sell</td><td>0.01</td><td>2410.50</td><td>2420.50</td><td>2390.50</td><td>2026.12.02 16:00:00</td><td>2420.60</td><td>0.00</td><td>-0.12</td><td>-10.10</td></tr>
<tr><td>2026.12.03 09:00:00</td><td></td><td></td><td>balance</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td>500.00</td></tr>
<tr><th colspan="13"><b>Orders</b></th></tr>
<tr><td>Open Time</td><td>Order</td><td>Symbol</td><td>Type</td><td>Volume</td><td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>State</td><td>Comment</td></tr>
</table></body></html>`;

describe('MetaTrader history import', () => {
  it('reads an MT5 report\'s positions, net of commission and swap, and skips balance rows', () => {
    const { trades, skipped } = parseMtHistory(MT5, { universe: UNIVERSE });
    expect(trades).toHaveLength(2);
    expect(skipped).toBe(1);
    expect(trades[0]).toMatchObject({
      id: 'MT-51234', symbol: 'EUR/USD', side: 'BUY', lots: 0.1, entry: 1.085, sl: 1.083, tp: 1.089, exit: 1.089,
      pnl: 39.3, status: 'closed', source: 'MT5 Import', openedAt: Date.UTC(2026, 11, 1, 8, 0, 5),
    });
    expect(trades[1]).toMatchObject({ symbol: 'XAU/USD', side: 'SELL', pnl: -10.22 });
  });

  it('decodes MT5\'s UTF-16 file', () => {
    const bytes = new Uint8Array([0xff, 0xfe, ...[...'<tr>'].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeReport(bytes.buffer)).toBe('<tr>');
  });

  it('reads an MT4 statement and a semicolon CSV', () => {
    const mt4 = `<table><tr><td>Ticket</td><td>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td>Close Time</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
      <tr><td>9001</td><td>2026.11.30 10:00</td><td>sell</td><td>0.50</td><td>gbpusd</td><td>1.27000</td><td>1.27200</td><td>1.26600</td><td>2026.11.30 12:00</td><td>1.26600</td><td>0.00</td><td>0.00</td><td>0.00</td><td>200.00</td></tr></table>`;
    expect(parseMtHistory(mt4).trades[0]).toMatchObject({ id: 'MT-9001', symbol: 'GBP/USD', side: 'SELL', pnl: 200, lots: 0.5 });
    const csv = 'Time;Position;Symbol;Type;Volume;Price;S/L;T/P;Time;Price;Commission;Swap;Profit\n2026.12.04 07:00:00;77;EURUSD;buy;1;1.09;1.088;1.094;2026.12.04 09:00:00;1.088;0;0;-200';
    expect(parseMtHistory(csv).trades[0]).toMatchObject({ id: 'MT-77', side: 'BUY', exit: 1.088, pnl: -200 });
    expect(mtSymbol('US100.cash', [{ symbol: 'US100' }])).toBe('US100');
  });

  it('imports into the journal without touching the account balance', () => {
    engine.trades = [];
    const before = engine.accountEquity();
    engine.importTrades(parseMtHistory(MT5, { universe: UNIVERSE }).trades);
    const t = engine.getTrades().find((x) => x.id === 'MT-51234');
    expect(t.pips).toBe(40);
    expect(t.context.initialSl).toBe(1.083);
    expect(t.syncDirty).toBe(true);
    expect(engine.accountEquity()).toBe(before);
    expect(engine.accountTrades()).toHaveLength(0);
    engine.trades = [];
  });
});
