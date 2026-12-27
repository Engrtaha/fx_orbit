// ── TradingAgents' research arithmetic on FX Orbit's saved daily bars ────────
// The figures are worked out by TradingAgents' own compute code, copied without
// change into src/vendor/tradingagents (Apache-2.0): returns over windows,
// volatility, drawdown, VaR and expected shortfall, Sharpe, Sortino and Calmar,
// beta and alpha against a benchmark, correlation, a portfolio's risk and
// long-only optimal weights, and indicators over time with their crossings.
// This file only turns saved bars into the series that code reads, and holds
// the two things the original keeps beside it: which benchmark a decision is
// compared with, and how a decision is settled once its sessions have traded.

import { riskOf, relativeOf } from '../src/vendor/tradingagents/compute/risk.js';
import { correlate } from '../src/vendor/tradingagents/compute/correlation.js';
import { portfolioRiskOf } from '../src/vendor/tradingagents/compute/portfolio.js';
import { optimizeOf } from '../src/vendor/tradingagents/compute/optimize.js';
import { indicatorsOf, INDICATOR_NAMES } from '../src/vendor/tradingagents/compute/indicators.js';

export { INDICATOR_NAMES };

// Saved daily bars are stamped at the session's open (22:00 or 23:00 UTC the
// evening before; midnight for coins), so the session's date is 12 hours on.
export const sessionDate = (sec) => new Date((sec + 43200) * 1000).toISOString().slice(0, 10);

// Daily bars → the series the compute code reads. Coins trade on Saturdays, so
// their year has 365 sessions; everything else 252 (the original's own rule).
export function seriesOf(symbol, bars) {
  const saturdays = bars.filter((b) => new Date((b.time + 43200) * 1000).getUTCDay() === 6).length;
  return { label: symbol, dates: bars.map((b) => sessionDate(b.time)), values: bars.map((b) => b.close), perYear: saturdays > bars.length / 14 ? 365 : 252 };
}
const barsOf = (bars) => ({ dates: bars.map((b) => sessionDate(b.time)), highs: bars.map((b) => b.high), lows: bars.map((b) => b.low), closes: bars.map((b) => b.close) });

// What a decision is compared with (the original: SPY for a US stock). Here: an
// index against US500, a coin against Bitcoin, and currencies, metals, US500 and
// Bitcoin against nothing: their alpha is their own return.
export function benchmarkOf(symbol, group = null) {
  const s = String(symbol).toUpperCase();
  if (group === 'Index' || /^(US100|US30|US2000|GER40|UK100|JP225|FRA40|EU50|AUS200|HK50)$/.test(s)) return s === 'US500' ? null : 'US500';
  if (group === 'Crypto' || /^(ETH|SOL|XRP|DOGE|ADA|BNB|LTC|AVAX|LINK|DOT)\/USD$/.test(s)) return s === 'BTC/USD' ? null : 'BTC/USD';
  return null;
}

// The bars of the last `days` calendar days (a year by default, as the original reads).
const since = (bars, days) => (days ? bars.filter((b) => b.time >= bars.at(-1).time - days * 86400) : bars);

// read(symbol) → saved daily bars, oldest first, or null.
export function createQuant(read) {
  const series = (symbol, days) => {
    const bars = read(symbol);
    if (!bars || bars.length < 3) throw new Error(`No saved daily bars for ${symbol} (history_coverage lists what is saved).`);
    return seriesOf(symbol, since(bars, days));
  };
  const checked = (out) => { if (out?.error) throw new Error(out.error); return out; };
  return {
    // One instrument: returns, volatility, drawdown, tail risk; with a benchmark also beta, alpha and correlation.
    returnsRisk({ symbol, benchmark = benchmarkOf(symbol), days = 365, riskFreePct = 0 }) {
      const s = series(symbol, days);
      const out = { risk: checked(riskOf(s, riskFreePct)), sessions_per_year: s.perYear };
      if (benchmark) {
        const rel = relativeOf(s, series(benchmark, days), riskFreePct);
        out.relative = rel.error ? { benchmark, error: rel.error } : rel;
      }
      return out;
    },
    correlation({ symbols, days = 365, of = 'returns' }) {
      return checked(correlate(symbols.map((s) => series(s, days)), of === 'levels' ? 'levels' : 'returns'));
    },
    portfolioRisk({ holdings, benchmark = null, days = 365, riskFreePct = 0 }) {
      return checked(portfolioRiskOf(holdings.map((h) => ({ series: series(h.symbol, days), weight: Number(h.weight) })), { benchmark: benchmark ? series(benchmark, days) : undefined, riskFreePct }));
    },
    async optimize({ symbols, method = 'min_variance', maxWeight, days = 365, riskFreePct = 0, frontierPoints = 0 }) {
      return checked(await optimizeOf(symbols.map((s) => series(s, days)), { method, maxWeight, riskFreePct, frontierPoints }));
    },
    // Indicators over time: each line's latest value, its path over the last `window` sessions and the dates of its crossings.
    indicators({ symbol, names = ['sma', 'rsi', 'macd'], days = 365, window = 60 }) {
      const bars = read(symbol);
      if (!bars || bars.length < 30) throw new Error(`No saved daily bars for ${symbol}.`);
      const b = barsOf(since(bars, days));
      const { results } = indicatorsOf(b, names.map((n) => (typeof n === 'string' ? { name: n } : n)), Math.max(0, b.closes.length - window));
      return { symbol, from: b.dates[0], to: b.dates.at(-1), sessions: b.closes.length, window, indicators: results };
    },
  };
}

