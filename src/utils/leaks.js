// ── Leak finder ──────────────────────────────────────────────────────────────
// Up to three groups of closed trades that do worst against the REST of the
// trades, not just against zero. Each group shares one thing known when the
// trade was opened (instrument, side, session, hour, ...), so a leak is a filter
// you can apply before the next trade. Picked greedily: the costliest group
// first, its trades removed, the rest searched again, so one bad habit is not
// reported three times under three names. Idea after simonro/Trading-Journal-AI.
//
// Many groups are compared, so a "likely" leak can still be chance; "solid"
// (Welch t at or beyond -2) is the one to act on.

import { GROUPINGS, R_MAX, rOutliers, statR } from './tradeStats.js';

export const LEAK_MIN = 20;       // trades in a group before it can be a leak
export const FRESH_MIN = 10;      // trades in the last 30 days for a new leak
export const FRESH_DAYS = 30;
const MAX_LEAKS = 3;
// Known at entry: journal tags (mistakes, emotion) are written after the trade.
export const LEAK_DIMS = ['symbol', 'side', 'session', 'weekday', 'hour', 'source', 'setup', 'origin', 'news', 'pattern'];
const UNKNOWN = new Set(['Not recorded', 'Not journaled', 'Unknown']);

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const variance = (a, m) => (a.length > 1 ? a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1) : 0);

// Welch's t for "a is below b": negative when a's average is lower.
export function welchT(a, b) {
  if (a.length < 2 || b.length < 2) return 0;
  const ma = mean(a);
  const mb = mean(b);
  const se = Math.sqrt(variance(a, ma) / a.length + variance(b, mb) / b.length);
  return se > 0 ? (ma - mb) / se : 0;
}

const confidenceOf = (t) => (t <= -2 ? 'solid' : 'likely');

// Every group of `items` ({t, r}) by one grouping, keys with no record dropped.
function groupsOf(items, dim) {
  const keyOf = GROUPINGS[dim].key;
  const groups = new Map();
  const known = [];
  for (const it of items) {
    const keys = [].concat(keyOf(it.t)).filter((k) => !UNKNOWN.has(k));
    if (!keys.length) continue;
    known.push(it);
    for (const k of keys) (groups.get(k) ?? groups.set(k, []).get(k)).push(it);
  }
  return { groups, known };
}

// The costliest group in `items`: avg R below the rest of the same grouping,
// below zero, and at least 1 standard error below. Cost = R lost against the rest.
function worstGroup(items, minN) {
  let best = null;
  for (const dim of LEAK_DIMS) {
    const { groups, known } = groupsOf(items, dim);
    if (groups.size < 2) continue;
    for (const [key, members] of groups) {
      if (members.length < minN) continue;
      const inGroup = new Set(members);
      const rs = members.map((m) => m.r);
      const rest = known.filter((m) => !inGroup.has(m)).map((m) => m.r);
      if (rest.length < 2) continue;
      const avgR = mean(rs);
      const restAvgR = mean(rest);
      const t = welchT(rs, rest);
      if (!(avgR < 0) || t > -1) continue;
      const costR = (restAvgR - avgR) * rs.length;
      if (!best || costR > best.costR) {
        best = { dim, label: GROUPINGS[dim].label, key, n: rs.length, avgR, restAvgR, t, costR, totalR: rs.reduce((s, x) => s + x, 0), members };
      }
    }
  }
  return best;
}

const publicLeak = ({ members, ...leak }) => ({ ...leak, confidence: confidenceOf(leak.t), ids: members.map((m) => m.t.id) });

export function findLeaks(trades, { now = Date.now() } = {}) {
  const items = (trades ?? [])
    .filter((t) => t?.status === 'closed')
    .map((t) => ({ t, r: statR(t) }))
    .filter((it) => it.r != null);
  const leaks = [];
  let pool = items;
  while (leaks.length < MAX_LEAKS) {
    const g = worstGroup(pool, LEAK_MIN);
    if (!g) break;
    leaks.push(publicLeak(g));
    const gone = new Set(g.members);
    pool = pool.filter((m) => !gone.has(m));
  }
  // New in the last 30 days: losing now, but not losing before (or not traded).
  const since = now - FRESH_DAYS * 86_400_000;
  const recent = items.filter((it) => Number(it.t.closedAt) >= since);
  const older = items.filter((it) => !(Number(it.t.closedAt) >= since));
  const fresh = [];
  for (const dim of LEAK_DIMS) {
    const { groups } = groupsOf(recent, dim);
    const { groups: before } = groupsOf(older, dim);
    for (const [key, members] of groups) {
      if (members.length < FRESH_MIN) continue;
      const avgR = mean(members.map((m) => m.r));
      const prev = before.get(key);
      const prevAvgR = prev?.length ? mean(prev.map((m) => m.r)) : null;
      if (avgR < 0 && (prevAvgR == null || prevAvgR >= 0)) {
        fresh.push({ dim, label: GROUPINGS[dim].label, key, n: members.length, avgR, prevAvgR, prevN: prev?.length ?? 0 });
      }
    }
  }
  fresh.sort((a, b) => a.avgR * a.n - b.avgR * b.n);
  return { leaks, fresh: fresh.slice(0, 3), count: items.length, outliers: rOutliers(trades) };
}

// The first SOLID leak a would-be trade falls in, or null. probe: the trade as
// it would be booked ({symbol, side, source, openedAt, context}).
export function leakMatching(leaks, probe) {
  return (leaks ?? []).find((l) => l.confidence === 'solid' && [].concat(GROUPINGS[l.dim].key(probe)).includes(l.key)) ?? null;
}

const r2 = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;
export const leakLine = (l) => `${l.label} ${l.key}: ${l.n} trades averaging ${r2(l.avgR)} against ${r2(l.restAvgR)} for the rest`;

// Plain text for the MCP server and anything else that reads words.
export function leaksText({ leaks, fresh, count, outliers = 0 }) {
  if (count < LEAK_MIN) return `Only ${count} closed trades with a stop; the leak finder needs groups of ${LEAK_MIN}.`;
  const lines = leaks.length
    ? leaks.map((l, i) => `${i + 1}. ${l.label} = ${l.key}: ${l.n} trades, average ${r2(l.avgR)} against ${r2(l.restAvgR)} for the rest`
      + ` (${l.confidence}, t ${l.t.toFixed(1)}), ${l.costR.toFixed(1)}R behind the rest in total.`)
    : ['No group of 20 or more trades does clearly worse than the rest.'];
  for (const f of fresh) {
    lines.push(`New in the last ${FRESH_DAYS} days: ${f.label} = ${f.key}, ${f.n} trades averaging ${r2(f.avgR)}`
      + (f.prevAvgR == null ? ' (not traded before).' : ` (before: ${r2(f.prevAvgR)} over ${f.prevN}).`));
  }
  if (outliers) lines.push(`${outliers} trade${outliers === 1 ? '' : 's'} with a result beyond ±${R_MAX}R (a stop recorded almost at the entry) left out.`);
  lines.push('Many groups are compared, so a "likely" leak can be chance; "solid" ones are worth acting on.');
  return lines.join('\n');
}
