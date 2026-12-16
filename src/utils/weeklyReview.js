// ── Weekly review ────────────────────────────────────────────────────────────
// One page about a Monday-to-Sunday week (local time): results, discipline,
// the routine, missed trades, leaks and the day notes. Pure: the caller passes
// the trades, the day journal and the leaks (data/weeklyReview.js does).
// Amounts are written out in full: the text is sent or saved on purpose.

import { tradeR } from './tradeStats.js';
import { localDay } from './dayRecord.js';
import { leakLine } from './leaks.js';

const DAY = 86_400_000;
const HAND = new Set(['Manual', 'News AI']);

// Local Monday 00:00 of the week holding `ms`.
export function weekStart(ms = Date.now()) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

const r2 = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;
const usd = (v) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(2)} USD`;
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const tally = (list) => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);

export function weeklyReview({ trades = [], days = {}, routine = [], leaks = null, weekOf = Date.now() }) {
  const from = weekStart(weekOf);
  // Seven calendar days, safe across a clock change.
  const keys = Array.from({ length: 7 }, (_, i) => localDay(new Date(from).setDate(new Date(from).getDate() + i)));
  const to = new Date(from).setDate(new Date(from).getDate() + 7);
  const closed = trades
    .filter((t) => t?.status === 'closed' && t.source !== 'Replay' && Number(t.closedAt) >= from && Number(t.closedAt) < to)
    .sort((a, b) => a.closedAt - b.closedAt);
  const sections = [];

  const rs = closed.map(tradeR).filter((r) => r != null);
  const net = closed.reduce((a, t) => a + (Number(t.pnl) || 0), 0);
  const wins = closed.filter((t) => Number(t.pnl) > 0).length;
  const results = closed.length
    ? [
      `${closed.length} trades closed, ${wins} won (${pct(wins, closed.length)}), net ${usd(net)}`
        + (rs.length ? `, ${r2(rs.reduce((a, r) => a + r, 0))} in total, ${r2(rs.reduce((a, r) => a + r, 0) / rs.length)} per trade` : '') + '.',
    ]
    : ['No trades closed this week.'];
  if (closed.length) {
    const best = closed.reduce((a, t) => (Number(t.pnl) > Number(a.pnl) ? t : a));
    const worst = closed.reduce((a, t) => (Number(t.pnl) < Number(a.pnl) ? t : a));
    results.push(`Best: ${best.side} ${best.symbol} ${usd(Number(best.pnl))}. Worst: ${worst.side} ${worst.symbol} ${usd(Number(worst.pnl))}.`);
    results.push(`By source: ${tally(closed.map((t) => t.source || 'Unknown')).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
  }
  sections.push({ title: 'Results', lines: results });

  const hand = closed.filter((t) => HAND.has(t.source));
  if (hand.length) {
    const reviewed = hand.filter((t) => t.journal);
    const broke = reviewed.filter((t) => t.journal.rulesFollowed === false).length;
    const mistakes = tally(reviewed.flatMap((t) => t.journal.mistakes ?? [])).slice(0, 3);
    const feelings = tally(reviewed.map((t) => t.journal.emotion).filter(Boolean)).slice(0, 3);
    sections.push({
      title: 'Discipline',
      lines: [
        `${hand.length} trades placed by hand, ${reviewed.length} reviewed, ${broke} broke a rule.`,
        ...(mistakes.length ? [`Mistakes: ${mistakes.map(([k, n]) => `${k} (${n})`).join(', ')}.`] : []),
        ...(feelings.length ? [`Feelings: ${feelings.map(([k, n]) => `${k} (${n})`).join(', ')}.`] : []),
      ],
    });
  }

  const week = keys.map((k) => [k, days[k]]).filter(([, d]) => d);
  if (week.length) {
    const planned = week.filter(([, d]) => String(d.plan ?? '').trim()).length;
    const complete = routine.length ? week.filter(([, d]) => routine.every((i) => d.checks?.[i])).length : 0;
    const missed = week.flatMap(([, d]) => d.missed ?? []);
    const missedR = missed.filter((m) => Number.isFinite(m.r));
    sections.push({
      title: 'Routine and missed trades',
      lines: [
        `${week.length} days journaled, ${planned} with a plan, ${complete} with the whole routine done.`,
        missed.length
          ? `${missed.length} missed trade${missed.length === 1 ? '' : 's'}${missedR.length ? `, worth ${r2(missedR.reduce((a, m) => a + m.r, 0))} by your own estimate` : ''}: `
            + missed.slice(0, 5).map((m) => `${m.side === 'SELL' ? 'sell' : 'buy'} ${m.symbol}${m.note ? ` (${m.note})` : ''}`).join('; ') + '.'
          : 'No missed trades recorded.',
      ],
    });
    const notes = week.filter(([, d]) => String(d.notes ?? '').trim());
    if (notes.length) {
      sections.push({
        title: 'Day notes',
        lines: notes.map(([k, d]) => `${k}: ${String(d.notes).trim().replace(/\s+/g, ' ').slice(0, 200)}`),
      });
    }
  }

  if (leaks) {
    const lines = leaks.leaks.map((l) => `${l.confidence === 'solid' ? 'Solid' : 'Likely'} leak: ${leakLine(l)}.`);
    for (const f of leaks.fresh) lines.push(`New in the last 30 days: ${f.label} ${f.key}, ${f.n} trades at ${r2(f.avgR)}.`);
    if (lines.length) sections.push({ title: 'Leaks (all trades)', lines });
  }

  const end = new Date(to - DAY);
  return {
    from, to, keys,
    title: `FX Orbit weekly review: ${keys[0]} to ${localDay(end.getTime())}`,
    sections,
  };
}

export const reviewText = (rev) => [rev.title, ...rev.sections.flatMap((s) => ['', s.title.toUpperCase(), ...s.lines.map((l) => `- ${l}`)]),
  '', 'Paper trading. Numbers only, not financial advice.'].join('\n');

export const reviewMarkdown = (rev) => [`# ${rev.title}`, ...rev.sections.flatMap((s) => ['', `## ${s.title}`, '', ...s.lines.map((l) => `- ${l}`)]),
  '', '_Paper trading. Numbers only, not financial advice._', ''].join('\n');
