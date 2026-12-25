// ── What works: closed trades grouped by why they were taken ────────────────
// Reads the entry context every trade carries (engine.entryContext + the
// caller's own fields), so the History page can compare sessions, setups, AI vs
// engine signals and trades with or against the news on the same footing: R,
// the result measured in units of the trade's own risk.

// Result in R: exit distance over stop distance, plus the overnight swap in R
// (engine.closeTrade), as the backtest counts it. null when the stop is missing.
export function tradeR(t) {
  // Against the first stop: a trailing stop moves sl toward (or past) entry.
  const risk = Math.abs(Number(t.entry) - Number(t.context?.initialSl ?? t.sl));
  if (!(risk > 0) || !Number.isFinite(Number(t.exit))) return null;
  const dir = t.side === 'SELL' ? -1 : 1;
  return ((Number(t.exit) - Number(t.entry)) * dir) / risk + (Number(t.context?.swapR) || 0);
}

// A stop recorded a hair from the entry (moved to breakeven and saved as the
// first stop, or an import without the real one) makes R explode: one such
// trade outweighs hundreds. Statistics leave out results beyond ±R_MAX; the
// trade's own R (detail, export) is still shown as it is.
export const R_MAX = 20;
export function statR(t) {
  if (t?.context?.suspect) return null; // engine.exitSuspect: not a result the market gave
  const r = tradeR(t);
  return r != null && Number.isFinite(r) && Math.abs(r) <= R_MAX ? r : null;
}
// Closed trades left out of the R statistics for an unbelievable R.
export const rOutliers = (trades) => (trades ?? []).filter((t) => t?.status === 'closed' && !t.context?.suspect && tradeR(t) != null && statR(t) == null).length;

const NOT_RECORDED = 'Not recorded';
const NOT_TAGGED = 'Not journaled';
// A |bias| below this is too faint to call a direction.
export const NEWS_BIAS_MIN = 0.15;

