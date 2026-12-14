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
export function replayExit(trade, bars, stop, target, maxBars = 500) {
  const entry = Number(trade.entry);
  const first = Math.abs(entry - Number(trade.context?.initialSl ?? trade.sl));
  if (!(first > 0)) return null;
  const dir = trade.side === 'SELL' ? -1 : 1;
  const risk = first * stop;
  const sl = entry - dir * risk;
  const tp = entry + dir * risk * target;
  const from = Math.floor(Number(trade.openedAt) / 1000);
  const path = bars.filter((b) => b.time >= from).slice(0, maxBars);
  if (!path.length) return null;
  for (const b of path) {
    if (dir > 0 ? b.low <= sl : b.high >= sl) return ((Math.min(b.open, sl) - entry) * dir) / risk;
    if (dir > 0 ? b.high >= tp : b.low <= tp) return target;
  }
  return ((path[path.length - 1].close - entry) * dir) / risk; // still open: marked at the last close
}

// Average R per cell over the trades that have bars. barsBySymbol: { symbol: candles }.
export function whatIfGrid(trades, barsBySymbol, { stops = WHATIF_STOPS, targets = WHATIF_TARGETS } = {}) {
  const usable = trades.filter((t) => t.status === 'closed' && barsBySymbol[t.symbol]?.length);
  const cells = [];
  for (const stop of stops) {
    for (const target of targets) {
      const rs = usable.map((t) => replayExit(t, barsBySymbol[t.symbol], stop, target)).filter((r) => r != null);
      cells.push({ stop, target, n: rs.length, avgR: rs.length ? +(rs.reduce((a, r) => a + r, 0) / rs.length).toFixed(3) : null });
    }
  }
  return { stops, targets, cells, trades: usable.length };
}
