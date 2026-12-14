import { describe, expect, it } from 'vitest';
import { KILL_ZONES, SESSIONS, hourLabel, killZoneUtc, sessionOpen } from '../src/data/rules.js';

describe('one session table', () => {
  it('converts New York kill zones to UTC with daylight time', () => {
    const silver = KILL_ZONES.find((k) => k.name === 'NY Silver Bullet');
    expect(killZoneUtc(silver, new Date('2026-07-15T12:00:00Z'))).toEqual([14, 15]); // EDT: UTC-4
    expect(killZoneUtc(silver, new Date('2026-12-15T12:00:00Z'))).toEqual([15, 16]); // EST: UTC-5
    const am = KILL_ZONES.find((k) => k.name === 'NY AM Session');
    expect(killZoneUtc(am, new Date('2026-12-15T12:00:00Z')).map(hourLabel)).toEqual(['14:30', '17:00']);
  });

  it('opens Sydney over midnight UTC, the window the top bar reports', () => {
    const sydney = SESSIONS.find((s) => s.name === 'Sydney');
    expect(sessionOpen(sydney, 22.5)).toBe(true);
    expect(sessionOpen(sydney, 3)).toBe(true);
    expect(sessionOpen(sydney, 12)).toBe(false);
  });
});
