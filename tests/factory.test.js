import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COURT, cellList, court, decay, loadFactory, scan, summary, tStat } from '../server/factory.js';

const good = { count: 100, avgR: 0.3, sdR: 1, passed: true, inSample: { avgR: 0.2 }, outOfSample: { avgR: 0.4 }, windows: [0.1, 0.2, -0.1, 0.3, 0.4].map((avgR) => ({ avgR })) };

describe('strategy factory', () => {
  it('the court passes only a cell that clears every bar', () => {
    expect(tStat(good)).toBeCloseTo(3, 6);
    expect(court(good)).toEqual({ verdict: 'candidate', why: null, t: 3 });
    expect(court({ ...good, count: COURT.minTrades - 1 }).why).toMatch(/59 trades/);
    expect(court({ ...good, avgR: -0.1 }).why).toBe('loses after costs');
    expect(court({ ...good, avgR: 0.2 }).why).toMatch(/t 2 \(2\.5 needed\)/);
    expect(court({ ...good, outOfSample: { avgR: -0.01 } }).why).toMatch(/both the older and the newer/);
    expect(court({ ...good, windows: [0.1, -0.2, -0.1, 0.3, 0.4].map((avgR) => ({ avgR })) }).why).toMatch(/3 of 5 periods/);
    expect(court({ ...good, passed: false, reason: 'drawdown too deep' }).why).toBe('drawdown too deep');
    expect(court(undefined).verdict).toBe('rejected');
  });

  it('reads a candidate\'s state off its forward trades', () => {
    const bt = { avgR: 0.3, dd: 8 };
    expect(decay(bt, null)).toBe('forward');
    expect(decay(bt, { n: 9, avgR: -1, sumR: -9 })).toBe('forward');
    expect(decay(bt, { n: 12, avgR: 0.25, sumR: 3 })).toBe('alive');
    expect(decay(bt, { n: 12, avgR: 0.1, sumR: 1.2 })).toBe('soft');
    expect(decay(bt, { n: 12, avgR: -0.2, sumR: -2.4 })).toBe('decaying');
    expect(decay(bt, { n: 12, avgR: -0.7, sumR: -8.4 })).toBe('dead');
  });

  it('lists a cell for each setup and direction where enough bars are saved', () => {
    const cov = [{ symbol: 'XAU/USD', tf: '1D', source: 'tradingview', bars: 5000 }, { symbol: 'XAU/USD', tf: '1D', source: 'dukascopy', bars: 900 }, { symbol: 'XAU/USD', tf: '1H', source: 'dukascopy', bars: 100 }, { symbol: 'ZZZ', tf: '1D', source: 'x', bars: 9000 }];
    const list = cellList(cov, [{ symbol: 'XAU/USD' }, { symbol: 'EUR/USD' }]);
    expect(new Set(list.map((c) => `${c.symbol} ${c.tf} ${c.source}`))).toEqual(new Set(['XAU/USD 1D tradingview']));
    expect(list.some((c) => c.id === 'XAU/USD|1D|dip|long')).toBe(true);
    expect(list.length % 3).toBe(0);
  });

  it('tests each cell once, keeps the pipeline in a file, and gives a candidate its forward record on later runs', async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fxorbit-factory-')), 'factory.json');
    let clock = 1_800_000_000_000;
    let runs = 0;
    const trades = [{ time: clock / 1000 - 5000, R: 1 }];
    const app = async () => ({
      defs: [{ symbol: 'XAU/USD', spread: 2.4, pip: 0.1 }],
      swapCost: () => 0,
      // Only the long dip cell has an edge; one cell throws.
      backtestStrategy: (book) => {
        runs += 1;
        if (book.setup === 'macd') throw new Error('bad bars');
        return book.setup === 'dip' && book.directions[0] === 'bull' ? { trades, ...good, profitFactor: 1.6, maxDrawdownR: 5, winRate: 0.7 } : { trades: [], count: 80, avgR: -0.1, sdR: 1 };
      },
    });
    const candles = () => ({ coverage: () => [{ symbol: 'XAU/USD', tf: '1D', source: 'tradingview', bars: 5000 }], read: () => [], close() {} });
    const first = await scan({ file, app, candles, now: () => clock });
    expect(first.tested).toBe(first.cells);
    expect(first.candidates.map((c) => c.id)).toEqual(['XAU/USD|1D|dip|long']);
    expect(first.news).toEqual([expect.stringMatching(/^new candidate XAU\/USD\|1D\|dip\|long: 100 trades/)]);
    expect(loadFactory(file).cells['XAU/USD|1D|macd|both'].why).toMatch(/^error: bad bars/);
    expect(first.byLuck).toBeGreaterThan(0);

    // Later: nothing is tested twice; the candidate's trades since it was tested are counted.
    const tested = runs;
    for (let k = 1; k <= 10; k++) trades.push({ time: clock / 1000 + k * 86400, R: -1 });
    clock += 30 * 86_400_000;
    const later = await scan({ file, app, candles, now: () => clock });
    expect(runs).toBe(tested + 1);
    expect(later.candidates[0]).toMatchObject({ status: 'dead', fwd: { n: 10, sumR: -10, avgR: -1 } });
    expect(later.news).toEqual([expect.stringMatching(/forward -> dead \(10 forward trades, -10R\)/)]);
    expect(summary(loadFactory(file)).rejected).toBe(later.tested - 1);
  });

  it('makes no candidate where overnight financing is not modelled, and withdraws one made before', async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fxorbit-factory-')), 'factory.json');
    const base = { defs: [{ symbol: 'USD/TRY', spread: 12, pip: 0.0001 }], swapCost: () => null, backtestStrategy: () => ({ trades: [], ...good }) };
    const candles = () => ({ coverage: () => [{ symbol: 'USD/TRY', tf: '1D', source: 'tradingview', bars: 5000 }], read: () => [], close() {} });
    const before = await scan({ file, candles, app: async () => base });
    // Every cell has the same result here, so "both" is the long cell again: counted once.
    expect(before.candidates.length).toBe((before.cells * 2) / 3);
    expect(before.candidates.some((c) => c.id.endsWith('|both'))).toBe(false);
    const after = await scan({ file, candles, app: async () => ({ ...base, swapKnown: () => false }) });
    expect(after.candidates).toEqual([]);
    expect(after.news[0]).toMatch(/no longer a candidate \(overnight financing not modelled/);
    expect((await scan({ file: `${file}.new`, candles, app: async () => ({ ...base, swapKnown: () => false }) })).candidates).toEqual([]);
  });

  it('stops testing new cells when its minutes are used', async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fxorbit-factory-')), 'factory.json');
    let clock = 0;
    const app = async () => ({ defs: [{ symbol: 'XAU/USD', spread: 1, pip: 1 }], swapCost: () => 0, backtestStrategy: () => { clock += 30_000; return { trades: [], count: 0 }; } });
    const candles = () => ({ coverage: () => [{ symbol: 'XAU/USD', tf: '1D', source: 's', bars: 5000 }], read: () => [], close() {} });
    const r = await scan({ file, app, candles, minutes: 1, now: () => clock });
    expect(r.tested).toBe(3);
  });
});
