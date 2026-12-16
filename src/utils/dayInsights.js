// ── What the day journal shows ───────────────────────────────────────────────
// Days with the whole routine ticked against days without it, measured on the
// trades closed that day, and what the missed trades would have made. Only days
// that have a journal record and at least one closed trade are compared.

import { tradeR } from './tradeStats.js';
import { localDay } from './dayRecord.js';

export const INSIGHT_MIN_DAYS = 5; // per side before the comparison is shown

const journaled = (d) => !!d && (Object.keys(d.checks ?? {}).length > 0 || !!String(d.plan ?? '').trim());

function summary(list) {
  const trades = list.reduce((a, d) => a + d.n, 0);
  const rn = list.reduce((a, d) => a + d.rn, 0);
  return {
    days: list.length,
    trades,
    pnlPerDay: list.length ? list.reduce((a, d) => a + d.pnl, 0) / list.length : 0,
    avgR: rn ? list.reduce((a, d) => a + d.r, 0) / rn : null,
    winDays: list.filter((d) => d.pnl > 0).length,
  };
}

// trades: the book; days: { 'YYYY-MM-DD': record }; routine: the checklist items.
export function dayInsights(trades, days, routine) {
  const byDay = new Map();
  for (const t of trades ?? []) {
    if (t?.status !== 'closed' || t.source === 'Replay' || !(Number(t.closedAt) > 0)) continue;
    const k = localDay(Number(t.closedAt));
    const d = byDay.get(k) ?? { n: 0, pnl: 0, r: 0, rn: 0 };
    d.n += 1;
    d.pnl += Number(t.pnl) || 0;
    const r = tradeR(t);
    if (r != null) { d.r += r; d.rn += 1; }
    byDay.set(k, d);
  }
  const full = [];
  const partial = [];
  for (const [day, rec] of Object.entries(days ?? {})) {
    const res = byDay.get(day);
    if (!res || !journaled(rec)) continue;
    const complete = routine.length > 0 && routine.every((item) => rec.checks?.[item]);
    (complete ? full : partial).push(res);
  }
  const missed = Object.values(days ?? {}).flatMap((d) => d?.missed ?? []);
  const withR = missed.filter((m) => Number.isFinite(m.r));
  return {
    full: summary(full),
    partial: summary(partial),
    enough: full.length >= INSIGHT_MIN_DAYS && partial.length >= INSIGHT_MIN_DAYS,
    missed: { count: missed.length, withR: withR.length, totalR: withR.reduce((a, m) => a + m.r, 0) },
  };
}
