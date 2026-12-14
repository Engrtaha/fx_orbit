import { describe, expect, it } from 'vitest';
import { crosshairTime, timeAgo } from '../src/utils/time.js';

describe('time labels', () => {
  it('says how long ago, in days past a day (not "72h ago")', () => {
    const now = Date.UTC(2026, 11, 15, 12);
    expect(timeAgo(now - 20e3, now)).toBe('just now');
    expect(timeAgo(now - 5 * 60e3, now)).toBe('5m ago');
    expect(timeAgo(now - 3 * 3600e3, now)).toBe('3h ago');
    expect(timeAgo(now - 72 * 3600e3, now)).toBe('3d ago');
  });

  it('puts the date on the crosshair, so daily bars are told apart', () => {
    expect(crosshairTime(Date.UTC(2026, 11, 15) / 1000)).toBe('15 Dec 00:00 UTC');
    expect(crosshairTime(Date.UTC(2026, 0, 2, 9, 5) / 1000)).toBe('2 Jan 09:05 UTC');
  });
});
