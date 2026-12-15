// ── EMA cross ────────────────────────────────────────────────────────────────
// Two exponential moving averages of the close, as TradingView's "EMA Cross":
// the short one above the long one reads as an uptrend, below as a downtrend,
// and each change of order is a cross. A read of past prices, not a signal.

import { emaCrossAt, emaSeries } from '../data/rules';

export const EMA_MAX = 200; // the chart holds about 300 bars; a longer average would never settle
const DEFAULTS = { short: 9, long: 26 };

// Whole numbers, 1 to EMA_MAX, short below long.
export const validEma = (short, long) => Number.isInteger(short) && Number.isInteger(long) && short >= 1 && long <= EMA_MAX && short < long;

// The indicator as saved in Settings; lengths that make no sense fall back to 9 / 26.
export function emaSettings(s) {
  const len = validEma(s?.emaShort, s?.emaLong) ? { short: s.emaShort, long: s.emaLong } : DEFAULTS;
  return { on: s?.emaCross !== false, ...len };
}

// bars: [{time, close}]. fast and slow: [{time, value}], each from the first bar
// with a full length behind it. crosses: [{time, price, up}] on closed bars only
// (the last bar is still forming, so its cross could come and go). up: the trend
// now (true / false), null until the long average is in.
export function emaCross(bars, short, long) {
  const closes = bars.map((b) => b.close);
  const f = emaSeries(closes, short);
  const s = emaSeries(closes, long);
  const line = (v, len) => bars.slice(len - 1).map((b, i) => ({ time: b.time, value: v[i + len - 1] }));
  const crosses = [];
  for (let i = long; i < bars.length - 1; i++) {
    const side = emaCrossAt(f, s, i);
    if (side) crosses.push({ time: bars[i].time, price: f[i], up: side === 'BUY' });
  }
  const n = bars.length - 1;
  return { fast: line(f, short), slow: line(s, long), crosses, up: n >= long - 1 ? f[n] >= s[n] : null };
}
