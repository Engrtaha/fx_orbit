// Text for the market context under the chart (components/MarketContext.jsx).

export const pct = (v, dp = 1) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(dp)}%`;
export const big = (v) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : String(Math.round(a));
  return `${v < 0 ? '-' : ''}${s}`;
};
export const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function cotText(c) {
  if (!c) return null;
  const side = c.net >= 0 ? 'net long' : 'net short';
  const move = Number.isFinite(c.change) && c.change ? `, ${c.change > 0 ? '+' : ''}${big(c.change)} on the week` : '';
  return `${c.ccy} ${side} ${big(Math.abs(c.net))} (${Math.round(c.longPct * 100)}% long${move})`;
}

// Yearly carry for a buy: what the base currency earns minus what the quote costs.
export function carryOf(symbol, rates) {
  const [b, q] = String(symbol).split('/');
  const rb = rates?.[b];
  const rq = rates?.[q];
  return Number.isFinite(rb) && Number.isFinite(rq) ? { base: b, quote: q, rb, rq, gap: rb - rq } : null;
}
