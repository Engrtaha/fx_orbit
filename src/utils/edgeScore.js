// ── Edge Score ───────────────────────────────────────────────────────────────
// One 0-100 number from six parts, after LuxAlgo/trade-journal's open Edge
// Score v2 (MIT): win rate, profit factor, average win vs loss, drawdown,
// recovery and consistency, each scored 0-100 against a "full marks" point and
// combined with fixed weights. The weights are opinion, not statistics: the
// verdicts under "What works" are the test of whether results beat chance.

export const EDGE_MIN = 5;   // fewer closed trades: the score is withheld
export const EDGE_PARTS = [
  { key: 'winRate', label: 'Win rate', weight: 15, full: 'full marks at 60%' },
  { key: 'profitFactor', label: 'Profit factor', weight: 25, full: 'full marks at 3.0' },
  { key: 'winLoss', label: 'Avg win ÷ avg loss', weight: 20, full: 'full marks at 2.5' },
  { key: 'drawdown', label: 'Drawdown', weight: 15, full: 'full marks at 0%, none at 25% or more' },
  { key: 'recovery', label: 'Recovery', weight: 10, full: 'full marks when net P&L is 3× the deepest drawdown' },
  { key: 'consistency', label: 'Consistency', weight: 15, full: 'full marks when the best day is ≤15% of all winning days' },
];

const clamp = (v) => Math.max(0, Math.min(100, v));
const dayOf = (ms) => new Date(Number(ms)).toISOString().slice(0, 10);

// trades: closed trades with pnl and closedAt. initialBalance: the account's
// start (0 = unknown, drawdown then scores a neutral 50).
export function edgeScore(trades, { initialBalance = 0 } = {}) {
  const closed = (trades ?? []).filter((t) => t?.status === 'closed' && Number.isFinite(Number(t.pnl)))
    .sort((a, b) => (Number(a.closedAt) || 0) - (Number(b.closedAt) || 0));
  const pnls = closed.map((t) => Number(t.pnl));
  const wins = pnls.filter((p) => p > 0);
  const losses = pnls.filter((p) => p < 0);
  const grossWin = wins.reduce((a, p) => a + p, 0);
  const grossLoss = -losses.reduce((a, p) => a + p, 0);
  const net = grossWin - grossLoss;

  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  let ddBase = 0;
  for (const p of pnls) {
    equity += p;
    peak = Math.max(peak, equity);
    if (peak - equity > maxDd) { maxDd = peak - equity; ddBase = initialBalance + peak; }
  }
  const days = new Map();
  for (const t of closed) days.set(dayOf(t.closedAt), (days.get(dayOf(t.closedAt)) ?? 0) + Number(t.pnl));
  const dayWins = [...days.values()].filter((v) => v > 0);
  const dayWinTotal = dayWins.reduce((a, v) => a + v, 0);

  const winRate = pnls.length ? wins.length / pnls.length : 0;
  const pf = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const ratio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? Infinity : 0;
  const ddPct = initialBalance > 0 && ddBase > 0 ? maxDd / ddBase : null;
  const bestDayShare = dayWinTotal > 0 ? Math.max(...dayWins) / dayWinTotal : null;

  const parts = {
    winRate: { value: winRate, score: clamp((winRate / 0.6) * 100) },
    profitFactor: { value: pf, score: clamp((pf / 3) * 100) },
    winLoss: { value: ratio, score: clamp((ratio / 2.5) * 100) },
    drawdown: { value: ddPct, score: ddPct == null ? 50 : clamp((1 - ddPct / 0.25) * 100) },
    recovery: { value: maxDd > 0 ? net / maxDd : null, score: net <= 0 ? 0 : maxDd > 0 ? clamp((net / maxDd / 3) * 100) : 100 },
    // A single winning day takes it all: 0. At or below 15% of the total: 100.
    consistency: { value: bestDayShare, score: bestDayShare == null ? 0 : clamp(((1 - bestDayShare) / 0.85) * 100) },
  };
  const weights = EDGE_PARTS.reduce((a, p) => a + p.weight, 0);
  const score = EDGE_PARTS.reduce((a, p) => a + parts[p.key].score * p.weight, 0) / weights;
  return {
    n: closed.length,
    score: closed.length >= EDGE_MIN ? +score.toFixed(1) : null,
    parts,
  };
}

export function edgeText(e) {
  if (e.score == null) return `Edge Score withheld: ${e.n} closed trades, it needs ${EDGE_MIN}.`;
  return `Edge Score ${e.score}/100 from ${e.n} closed trades (weights are opinion, not a statistical test): `
    + EDGE_PARTS.map((p) => `${p.label} ${Math.round(e.parts[p.key].score)}`).join(', ') + '.';
}