// ── Settling a decision (TradingAgents' settlement: an observation of the first
// sessions after it, not a verdict on its horizon) ───────────────────────────
// The entry is the first session close after the decision was made, the exit the
// close `sessions` later; the benchmark moves over the same sessions.
// bars, bench: saved daily bars, oldest first. → { state: 'immature' } until the
// sessions have traded, else the returns as fractions.
export const OBSERVATION_SESSIONS = 5;
const DAY = 86400;
export function settle(decidedAtSec, bars, bench = null, sessions = OBSERVATION_SESSIONS, nowSec = Date.now() / 1000) {
  // A bar is closed a day after its open stamp (the weekend's stamps are a day apart too).
  const after = (bars ?? []).filter((b) => b.time + DAY > decidedAtSec && b.time + DAY <= nowSec);
  if (after.length < sessions + 1) return { state: 'immature' };
  const entry = after[0]; const exit = after[sessions];
  const raw = exit.close / entry.close - 1;
  let benchmark = 0;
  if (bench) {
    const at = new Map(bench.map((b) => [sessionDate(b.time), b.close]));
    const a = at.get(sessionDate(entry.time)); const z = at.get(sessionDate(exit.time));
    if (!(a > 0) || !(z > 0)) return { state: 'gap' };
    benchmark = z / a - 1;
  }
  return { state: 'settled', sessions, entry: { date: sessionDate(entry.time), close: entry.close }, exit: { date: sessionDate(exit.time), close: exit.close }, raw, benchmark, alpha: raw - benchmark };
}

// The original's five tiers and what each claims (Hold claims no direction).
export const RATINGS = ['Buy', 'Overweight', 'Hold', 'Underweight', 'Sell'];
export const DIRECTION = { Buy: 1, Overweight: 1, Hold: 0, Underweight: -1, Sell: -1 };
export function ratingIn(text) {
  const m = /rating\W{0,6}(buy|overweight|hold|underweight|sell)\b/i.exec(String(text ?? '')) ?? /^\W*(buy|overweight|hold|underweight|sell)\b/i.exec(String(text ?? ''));
  return m ? RATINGS.find((r) => r.toLowerCase() === m[1].toLowerCase()) : null;
}

// The original's summary (backtest.py): per rating, how many, how often the
// direction was called and the mean alpha; and the same over every directional
// call, with a t statistic the original does not give.
// rows: [{ rating, outcome: { state, alpha } }]
export function scoreboard(rows) {
  const settled = rows.filter((r) => r.outcome?.state === 'settled' && RATINGS.includes(r.rating));
  const mean = (v) => (v.length ? v.reduce((a, x) => a + x, 0) / v.length : null);
  const byRating = RATINGS.map((rating) => {
    const a = settled.filter((r) => r.rating === rating).map((r) => r.outcome.alpha);
    const d = DIRECTION[rating];
    return { rating, n: a.length, hitRate: d && a.length ? a.filter((x) => x * d > 0).length / a.length : null, meanAlpha: mean(a) };
  }).filter((r) => r.n);
  const signed = settled.filter((r) => DIRECTION[r.rating]).map((r) => r.outcome.alpha * DIRECTION[r.rating]);
  const m = mean(signed);
  const sd = signed.length > 1 ? Math.sqrt(signed.reduce((a, x) => a + (x - m) ** 2, 0) / (signed.length - 1)) : 0;
  return {
    settled: settled.length, pending: rows.length - settled.length, byRating,
    directional: { n: signed.length, hitRate: signed.length ? signed.filter((x) => x > 0).length / signed.length : null, meanSigned: m, t: sd > 0 ? (m / sd) * Math.sqrt(signed.length) : null },
  };
}
