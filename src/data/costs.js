// ── Overnight financing (swap) ───────────────────────────────────────────────
// A position held past the daily rollover (17:00 New York) pays or earns the
// interest-rate difference between its two currencies, minus the broker's
// markup. FX value dates are T+2, so the Wednesday rollover counts three nights
// (it covers the weekend). Metals use a zero rate for the metal and roll the
// same way. An index is financed like a metal: it yields nothing here and the
// holder pays its currency's rate plus the markup (a short earns the rate less
// the markup); dividends are left out. Crypto and stocks are not modelled.
//
// Rates are central-bank policy rates (% a year), editable in Settings. These
// defaults were read on 2026-12-14 from public summaries and may already be
// stale; currencies without a rate are left out of the swap (null).

export const POLICY_RATES_AS_OF = '2026-12-14';
export const DEFAULT_POLICY_RATES = {
  USD: 4.125, // Fed target range 4.00–4.25%
  EUR: 2.5, // ECB deposit facility
  GBP: 4.0,
  JPY: 1.25,
  CHF: 0,
  AUD: 4.85,
  NZD: 2.75,
  CAD: 2.5, // sources disagree (2.50 / 2.75)
  XAU: 0,
  XAG: 0,
  TRY: null, ZAR: null, MXN: null, SGD: null, HKD: null, NOK: null, SEK: null, DKK: null, PLN: null,
};
// Typical retail markup on each side, % a year. A setting.
export const DEFAULT_SWAP_MARKUP = 1.0;
const SWAP_GROUPS = new Set(['Major', 'Cross', 'Exotic', 'Metal', 'Index']);

// Financing per night for one unit of the base currency, in quote-currency
// price units: positive is earned, negative paid. null when not modelled.
export function swapPerNight(def, side, price, { rates = DEFAULT_POLICY_RATES, markup = DEFAULT_SWAP_MARKUP } = {}) {
  if (!def || !SWAP_GROUPS.has(def.group)) return null;
  const rb = def.group === 'Index' ? 0 : rates[def.base];
  const rq = rates[def.quote];
  if (!Number.isFinite(rb) || !Number.isFinite(rq) || !(price > 0)) return null;
  const diff = side === 'BUY' ? rb - rq : rq - rb;
  return (price * (diff - markup)) / 100 / 365;
}

// False for an instrument that pays overnight financing at a rate this table does
// not have (the exotics): a backtest there leaves the carry out, and for a
// high-rate currency the carry is most of the result (USD/TRY: about 35% a year
// against a long).
export const swapKnown = (def) => !SWAP_GROUPS.has(def?.group) || swapPerNight(def, 'BUY', def.price || 1) != null;

// 17:00 New York on a UTC calendar day (unix seconds of that day's 00:00 UTC):
// 21:00 UTC under daylight time, 22:00 UTC otherwise. NY's date at that moment
// is the same calendar date. One Intl lookup per day, cached.
const NY_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
const rollCache = new Map();
function rolloverOn(day) {
  let r = rollCache.get(day);
  if (r == null) {
    r = Number(NY_HOUR.format(new Date((day + 21 * 3600) * 1000))) === 17 ? day + 21 * 3600 : day + 22 * 3600;
    if (rollCache.size > 20000) rollCache.clear();
    rollCache.set(day, r);
  }
  return r;
}

// 17:00 New York on the UTC day starting at `daySec`, in unix seconds.
export const nyCloseOn = (daySec) => rolloverOn(daySec);

// Rollovers crossed in (from, to] (unix seconds), Wednesday's counted as three
// nights; none on Saturday or Sunday.
export function rolloverNights(fromSec, toSec) {
  if (!(toSec > fromSec)) return 0;
  let nights = 0;
  for (let day = Math.floor(fromSec / 86400) * 86400; day <= toSec; day += 86400) {
    const r = rolloverOn(day);
    if (r <= fromSec || r > toSec) continue;
    const wd = new Date(day * 1000).getUTCDay(); // 0 Sun … 6 Sat
    if (wd === 0 || wd === 6) continue;
    nights += wd === 3 ? 3 : 1;
  }
  return nights;
}

// Swap for a whole holding, in price units per unit of base (signed).
export function swapCost(def, side, price, fromSec, toSec, opts) {
  const perNight = swapPerNight(def, side, price, opts);
  if (perNight == null) return null;
  return perNight * rolloverNights(fromSec, toSec);
}
