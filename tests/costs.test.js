import { describe, expect, it } from 'vitest';
import { rolloverNights, swapPerNight, swapCost, DEFAULT_POLICY_RATES } from '../src/data/costs.js';

const utc = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;
const EURUSD = { symbol: 'EUR/USD', base: 'EUR', quote: 'USD', group: 'Major' };

describe('overnight financing', () => {
  it('counts one night per 17:00 New York rollover, three on Wednesday, none at the weekend', () => {
    // Winter (EST): 17:00 NY = 22:00 UTC. Mon 2026-12-07 12:00 → Tue 12:00: one rollover.
    expect(rolloverNights(utc(2026, 12, 7, 12), utc(2026, 12, 8, 12))).toBe(1);
    // Wed 12:00 → Thu 12:00 crosses the Wednesday rollover: three nights.
    expect(rolloverNights(utc(2026, 12, 9, 12), utc(2026, 12, 10, 12))).toBe(3);
    // Fri 23:00 UTC → Sun 23:00 UTC: after Friday's rollover, nothing until Monday.
    expect(rolloverNights(utc(2026, 12, 11, 23), utc(2026, 12, 13, 23))).toBe(0);
    // Mon → next Mon: Mon, Tue, Wed×3, Thu, Fri = 7.
    expect(rolloverNights(utc(2026, 12, 7, 12), utc(2026, 12, 14, 12))).toBe(7);
  });

  it('follows daylight time: 17:00 NY is 21:00 UTC in summer', () => {
    expect(rolloverNights(utc(2026, 7, 6, 20, 0), utc(2026, 7, 6, 21))).toBe(1); // Mon 21:00 UTC = 17:00 EDT
    expect(rolloverNights(utc(2026, 12, 7, 20), utc(2026, 12, 7, 21))).toBe(0); // winter: not yet
  });

  it('charges the rate difference minus the markup, per unit of base per night', () => {
    const rates = { ...DEFAULT_POLICY_RATES, EUR: 2, USD: 4 };
    // Long EUR/USD earns 2% and pays 4%: -2% - 1% markup = -3% a year on 1.10.
    expect(swapPerNight(EURUSD, 'BUY', 1.1, { rates, markup: 1 })).toBeCloseTo((1.1 * -0.03) / 365, 12);
    expect(swapPerNight(EURUSD, 'SELL', 1.1, { rates, markup: 1 })).toBeCloseTo((1.1 * 0.01) / 365, 12);
    expect(swapPerNight({ ...EURUSD, group: 'Crypto' }, 'BUY', 1.1)).toBeNull();
    expect(swapPerNight({ ...EURUSD, quote: 'TRY' }, 'BUY', 1.1)).toBeNull(); // no rate: not modelled
    // An index yields nothing: a long pays the dollar rate plus the markup, a short earns it less the markup.
    const us100 = { symbol: 'US100', base: 'NQ', quote: 'USD', group: 'Index' };
    expect(swapPerNight(us100, 'BUY', 20000, { rates, markup: 1 })).toBeCloseTo((20000 * -0.05) / 365, 9);
    expect(swapPerNight(us100, 'SELL', 20000, { rates, markup: 1 })).toBeCloseTo((20000 * 0.03) / 365, 9);
    expect(swapCost(EURUSD, 'BUY', 1.1, utc(2026, 12, 9, 12), utc(2026, 12, 10, 12), { rates, markup: 1 }))
      .toBeCloseTo((3 * 1.1 * -0.03) / 365, 12);
  });
});
