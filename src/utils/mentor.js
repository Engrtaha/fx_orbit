// ── Mentor view (History) ────────────────────────────────────────────────────
// What a mentor checks after a pull: hand-placed trades still without a review,
// and since their last look: rule breaks, mistakes, the times a losing streak
// hit the tilt guard's limit, and the day journal. `since` is kept per browser
// (settings.mentorSeenAt), so the mentor's own browser remembers its last look.

import { needsReview } from './tradeStats.js';
import { localDay } from './dayRecord.js';
import { TILT_DEFAULTS } from './tilt.js';

const HAND = new Set(['Manual', 'News AI']);

export function mentorDigest({ trades = [], days = {}, since = 0, tilt = TILT_DEFAULTS }) {
  const closed = trades.filter((t) => t?.status === 'closed').sort((a, b) => (Number(a.closedAt) || 0) - (Number(b.closedAt) || 0));
  const isNew = (t) => Number(t.closedAt) > since;
  const unreviewed = closed.filter(needsReview).reverse();
  const ruleBreaks = closed.filter((t) => isNew(t) && t.journal?.rulesFollowed === false).reverse();
  const mistakes = new Map();
  for (const t of closed) if (isNew(t)) for (const m of t.journal?.mistakes ?? []) mistakes.set(m, (mistakes.get(m) ?? 0) + 1);

  // Each loss that reached (or extended past) the tilt guard's streak limit.
  const streaks = [];
  const limit = Number(tilt?.lossStreak) || 0;
  let run = 0;
  for (const t of closed) {
    if (!HAND.has(t.source)) continue;
    run = Number(t.pnl) > 0 ? 0 : run + 1;
    if (limit > 0 && run >= limit && isNew(t)) streaks.push({ at: Number(t.closedAt), run, symbol: t.symbol, id: t.id });
  }

  const from = since > 0 ? localDay(since) : '';
  const journal = Object.entries(days)
    .filter(([k, d]) => k >= from && d && (String(d.plan ?? '').trim() || String(d.notes ?? '').trim() || d.missed?.length))
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, d]) => ({ day, plan: String(d.plan ?? '').trim(), notes: String(d.notes ?? '').trim(), missed: d.missed?.length ?? 0 }));

  return {
    unreviewed,
    newUnreviewed: unreviewed.filter(isNew).length,
    ruleBreaks,
    mistakes: [...mistakes].sort((a, b) => b[1] - a[1]),
    streaks,
    journal,
    newTrades: closed.filter((t) => isNew(t) && HAND.has(t.source)).length,
  };
}
