// A number typed into a settings form, or null when it is not one. An emptied
// field used to save as 0, which switched the daily loss limit off and set the
// balance to $0. Out-of-range values are clamped; blanks and text are refused.
export function readNumber(value, min, max, { int = false } = {}) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const v = Math.min(max, Math.max(min, n));
  return int ? Math.round(v) : v;
}

// The engine never risks more than this per trade (marketEngine.riskLots).
export const MAX_RISK_PCT = 10;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// A model's number, or null. Number(null) and Number('') are 0, which would
// skip every `?? default`.
export const num = (v) => { const n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