export const GROUPINGS = {
  source: { label: 'Source', key: (t) => t.source || 'Unknown' },
  setup: { label: 'Setup', key: (t) => t.context?.setup ?? NOT_RECORDED },
  origin: {
    label: 'AI vs engine',
    key: (t) => {
      const o = t.context?.origin;
      if (o === 'ai') return 'AI model';
      if (o === 'engine') return 'Built-in engine';
      return t.context ? 'Not a signal' : NOT_RECORDED;
    },
  },
  session: {
    label: 'Session',
    key: (t) => {
      if (!t.context) return NOT_RECORDED;
      return t.context.sessions?.length ? t.context.sessions.join(' + ') : 'Off-session';
    },
  },
  news: {
    label: 'News alignment',
    key: (t) => {
      const b = t.context?.newsBias;
      if (b == null) return NOT_RECORDED;
      if (Math.abs(b) < NEWS_BIAS_MIN) return 'No clear news';
      return Math.sign(b) === (t.side === 'SELL' ? -1 : 1) ? 'With the news' : 'Against the news';
    },
  },
  // X and Reddit posts read the same way (newsWatch.socialBias), kept apart
  // so the History page can say whether chatter ever helped.
  social: {
    label: 'Social alignment (X, Reddit)',
    key: (t) => {
      const b = t.context?.socialBias;
      if (b == null) return NOT_RECORDED;
      if (Math.abs(b) < NEWS_BIAS_MIN) return 'No clear chatter';
      return Math.sign(b) === (t.side === 'SELL' ? -1 : 1) ? 'With the chatter' : 'Against the chatter';
    },
  },
  // The candle pattern the last closed 15m bar completed (utils/candlePatterns.js).
  pattern: {
    label: 'Candle pattern (15m)',
    key: (t) => (t.context && 'pattern' in t.context ? t.context.pattern ?? 'No pattern' : NOT_RECORDED),
  },
  symbol: { label: 'Instrument', key: (t) => t.symbol },
  side: { label: 'Side', key: (t) => (t.side === 'SELL' ? 'Sell' : 'Buy') },
  // The trader's own review (TradeDetail → Journal). A trade with two tags
  // counts in both groups.
  tag: { label: 'Tag', key: (t) => (t.journal?.tags?.length ? t.journal.tags : NOT_TAGGED) },
  mistake: { label: 'Mistake', key: (t) => (t.journal ? (t.journal.mistakes?.length ? t.journal.mistakes : 'No mistake') : NOT_TAGGED) },
  emotion: { label: 'Emotion', key: (t) => t.journal?.emotion ?? NOT_TAGGED },
  rules: {
    label: 'Rules followed',
    key: (t) => (t.journal?.rulesFollowed === true ? 'Followed the plan' : t.journal?.rulesFollowed === false ? 'Broke a rule' : NOT_TAGGED),
  },
  weekday: {
    label: 'Day opened (UTC)',
    key: (t) => (Number(t.openedAt) > 0 ? DAYS[new Date(Number(t.openedAt)).getUTCDay()] : NOT_RECORDED),
  },
  hour: {
    label: 'Hour opened (UTC)',
    key: (t) => {
      if (!(Number(t.openedAt) > 0)) return NOT_RECORDED;
      const h = new Date(Number(t.openedAt)).getUTCHours();
      return `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;
    },
  },
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Whether results in R say anything yet. 'losing' or 'winning' needs VERDICT_MIN
// trades and an average at least 1.64 standard errors from zero (about 5% chance
// of a fair coin looking that good or bad); anything else is 'few' or 'unclear'.
export const VERDICT_MIN = 30;
export function verdictOf(rs) {
  const n = rs.length;
  const avgR = n ? rs.reduce((a, r) => a + r, 0) / n : 0;
  const se = n > 1 ? Math.sqrt(rs.reduce((a, r) => a + (r - avgR) ** 2, 0) / (n - 1) / n) : 0;
  const verdict = n < VERDICT_MIN ? 'few' : avgR + 1.64 * se < 0 ? 'losing' : avgR - 1.64 * se > 0 ? 'winning' : 'unclear';
  return { n, avgR, se, verdict };
}

// A trade you placed yourself that has no review yet. Trades opened by a signal
// or a strategy are judged by their numbers, not by what you felt.
const HAND_PLACED = new Set(['Manual', 'News AI', 'MT5 Import', 'File Import']);
export const needsReview = (t) => t.status === 'closed' && HAND_PLACED.has(t.source) && !t.journal;

export function breakdown(trades, grouping = 'source') {
  const keyOf = (GROUPINGS[grouping] ?? GROUPINGS.source).key;
  const groups = new Map();
  for (const t of trades ?? []) {
    if (t?.status !== 'closed') continue;
    const r = statR(t);
    for (const k of [].concat(keyOf(t))) {
      const g = groups.get(k) ?? { key: k, count: 0, wins: 0, pnl: 0, rs: [] };
      g.count += 1;
      if (Number(t.pnl) > 0) g.wins += 1;
      g.pnl += Number(t.pnl) || 0;
      if (r != null) g.rs.push(r);
      groups.set(k, g);
    }
  }
  return [...groups.values()]
    .map((g) => ({
      key: g.key,
      count: g.count,
      winRate: g.count ? g.wins / g.count : 0,
      pnl: +g.pnl.toFixed(2),
      avgPnl: g.count ? +(g.pnl / g.count).toFixed(2) : 0,
      avgR: g.rs.length ? +verdictOf(g.rs).avgR.toFixed(2) : null,
      se: +verdictOf(g.rs).se.toFixed(2),
      verdict: verdictOf(g.rs).verdict,
    }))
    .sort((a, b) => b.count - a.count);
}

// Journal numbers for the closed book, all in R: expectancy (average R per
// trade), the win rate needed to break even at the R the wins and losses really
// made, and the longest run of losses — the streak an account must survive.
export function journalStats(trades) {
  const closed = (trades ?? []).filter((t) => t?.status === 'closed').sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0));
  const rs = closed.map(statR).filter((r) => r != null);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r <= 0);
  const avgWinR = wins.length ? wins.reduce((a, r) => a + r, 0) / wins.length : 0;
  const avgLossR = losses.length ? -losses.reduce((a, r) => a + r, 0) / losses.length : 0;
  let streak = 0;
  let longestLosing = 0;
  for (const t of closed) {
    streak = Number(t.pnl) > 0 ? 0 : streak + 1;
    longestLosing = Math.max(longestLosing, streak);
  }
  const mfe = closed.map((t) => t.context?.mfeR).filter(Number.isFinite);
  return {
    count: rs.length,
    winRate: rs.length ? wins.length / rs.length : 0,
    expectancyR: rs.length ? +(rs.reduce((a, r) => a + r, 0) / rs.length).toFixed(2) : 0,
    avgWinR: +avgWinR.toFixed(2),
    avgLossR: +avgLossR.toFixed(2),
    breakevenWinRate: avgWinR + avgLossR > 0 ? +(avgLossR / (avgWinR + avgLossR)).toFixed(3) : null,
    longestLosing,
    avgMfeR: mfe.length ? +(mfe.reduce((a, r) => a + r, 0) / mfe.length).toFixed(2) : null,
  };
}

// Running total and its drawdown from the running peak, for an equity chart:
// [{ t, v, dd }] from [{ t, r }] in time order. dd is <= 0.
export function equitySeries(steps) {
  let v = 0;
  let peak = 0;
  return steps.map(({ t, r }) => {
    v += r;
    peak = Math.max(peak, v);
    return { t, v: +v.toFixed(3), dd: +(v - peak).toFixed(3) };
  });
}

// At most `max` points, always keeping the last one and the deepest drawdown,
// so a stored backtest curve stays small without hiding its worst moment.
export function sampleSeries(points, max = 160) {
  if (points.length <= max) return points;
  const keep = new Set([points.length - 1]);
  let worst = 0;
  points.forEach((p, i) => { if (p.dd < points[worst].dd) worst = i; });
  keep.add(worst);
  for (let k = 0; k < max - 2; k++) keep.add(Math.round((k * (points.length - 1)) / (max - 3)));
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}

// Counts of results per R bucket (from, to] of width `step`, clamped to
// [lo, hi] so one outlier does not flatten the rest: [{ from, to, count }].
// Right-closed, so a flat 0R exit sits with the losses, as the win rate counts it.
export function rBuckets(rs, { step = 0.5, lo = -2, hi = 5 } = {}) {
  const n = Math.round((hi - lo) / step);
  const out = Array.from({ length: n }, (_, i) => ({ from: +(lo + i * step).toFixed(2), to: +(lo + (i + 1) * step).toFixed(2), count: 0 }));
  for (const r of rs) {
    if (!Number.isFinite(r)) continue;
    const i = Math.min(n - 1, Math.max(0, Math.ceil((r - lo) / step - 1e-9) - 1));
    out[i].count += 1;
  }
  return out;
}

// Several books' backtest trades run side by side, each risking 1R a trade:
// streams = [{ id, title, trades: [{ time, exitTime, R }] }]. The combined
// equity (by exit time), its drawdown against the books' own, how many
// positions were open at once, and how alike the books' monthly results were
// (Pearson correlation; near 1 means one bet placed several times).
// Live trading holds one open trade per instrument, so a book whose entry
// lands while another book's trade on the same symbol is open is skipped
// (`skippedSameSymbol`), as it would be live.
export function portfolioStats(streams) {
  const busy = new Map(); // symbol -> exit time of the trade holding it
  let skippedSameSymbol = 0;
  const all = streams
    .flatMap((s) => s.trades.map((t) => ({ ...t, book: s.id, symbol: s.symbol })))
    .sort((a, b) => a.time - b.time)
    .filter((t) => {
      if (!t.symbol) return true;
      if (t.time < (busy.get(t.symbol) ?? -Infinity)) { skippedSameSymbol += 1; return false; }
      busy.set(t.symbol, t.exitTime ?? t.time);
      return true;
    });
  const byExit = [...all].sort((a, b) => (a.exitTime ?? a.time) - (b.exitTime ?? b.time));
  const curve = equitySeries(byExit.map((t) => ({ t: t.exitTime ?? t.time, r: t.R })));
  const maxDd = (pts) => -Math.min(0, ...pts.map((p) => p.dd));
  const events = all.flatMap((t) => [[t.time, 1], [t.exitTime ?? t.time, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let open = 0;
  let maxOpen = 0;
  for (const [, d] of events) { open += d; maxOpen = Math.max(maxOpen, open); }
  const month = (t) => new Date(t * 1000).toISOString().slice(0, 7);
  const monthly = streams.map((s) => {
    const m = new Map();
    for (const t of s.trades) m.set(month(t.time), (m.get(month(t.time)) ?? 0) + t.R);
    return m;
  });
  const pairs = [];
  for (let a = 0; a < streams.length; a++) {
    for (let b = a + 1; b < streams.length; b++) {
      const keys = [...monthly[a].keys()].filter((k) => monthly[b].has(k));
      if (keys.length < 6) continue; // too few shared months to say
      const x = keys.map((k) => monthly[a].get(k));
      const y = keys.map((k) => monthly[b].get(k));
      const mx = x.reduce((p, v) => p + v, 0) / x.length;
      const my = y.reduce((p, v) => p + v, 0) / y.length;
      let sxy = 0; let sxx = 0; let syy = 0;
      x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; syy += (y[i] - my) ** 2; });
      if (sxx > 0 && syy > 0) pairs.push({ a: streams[a].title, b: streams[b].title, months: keys.length, r: +(sxy / Math.sqrt(sxx * syy)).toFixed(2) });
    }
  }
  return {
    books: streams.length,
    count: all.length,
    totalR: curve.length ? curve[curve.length - 1].v : 0,
    avgR: all.length ? +(all.reduce((p, t) => p + t.R, 0) / all.length).toFixed(3) : 0,
    maxDrawdownR: +maxDd(curve).toFixed(2),
    worstSingleDrawdownR: +Math.max(0, ...streams.map((s) => maxDd(equitySeries([...s.trades].sort((p, q) => (p.exitTime ?? p.time) - (q.exitTime ?? q.time)).map((t) => ({ t: t.exitTime ?? t.time, r: t.R })))))).toFixed(2),
    maxOpen,
    skippedSameSymbol,
    correlations: pairs,
    curve: sampleSeries(curve),
  };
}
