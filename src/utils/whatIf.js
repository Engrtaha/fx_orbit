// ── What-if exits ────────────────────────────────────────────────────────────
// Replays real closed trades with other stops and targets: each variant keeps
// the trade's entry and side, sets the stop at `stop` times the first stop's
// distance and the target at `target` R, and walks the bars that followed.
// Results are in the variant's own R (risk per trade held constant), so a wider
// stop is not flattered by a bigger position. The stop is assumed first when a
// bar reaches both levels, as in the backtest.

export const WHATIF_STOPS = [0.5, 0.75, 1, 1.5, 2];
export const WHATIF_TARGETS = [1, 1.5, 2, 3, 4];

// One trade, one variant. `bars` are candles (time in seconds) from the trade's
// open onward. Returns R, or null when no bar after the entry exists.
// First bar at or after `sec` (bars sorted by time), by binary search: a scan
// of 60,000 bars per trade and cell froze the page (300 trades x 25 cells).
export function firstBarAt(bars, sec) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].time < sec) lo = m + 1; else hi = m; }
  return lo;
}

export function replayExit(trade, bars, stop, target, maxBars = 500, start = null) {
  const entry = Number(trade.entry);
  const first = Math.abs(entry - Number(trade.context?.initialSl ?? trade.sl));
  if (!(first > 0)) return null;
  const dir = trade.side === 'SELL' ? -1 : 1;
  const risk = first * stop;
  const sl = entry - dir * risk;
  const tp = entry + dir * risk * target;
  const from = start ?? firstBarAt(bars, Math.floor(Number(trade.openedAt) / 1000));
  const end = Math.min(bars.length, from + maxBars);
  if (from >= end) return null;
  for (let k = from; k < end; k++) {
    const b = bars[k];
    if (dir > 0 ? b.low <= sl : b.high >= sl) return ((Math.min(b.open, sl) - entry) * dir) / risk;
    if (dir > 0 ? b.high >= tp : b.low <= tp) return target;
  }
  return ((bars[end - 1].close - entry) * dir) / risk; // still open: marked at the last close
}

// Average R per cell over the trades that have bars. barsBySymbol: { symbol: candles }.
export function whatIfGrid(trades, barsBySymbol, { stops = WHATIF_STOPS, targets = WHATIF_TARGETS } = {}) {
  const usable = trades.filter((t) => t.status === 'closed' && barsBySymbol[t.symbol]?.length);
  // Each trade's first bar, found once for all 25 cells.
  const starts = usable.map((t) => firstBarAt(barsBySymbol[t.symbol], Math.floor(Number(t.openedAt) / 1000)));
  const cells = [];
  for (const stop of stops) {
    for (const target of targets) {
      const rs = usable.map((t, k) => replayExit(t, barsBySymbol[t.symbol], stop, target, 500, starts[k])).filter((r) => r != null);
      cells.push({ stop, target, n: rs.length, avgR: rs.length ? +(rs.reduce((a, r) => a + r, 0) / rs.length).toFixed(3) : null });
    }
  }
  return { stops, targets, cells, trades: usable.length };
}
