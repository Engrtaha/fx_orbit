import { describe, expect, it } from 'vitest';
import { PROP_PRESETS, propCheck } from '../src/utils/propFirm.js';

const day = (iso, pnl) => ({ status: 'closed', closedAt: Date.parse(iso), pnl });
const ftmo = { balance: 10000, ...PROP_PRESETS['FTMO 2-Step · phase 1'] };

describe('prop-firm challenge check', () => {
  it('passes on the target after the minimum days', () => {
    const r = propCheck([
      day('2026-12-01T10:00:00Z', 300), day('2026-12-02T10:00:00Z', 300),
      day('2026-12-03T10:00:00Z', 300), day('2026-12-04T10:00:00Z', 200),
    ], ftmo);
    expect(r).toMatchObject({ status: 'passed', days: 4, gainPct: 11 });
  });

  it('waits for the minimum days even with the target hit', () => {
    const r = propCheck([day('2026-12-01T10:00:00Z', 1200)], ftmo);
    expect(r.status).toBe('in progress');
    expect(r.reason).toMatch(/3 more trading days/);
  });

  it('fails a 5% day measured from that day\'s start, on Prague days', () => {
    const r = propCheck([
      day('2026-12-01T10:00:00Z', 400),
      // 23:30 UTC on the 1st is already the 2nd in Prague (UTC+1).
      day('2026-12-01T23:30:00Z', -300), day('2026-12-02T09:00:00Z', -250),
    ], ftmo);
    expect(r).toMatchObject({ status: 'failed', day: '2026-12-02', gainPct: -1.5 });
  });

  it('trails the maximum loss from the highest balance when the rule says so', () => {
    const rules = { balance: 10000, target: 8, dailyLoss: 50, maxLoss: 6, trailing: true, minDays: 1 };
    const trades = [day('2026-12-01T10:00:00Z', 500), day('2026-12-02T10:00:00Z', -550), day('2026-12-03T10:00:00Z', -60)];
    expect(propCheck(trades, rules).status).toBe('failed'); // 10500 peak - 600 = 9900 floor
    expect(propCheck(trades, { ...rules, trailing: false }).status).toBe('in progress'); // static floor 9400
  });
});
