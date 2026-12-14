import { describe, expect, it } from 'vitest';
import { deflatedSharpe, expectedMaxSharpe, normCdf, normInv } from '../src/data/stats.js';

describe('deflated Sharpe ratio', () => {
  it('has a correct normal CDF and inverse', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normInv(0.975)).toBeCloseTo(1.959964, 5);
    expect(normInv(0.01)).toBeCloseTo(-2.326348, 5);
    expect(normInv(normCdf(0.7))).toBeCloseTo(0.7, 5);
  });

  it('expects a higher lucky Sharpe from more trials', () => {
    expect(expectedMaxSharpe(1, 0.01)).toBe(0);
    expect(expectedMaxSharpe(100, 0.01)).toBeGreaterThan(expectedMaxSharpe(10, 0.01));
    // Paper's Exhibit: N = 100 trials, V = 1/2 a year -> about 1.77 (annualised units).
    expect(expectedMaxSharpe(100, 0.5)).toBeCloseTo(1.77, 1);
  });

  it('a modest edge that looks real alone fades when it was the best of many tries', () => {
    // 264 trades averaging +0.11R with a 1R-ish spread, like the USD/JPY book.
    const rs = Array.from({ length: 264 }, (_, k) => (k % 2 ? 1.2 : -0.98));
    const one = deflatedSharpe(rs, 1);
    const many = deflatedSharpe(rs, 72);
    expect(one.psr).toBeGreaterThan(0.9);
    expect(one.dsr).toBe(one.psr); // one trial: nothing to deflate
    expect(many.dsr).toBeLessThan(one.dsr);
    expect(many.benchmark).toBeGreaterThan(0);
    expect(deflatedSharpe([1, 1], 5)).toBeNull();
  });
});
