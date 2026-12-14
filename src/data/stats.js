// ── Backtest statistics that account for how many variants were tried ───────
// Bailey & López de Prado, "The Deflated Sharpe Ratio" (2014):
// https://www.davidhbailey.com/dhbpapers/deflated-sharpe.pdf
// Every rule, pair, timeframe and filter combination run through the gate is a
// trial; the best of many trials looks good by chance. The deflated Sharpe
// ratio is the probability that a result's true Sharpe is above zero after
// allowing for the number of trials, the sample length and fat tails.

// Standard normal CDF (Abramowitz & Stegun 7.1.26 via erf), |error| < 1.5e-7.
export function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592)
    * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

// Inverse standard normal CDF (Acklam's rational approximation), rel. error < 1.2e-9.
export function normInv(p) {
  if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q
    / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// Per-trade Sharpe ratio (mean R over its spread), skew and kurtosis.
export function sharpeStats(rs) {
  const n = rs.length;
  if (n < 3) return null;
  const mean = rs.reduce((a, r) => a + r, 0) / n;
  const m2 = rs.reduce((a, r) => a + (r - mean) ** 2, 0) / n;
  if (!(m2 > 0)) return null;
  const sd = Math.sqrt(m2);
  const skew = rs.reduce((a, r) => a + ((r - mean) / sd) ** 3, 0) / n;
  const kurt = rs.reduce((a, r) => a + ((r - mean) / sd) ** 4, 0) / n;
  return { n, sr: mean / sd, skew, kurt };
}

const EULER = 0.5772156649015329;

// Probability that the true per-trade Sharpe exceeds `benchmark`, given the
// sample (Probabilistic Sharpe Ratio).
export function probabilisticSharpe({ n, sr, skew, kurt }, benchmark = 0) {
  const denom = Math.sqrt(Math.max(1e-12, 1 - skew * sr + ((kurt - 1) / 4) * sr * sr));
  return normCdf(((sr - benchmark) * Math.sqrt(n - 1)) / denom);
}

// The Sharpe the best of `trials` independent variants reaches by luck alone,
// when each one's true Sharpe is zero (eq. 2 of the paper).
export function expectedMaxSharpe(trials, srVariance) {
  if (!(trials > 1)) return 0;
  return Math.sqrt(srVariance)
    * ((1 - EULER) * normInv(1 - 1 / trials) + EULER * normInv(1 - 1 / (trials * Math.E)));
}

// Deflated Sharpe ratio for one result picked from `trials` variants. Without
// the variance of the trials' Sharpes, the estimator's own variance stands in.
// Returns null for fewer than 3 trades or no spread.
export function deflatedSharpe(rs, trials = 1) {
  const s = sharpeStats(rs);
  if (!s) return null;
  const variance = (1 - s.skew * s.sr + ((s.kurt - 1) / 4) * s.sr * s.sr) / (s.n - 1);
  const benchmark = expectedMaxSharpe(Math.max(1, Math.round(trials)), Math.max(variance, 1e-12));
  return {
    sr: +s.sr.toFixed(4),
    trials: Math.max(1, Math.round(trials)),
    benchmark: +benchmark.toFixed(4),
    psr: +probabilisticSharpe(s, 0).toFixed(4),
    dsr: +probabilisticSharpe(s, benchmark).toFixed(4),
  };
}
