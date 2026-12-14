// ── Bar replay: practice trades on past bars ────────────────────────────────
// The trader steps through history one bar at a time and places trades at the
// latest close; each new bar is checked against the open trade with the same
// rules as the backtest (stop first when a bar reaches both levels, a gap
// fills at the open). Replay trades live in this browser only (source
// 'Replay') and never touch the paper account.

export const REPLAY_KEY = 'fxorbit-replay';

// A new practice trade at the close of `bar`, paying the spread like a live fill.
export function openReplayTrade({ side, bar, stopDist, rr, spread = 0 }) {
  if (!(stopDist > 0) || !(rr > 0)) return null;
  const dir = side === 'BUY' ? 1 : -1;
  const entry = bar.close + dir * spread;
  return {
    id: `R-${bar.time.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    side, entry, sl: entry - dir * stopDist, tp: entry + dir * stopDist * rr,
    risk: stopDist, rr, openedAt: bar.time, status: 'open',
  };
}

// The trade after one more bar: closed at the stop (or the gapped open) or the
// target, else unchanged.
export function stepReplayTrade(t, bar) {
  if (!t || t.status !== 'open' || bar.time <= t.openedAt) return t;
  const dir = t.side === 'BUY' ? 1 : -1;
  if (dir > 0 ? bar.low <= t.sl : bar.high >= t.sl) {
    const exit = dir > 0 ? Math.min(bar.open, t.sl) : Math.max(bar.open, t.sl);
    return { ...t, status: 'closed', exit, R: +(((exit - t.entry) * dir) / t.risk).toFixed(3), closedAt: bar.time, reason: 'SL' };
  }
  if (dir > 0 ? bar.high >= t.tp : bar.low <= t.tp) {
    return { ...t, status: 'closed', exit: t.tp, R: +(((t.tp - t.entry) * dir) / t.risk).toFixed(3), closedAt: bar.time, reason: 'TP' };
  }
  return t;
}

// Close by hand at a bar's close.
export function closeReplayTrade(t, bar) {
  if (!t || t.status !== 'open') return t;
  const dir = t.side === 'BUY' ? 1 : -1;
  return { ...t, status: 'closed', exit: bar.close, R: +(((bar.close - t.entry) * dir) / t.risk).toFixed(3), closedAt: bar.time, reason: 'Manual' };
}

export function replayStats(trades) {
  const done = trades.filter((t) => t.status === 'closed');
  const total = done.reduce((a, t) => a + t.R, 0);
  const wins = done.filter((t) => t.R > 0).length;
  return {
    count: done.length,
    winRate: done.length ? wins / done.length : 0,
    avgR: done.length ? +(total / done.length).toFixed(3) : 0,
    totalR: +total.toFixed(2),
  };
}
