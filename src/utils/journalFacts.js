// ── Ask your journal ─────────────────────────────────────────────────────────
// The numbers are worked out here, from the closed trades, with the same R and
// verdicts as the History page; the AI model only reads them and answers in
// words. It is told to use nothing else, so a question the numbers cannot
// answer gets "the journal does not show that", not a guess.

import { GROUPINGS, breakdown, journalStats, tradeR, verdictOf } from './tradeStats.js';

const FACT_GROUPS = ['source', 'symbol', 'side', 'session', 'weekday', 'hour', 'setup', 'origin', 'news', 'mistake', 'emotion', 'rules', 'tag'];
const PER_GROUP = 10;
const RECENT = 12;
const WORDS = { few: 'too few to judge', unclear: 'unclear', winning: 'winning', losing: 'losing' };

const r2 = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;
const margin = (se) => (se > 0 ? ` ±${(1.64 * se).toFixed(2)}` : '');

export function journalFacts(trades) {
  const closed = (trades ?? []).filter((t) => t?.status === 'closed');
  if (!closed.length) return '';
  const rs = closed.map(tradeR).filter((r) => r != null);
  const v = verdictOf(rs);
  const j = journalStats(closed);
  const pnl = closed.reduce((a, t) => a + (Number(t.pnl) || 0), 0);
  const lines = [
    `All closed trades together: ${closed.length} trades, ${Math.round(j.winRate * 100)}% won, average result ${r2(v.avgR)}${margin(v.se)} per trade (${WORDS[v.verdict]}).`
    + ` Across all of them, the average winning trade made ${r2(j.avgWinR)} and the average losing trade lost -${j.avgLossR.toFixed(2)}R.`
    + (j.breakevenWinRate != null ? ` Break-even win rate at those sizes ${Math.round(j.breakevenWinRate * 100)}%.` : '')
    + ` Longest losing streak ${j.longestLosing}. Net P&L ${pnl.toFixed(2)} USD.`,
  ];
  for (const g of FACT_GROUPS) {
    const rows = breakdown(closed, g).slice(0, PER_GROUP);
    if (rows.length < 2 && g !== 'source') continue;
    lines.push(`By ${GROUPINGS[g].label}: ${rows.map((x) => `[${x.key}] ${x.count} trades, ${Math.round(x.winRate * 100)}% won, `
      + `${x.avgR == null ? 'result in R unknown' : `average result ${r2(x.avgR)}${margin(x.se)} per trade`} (${WORDS[x.verdict]}), P&L ${x.pnl.toFixed(2)} USD`).join('; ')}.`);
  }
  const recent = [...closed].sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0)).slice(0, RECENT);
  lines.push(`Latest ${recent.length} closed trades, newest first: ${recent.map((t) => {
    const r = tradeR(t);
    const notes = [t.journal?.emotion, ...(t.journal?.mistakes ?? [])].filter(Boolean).join(', ');
    return `${new Date(Number(t.closedAt)).toISOString().slice(0, 16).replace('T', ' ')} UTC ${t.side} ${t.symbol} (${t.source})`
      + ` ${r == null ? '' : r2(r)} P&L ${(Number(t.pnl) || 0).toFixed(2)}${notes ? ` [${notes}]` : ''}`;
  }).join('; ')}.`);
  return lines.join('\n');
}

export const JOURNAL_SYSTEM = [
  'You are a trading coach reading one trader\'s paper-trading journal.',
  'Answer only from the journal numbers given. Quote the numbers you use.',
  'R is the result in units of the risk taken; "±" is a 90% margin of error.',
  'Each group line gives that group\'s own numbers; do not mix them with the totals for all trades.',
  'A group marked "too few to judge" or "unclear" proves nothing yet: say so instead of calling it good or bad.',
  'If the numbers do not answer the question, say the journal does not show that, and say what would need recording.',
  'Never predict prices, never promise results, and give no financial advice. At most 150 words, plain English.',
].join(' ');

export function journalMessages(question, facts) {
  return [
    { role: 'system', content: JOURNAL_SYSTEM },
    { role: 'user', content: `Journal numbers:\n${facts}\n\nQuestion: ${String(question).slice(0, 500)}` },
  ];
}
