// ── Journal and risk analytics ───────────────────────────────────────────────
// Pure maths behind the History and Dashboard panels: daily P&L for the
// calendar, average R by weekday and hour, pair correlation, currency exposure,
// currency strength through the day and each hour's typical range. All times
// UTC, like the Weekly P&L panel.

import { tradeR } from './tradeStats';
import { barAt } from './overlays';

const FX_GROUPS = new Set(['Major', 'Cross', 'Exotic']);

export const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

// Closed trades' P&L per UTC day of closing: Map('YYYY-MM-DD' -> {pnl, n}).
export function dailyPnl(trades) {
  const out = new Map();
  for (const t of trades ?? []) {
    if (t.status !== 'closed' || !Number.isFinite(Number(t.closedAt))) continue;
    const k = dayKey(Number(t.closedAt));
    const d = out.get(k) ?? { pnl: 0, n: 0 };
    d.pnl += Number(t.pnl) || 0;
    d.n += 1;
    out.set(k, d);
  }
  return out;
}

// The weeks of a UTC month as rows of 7 day keys (Monday first), null outside
// the month. month: 0-11.
export function monthWeeks(year, month) {
  const first = Date.UTC(year, month, 1);
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (new Date(first).getUTCDay() + 6) % 7;
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => dayKey(first + i * 86400e3))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

// Average R of closed trades by the UTC weekday (0 Sunday) and hour they
// opened: grid[day][hour] = {sum, n}. Trades without a stop (no R) are left out.
export function hourWeekdayGrid(trades) {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ sum: 0, n: 0 })));
  for (const t of trades ?? []) {
    if (t.status !== 'closed') continue;
    const r = tradeR(t);
    const at = Number(t.openedAt);
    if (r == null || !Number.isFinite(at)) continue;
    const d = new Date(at);
    const cell = grid[d.getUTCDay()][d.getUTCHours()];
    cell.sum += r;
    cell.n += 1;
  }
  return grid;
}

// Pearson correlation of two equal-length lists, or null if either is flat.
export function pearson(a, b) {
  const n = a.length;
  if (n < 2 || b.length !== n) return null;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : null;
}

// Log returns bar to bar, keyed by the later bar's time.
const returns = (bars) => {
  const m = new Map();
  for (let i = 1; i < bars.length; i++) {
    if (bars[i - 1].close > 0 && bars[i].close > 0) m.set(bars[i].time, Math.log(bars[i].close / bars[i - 1].close));
  }
  return m;
};

// Correlation of every pair of instruments over their last `last` returns,
// joined on bar time. A cell is null with fewer than `minOverlap` shared bars.
// series: [{symbol, bars}].
export function correlationMatrix(series, { last = 120, minOverlap = 30 } = {}) {
  const rets = series.map((s) => {
    const m = returns(s.bars ?? []);
    return new Map([...m].slice(-last));
  });
  const m = series.map((_, i) => series.map((__, j) => {
    if (i === j) return 1;
    const a = [];
    const b = [];
    for (const [t, v] of rets[i]) {
      if (rets[j].has(t)) { a.push(v); b.push(rets[j].get(t)); }
    }
    return a.length >= minOverlap ? pearson(a, b) : null;
  }));
  return { symbols: series.map((s) => s.symbol), m };
}

// Open trades that are close to the same bet: two instruments correlated at
// `min` or more whose positions make the same move (or opposite positions on
// instruments that move against each other).
export function overlappingBets(open, corr, min = 0.7) {
  const idx = new Map(corr.symbols.map((s, i) => [s, i]));
  const out = [];
  for (let a = 0; a < open.length; a++) {
    for (let b = a + 1; b < open.length; b++) {
      const i = idx.get(open[a].symbol);
      const j = idx.get(open[b].symbol);
      const r = i == null || j == null ? null : corr.m[i][j];
      if (r == null || Math.abs(r) < min) continue;
      const same = (open[a].side === open[b].side) === (r > 0);
      if (same) out.push({ a: open[a].symbol, b: open[b].symbol, r });
    }
  }
  return out;
}

// Net exposure per currency across open trades: each trade adds its risk at
// the stop (USD) to the currency it is long and takes it from the one it is
// short. leanOf(symbol, side) -> [[ccy, +1|-1]] (engine.currencyLean);
// riskOf(trade) -> USD lost at the stop.
export function currencyExposure(open, { leanOf, riskOf }) {
  const acc = new Map();
  for (const t of open ?? []) {
    const risk = Number(riskOf(t)) || 0;
    for (const [ccy, dir] of leanOf(t.symbol, t.side)) {
      const e = acc.get(ccy) ?? { ccy, net: 0, long: 0, short: 0 };
      e.net += dir * risk;
      if (dir > 0) e.long += 1; else e.short += 1;
      acc.set(ccy, e);
    }
  }
  return [...acc.values()].sort((x, y) => Math.abs(y.net) - Math.abs(x.net) || x.ccy.localeCompare(y.ccy));
}

// Currency strength through the last `hours` hours: at each hour, every
// currency's average change since the window opened across the FX pairs it is
// in (the Strength meter's sum, drawn over time). pairs: [{base, quote, group,
// bars}] with hourly bars. -> {times, lines: {ccy: [score % | null]}}
export function strengthHistory(pairs, hours = 24) {
  const fx = (pairs ?? []).filter((p) => FX_GROUPS.has(p.group) && p.base && p.quote && p.bars?.length > 1);
  if (!fx.length) return { times: [], lines: {} };
  const end = Math.max(...fx.map((p) => p.bars[p.bars.length - 1].time));
  const times = Array.from({ length: hours + 1 }, (_, k) => end - (hours - k) * 3600);
  const lines = {};
  const counts = {};
  for (const p of fx) {
    const start = barAt(p.bars, times[0]);
    if (!start || !(start.close > 0)) continue;
    times.forEach((t, k) => {
      const b = barAt(p.bars, t);
      if (!b) return;
      const chg = (b.close / start.close - 1) * 100;
      for (const [ccy, sign] of [[p.base, 1], [p.quote, -1]]) {
        lines[ccy] ??= times.map(() => 0);
        counts[ccy] ??= times.map(() => 0);
        lines[ccy][k] += sign * chg;
        counts[ccy][k] += 1;
      }
    });
  }
  for (const ccy of Object.keys(lines)) lines[ccy] = lines[ccy].map((v, k) => (counts[ccy][k] ? v / counts[ccy][k] : null));
  return { times, lines };
}

// Each UTC hour's average bar range in pips, from hourly bars.
export function hourlyVolatility(bars, pip) {
  const out = Array.from({ length: 24 }, () => ({ sum: 0, n: 0 }));
  if (!(pip > 0)) return out.map(() => ({ avg: null, n: 0 }));
  for (const b of bars ?? []) {
    const h = new Date(b.time * 1000).getUTCHours();
    out[h].sum += (b.high - b.low) / pip;
    out[h].n += 1;
  }
  return out.map((c) => ({ avg: c.n ? c.sum / c.n : null, n: c.n }));
}
