// ── Trading rules shared by live trading and the backtest ────────────────────
// Sessions, indicators, the entry rules of every setup and the reversal
// detector. marketEngine.js trades them live, backtest.js replays them; both
// read this one copy so live and replay cannot drift apart.

import { ADX, ChandelierExit, DonchianChannels, KeltnerChannels, SuperTrend } from 'trading-signals';
import { bookSetup } from '../utils/riskReward';
import { nyCloseOn } from './costs';

export const EMA_FAST = 9;
export const EMA_SLOW = 21;
export const STRATEGY_DEFAULT_RR = 2.5;

// The one table of session hours: the top bar, the Sessions page, the
// Dashboard and the session filter all read it (three copies disagreed).
export const SESSIONS = [
  { name: 'Sydney',    utc: [21, 6] },
  { name: 'Tokyo',     utc: [0, 9]  },
  { name: 'London',    utc: [8, 17] },
  { name: 'New York',  utc: [13, 22] },
];

// What the Sessions page says about each session.
export const SESSION_INFO = {
  Sydney: { color: '#38bdf8', desc: 'The week opens here. Thin liquidity; gaps from the weekend settle.', pairs: ['AUD/USD', 'NZD/USD'] },
  Tokyo: { color: '#8b5cf6', desc: 'Low volatility, range-bound. Good for accumulation plays.', pairs: ['USD/JPY', 'AUD/USD', 'NZD/USD'] },
  London: { color: '#2dd4a7', desc: 'Highest volatility. Breakout and manipulation moves common.', pairs: ['EUR/USD', 'GBP/USD', 'EUR/GBP'] },
  'New York': { color: '#f59e0b', desc: 'Major news events. Continuation or reversal from London.', pairs: ['EUR/USD', 'GBP/USD', 'USD/CAD'] },
};

// Kill zones are New York clock times; their UTC hours move with US daylight
// time. The old tables printed New York times as UTC.
export const KILL_ZONES = [
  { name: 'London Open Kill Zone', ny: [2, 4], desc: 'Manipulation sweeps before the true move. Look for displacement after a sweep.' },
  { name: 'NY AM Session', ny: [9.5, 12], desc: 'First delivery of New York. Ideal for continuation of the London move.' },
  { name: 'NY Silver Bullet', ny: [10, 11], desc: 'High-probability 1-hour window. Look for FVG entries.' },
  { name: 'NY PM Session', ny: [13.5, 16], desc: 'Late-day setups. Usually continuation or retracement.' },
];

// A kill zone's hours in UTC on the given day.
export function killZoneUtc(kz, date = new Date()) {
  const day = Math.floor(date.getTime() / 86_400_000) * 86_400;
  const offset = (nyCloseOn(day) - day) / 3600 - 17; // 4 under daylight time, else 5
  return kz.ny.map((h) => (h + offset + 24) % 24);
}

export const hourLabel = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export const sessionOpen = (s, hourUtc) => {
  const [a, b] = s.utc;
  return a < b ? hourUtc >= a && hourUtc < b : hourUtc >= a || hourUtc < b;
};

// A book that names sessions enters only while one of them is open (at its
// entry time, unix seconds); a book that names none trades around the clock.
export const sessionKey = (book) => (Array.isArray(book?.sessions) ? [...book.sessions].sort().join('+') : '');
export function inSessions(book, sec) {
  const names = Array.isArray(book?.sessions) ? book.sessions : [];
  if (!names.length) return true;
  const hour = new Date(sec * 1000).getUTCHours();
  return SESSIONS.some((x) => names.includes(x.name) && sessionOpen(x, hour));
}

export function calcRsi(closes, period = 14) {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  if (losses === 0) return 100;
  if (gains === 0) return 0;
  return 100 - 100 / (1 + gains / losses);
}


export const TREND_STOP_ATR = 1.4;
// Breakout book: a close beyond the prior 20-bar Donchian channel (the classic
// Turtle entry), stop 2×ATR (the Turtles' 2N). Trend-strength filter: Wilder's
// ADX(14) at 20 or more. All conventional values, fixed before any backtest was
// run — tuning them on the same few thousand bars the gate judges would fit noise.
export const DONCHIAN_PERIOD = 20;
const BREAKOUT_STOP_ATR = 2;
export const ADX_PERIOD = 14;
export const ADX_MIN = 20;
// SuperTrend(10, 3): enter when it flips, stop at its line. Keltner(EMA 20 ±
// 2×ATR 10): enter on the first close outside a band, stop at the middle line.
// Chandelier exit(22, 3): an optional trailing stop at the highest high (lowest
// low) of 22 bars minus (plus) 3×ATR, with no fixed target. Textbook defaults.
const KELTNER = { emaInterval: 20, atrInterval: 10, multiplier: 2 };
const SUPERTREND = { interval: 10, multiplier: 3 };
const CHANDELIER = { interval: 22, multiplier: 3 };

// Chandelier stop levels per bar ({ long, short } or null while warming up).
export function chandelierSeries(bars) {
  const ce = new ChandelierExit(CHANDELIER);
  return bars.map((c) => ce.update({ high: c.high, low: c.low, close: c.close }, false) ?? null);
}
// EMA fast/slow cross completed on closed bar i (from i-1 to i).
export function emaCrossAt(fast, slow, i) {
  if (i < 1 || fast[i] == null || slow[i] == null) return null;
  if (fast[i - 1] <= slow[i - 1] && fast[i] > slow[i]) return 'BUY';
  if (fast[i - 1] >= slow[i - 1] && fast[i] < slow[i]) return 'SELL';
  return null;
}

// ── Smart-money book (ICT / SMC / market-maker model) ────────────────────────
// Price sweeps the 20-bar high (low) and closes back inside, then closes beyond
// the last confirmed swing low (high): the structure shift. The displacement leg
// must leave a fair value gap; the entry is the first close after price trades
// back into that gap, stop beyond the sweep's extreme. One pass over closed bars
// that only reads bars up to the one it marks, so a signal on bar i is the same
// with or without later bars (a swing point is known SWING_SIDE bars after it).
// Textbook values, fixed before any backtest ran. Tested 2026-12-20 on 4 FX
// pairs and 3 coins, 15m to 1D: it passed the gate only on USD/JPY 4H (1 of 24).
// A Malaysian SnR book (first rejection of a fresh body-close level) was tested
// beside it and lost on all 24, so it was left out.
const SWING_SIDE = 3;
const SMC_EXPIRY = 20;

export function smcSignals(bars) {
  const n = bars.length;
  const sig = new Array(n).fill(null);
  let swingHi = null;
  let swingLo = null;
  const sweeps = { SELL: null, BUY: null }; // { at, extreme }
  const setups = { SELL: null, BUY: null }; // { at, extreme, near, far } — gap edges
  for (let i = REVERSAL_LOOKBACK; i < n; i++) {
    const c = bars[i];
    // A swing point SWING_SIDE bars back is now confirmed.
    const k = i - SWING_SIDE;
    if (k >= SWING_SIDE) {
      let isHi = true;
      let isLo = true;
      for (let j = k - SWING_SIDE; j <= k + SWING_SIDE; j++) {
        if (j === k) continue;
        if (bars[j].high >= bars[k].high) isHi = false;
        if (bars[j].low <= bars[k].low) isLo = false;
      }
      if (isHi) swingHi = bars[k].high;
      if (isLo) swingLo = bars[k].low;
    }
    // Entry on a setup armed on an earlier bar.
    for (const side of ['SELL', 'BUY']) {
      const s = setups[side];
      if (!s) continue;
      const dir = side === 'BUY' ? 1 : -1;
      if (i - s.at > SMC_EXPIRY || (c.close - s.extreme) * dir <= 0 || (c.close - s.far) * dir < 0) { setups[side] = null; continue; }
      const touched = dir > 0 ? c.low <= s.near : c.high >= s.near;
      if (touched && !sig[i]) {
        sig[i] = { side, stop: s.extreme };
        setups[side] = null;
      }
    }
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - REVERSAL_LOOKBACK; j < i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    if (c.high > hi && c.close < hi) sweeps.SELL = { at: i, extreme: c.high };
    if (c.low < lo && c.close > lo) sweeps.BUY = { at: i, extreme: c.low };
    // Structure shift after a sweep: the first close beyond the last swing.
    for (const side of ['SELL', 'BUY']) {
      const sw = sweeps[side];
      if (!sw || i - sw.at > SMC_EXPIRY) { sweeps[side] = null; continue; }
      const level = side === 'SELL' ? swingLo : swingHi;
      if (level == null || i === sw.at) continue;
      const broke = side === 'SELL' ? c.close < level && bars[i - 1].close >= level : c.close > level && bars[i - 1].close <= level;
      if (!broke) continue;
      // The newest fair value gap the displacement leg (sweep → shift) left.
      let gap = null;
      for (let x = i; x >= sw.at + 2 && !gap; x--) {
        if (side === 'SELL' && bars[x].high < bars[x - 2].low) gap = { near: bars[x].high, far: bars[x - 2].low };
        if (side === 'BUY' && bars[x].low > bars[x - 2].high) gap = { near: bars[x].low, far: bars[x - 2].high };
      }
      if (gap) setups[side] = { at: i, extreme: sw.extreme, ...gap };
      sweeps[side] = null;
    }
  }
  return sig;
}

// ── Three more books, from a second round tested 2026-12-21 ──────────────────
// Ten popular rules went through the same 24-market grid and gate as smc, with
// textbook values fixed before the run, beside a random-entry control (0 of 24
// passed). A rule was kept only where it passed, both halves of its trades were
// positive, and a neighbouring timeframe or peer market was positive too:
//   divergence — EUR/USD 1H  (183 trades, +0.179R)
//   london     — XAU/USD 15m (221 trades, +0.231R)
//   insidebar  — BTC/USD 4H  (97, +0.188R) and SOL/USD 1D (38, +0.417R)
// Left out: Candle Range Theory (0 of 24 positive), Quasimodo, Judas swing /
// Power of 3, smc inside the kill zones, Ichimoku TK cross, TTM squeeze and
// Connors RSI(2): none passed with that support.
// Each returns sig[i] = { side, risk } (risk in price units), reading bars 0..i only.
const padStop = (beyond, atr) => Math.max(beyond + 0.25 * atr, 0.5 * atr); // as the reversal book pads its stop
const utcHour = (sec) => (sec % 86_400) / 3600;
const utcDay = (sec) => Math.floor(sec / 86_400);

// Wilder's RSI for every bar (null while warming up).
function rsiSeries(closes, n) {
  const out = new Array(closes.length).fill(null);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const up = Math.max(d, 0);
    const down = Math.max(-d, 0);
    if (i <= n) {
      gain += up / n;
      loss += down / n;
      if (i < n) continue;
    } else {
      gain = (gain * (n - 1) + up) / n;
      loss = (loss * (n - 1) + down) / n;
    }
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

// RSI(14) divergence: a swing low under the previous swing low (5 to 40 bars
// before it) while RSI is higher, and that earlier RSI was under 30. Buy when
// the new swing is confirmed (SWING_SIDE bars later), stop beyond it. Mirror at
// swing highs with RSI over 70.
export function divergenceSignals(bars) {
  const n = bars.length;
  const sig = new Array(n).fill(null);
  const rsi = rsiSeries(bars.map((b) => b.close), 14);
  let lastLo = null;
  let lastHi = null;
  for (let i = 2 * SWING_SIDE + 15; i < n; i++) {
    const k = i - SWING_SIDE;
    if (rsi[k] == null) continue;
    let isHi = true;
    let isLo = true;
    for (let j = k - SWING_SIDE; j <= k + SWING_SIDE; j++) {
      if (j === k) continue;
      if (bars[j].high >= bars[k].high) isHi = false;
      if (bars[j].low <= bars[k].low) isLo = false;
    }
    const atr = atrAt(bars, i);
    const c = bars[i].close;
    const apart = (p) => k - p.at >= 5 && k - p.at <= 40;
    if (isLo) {
      if (lastLo && apart(lastLo) && bars[k].low < lastLo.price && rsi[k] > lastLo.rsi && lastLo.rsi < 30 && atr > 0 && c > bars[k].low) {
        sig[i] = { side: 'BUY', risk: padStop(c - bars[k].low, atr) };
      }
      lastLo = { price: bars[k].low, rsi: rsi[k], at: k };
    }
    if (isHi) {
      if (lastHi && apart(lastHi) && bars[k].high > lastHi.price && rsi[k] < lastHi.rsi && lastHi.rsi > 70 && atr > 0 && c < bars[k].high && !sig[i]) {
        sig[i] = { side: 'SELL', risk: padStop(bars[k].high - c, atr) };
      }
      lastHi = { price: bars[k].high, rsi: rsi[k], at: k };
    }
  }
  return sig;
}

// London breakout: the Asian range is 00:00–07:00 UTC (at least 80% of its bars
// present); the first close beyond it between 07:00 and 10:00 UTC enters, stop
// at the range's middle. One trade a day, and only on bars of an hour or less.
export function londonSignals(bars) {
  const n = bars.length;
  const sig = new Array(n).fill(null);
  const step = n > 2 ? Math.min(bars[1].time - bars[0].time, bars[2].time - bars[1].time) : 0;
  if (!(step > 0 && step <= 3600)) return sig;
  const ranges = new Map();
  for (const b of bars) {
    if (utcHour(b.time) >= 7) continue;
    const d = utcDay(b.time);
    const r = ranges.get(d) ?? { hi: -Infinity, lo: Infinity, bars: 0 };
    r.hi = Math.max(r.hi, b.high);
    r.lo = Math.min(r.lo, b.low);
    r.bars += 1;
    ranges.set(d, r);
  }
  const need = Math.floor(((7 * 3600) / step) * 0.8);
  const done = new Set();
  for (let i = 15; i < n; i++) {
    const c = bars[i];
    const h = utcHour(c.time);
    const d = utcDay(c.time);
    const r = ranges.get(d);
    if (h < 7 || h >= 10 || done.has(d) || !r || r.bars < need) continue;
    const atr = atrAt(bars, i);
    if (!(atr > 0)) continue;
    const mid = (r.hi + r.lo) / 2;
    if (c.close > r.hi) sig[i] = { side: 'BUY', risk: Math.max(c.close - mid, 0.5 * atr) };
    else if (c.close < r.lo) sig[i] = { side: 'SELL', risk: Math.max(mid - c.close, 0.5 * atr) };
    if (sig[i]) done.add(d);
  }
  return sig;
}

// Inside-bar breakout with the trend: bar i-1 sits inside bar i-2 (the mother
// bar); bar i closes beyond the mother bar on the side of the 50 EMA. Stop at
// the mother bar's other end.
export function insideBarSignals(bars) {
  const n = bars.length;
  const sig = new Array(n).fill(null);
  const ema = emaSeries(bars.map((b) => b.close), 50);
  for (let i = 52; i < n; i++) {
    const mother = bars[i - 2];
    const inside = bars[i - 1];
    if (!(inside.high <= mother.high && inside.low >= mother.low)) continue;
    const atr = atrAt(bars, i);
    if (!(atr > 0)) continue;
    const c = bars[i].close;
    if (c > mother.high && c > ema[i]) sig[i] = { side: 'BUY', risk: Math.max(c - mother.low, 0.5 * atr) };
    else if (c < mother.low && c < ema[i]) sig[i] = { side: 'SELL', risk: Math.max(mother.high - c, 0.5 * atr) };
  }
  return sig;
}

const SIGNAL_SETUPS = { divergence: divergenceSignals, london: londonSignals, insidebar: insideBarSignals };

// Per-bar indicator series a trend or breakout book's entry reads. ADX and
// Donchian come from trading-signals (checked against Tulip Indicators); EMA and
// ATR stay the engine's own so existing stops and crosses are unchanged.
export function entrySeries(book, bars) {
  const out = {};
  const setup = bookSetup(book);
  const hlc = (c) => ({ high: c.high, low: c.low, close: c.close });
  if (SIGNAL_SETUPS[setup]) {
    out.sig = SIGNAL_SETUPS[setup](bars);
  } else if (setup === 'smc') {
    out.sig = smcSignals(bars);
  } else if (setup === 'supertrend') {
    const st = new SuperTrend(SUPERTREND);
    out.st = bars.map((c) => st.update(hlc(c), false) ?? null);
  } else if (setup === 'keltner') {
    const kc = new KeltnerChannels(KELTNER);
    out.kc = bars.map((c) => kc.update(hlc(c), false) ?? null);
  } else if (setup === 'breakout') {
    const dc = new DonchianChannels(DONCHIAN_PERIOD);
    out.upper = [];
    out.lower = [];
    for (const c of bars) {
      const r = dc.update({ high: c.high, low: c.low }, false);
      out.upper.push(r?.upper ?? null);
      out.lower.push(r?.lower ?? null);
    }
  } else {
    const closes = bars.map((c) => c.close);
    out.fast = emaSeries(closes, EMA_FAST);
    out.slow = emaSeries(closes, EMA_SLOW);
  }
  if (book?.adxFilter) {
    const adx = new ADX(ADX_PERIOD);
    out.adx = bars.map((c) => adx.update({ high: c.high, low: c.low, close: c.close }, false) ?? null);
  }
  return out;
}

// A trend or breakout book's entry on closed bar i: { side, risk, kind } with
// risk in price units, or null. The one rule both checkStrategies and
// backtestStrategy trade, so live and replay cannot drift apart.
export function trendEntry(book, bars, i, series) {
  const atr = atrAt(bars, i);
  if (!(atr > 0)) return null;
  if (series.adx && !(series.adx[i] >= ADX_MIN)) return null; // not warm yet, or a ranging market
  const setup = bookSetup(book);
  const c = bars[i].close;
  if (SIGNAL_SETUPS[setup]) {
    const s = series.sig?.[i];
    return s ? { side: s.side, risk: s.risk, kind: setup } : null;
  }
  if (setup === 'smc') {
    const s = series.sig?.[i];
    if (!s) return null;
    // Stop beyond the sweep's extreme plus a quarter ATR, as the reversal book
    // pads its stop; never under half an ATR.
    const beyond = s.side === 'SELL' ? s.stop - c : c - s.stop;
    return { side: s.side, risk: Math.max(beyond + 0.25 * atr, 0.5 * atr), kind: setup };
  }
  if (setup === 'supertrend') {
    const now = series.st[i];
    const before = series.st[i - 1];
    if (!now || !before || now.trend === before.trend) return null;
    return { side: now.trend === 'BULLISH' ? 'BUY' : 'SELL', risk: Math.max(Math.abs(c - now.supertrend), 0.5 * atr), kind: 'supertrend' };
  }
  if (setup === 'keltner') {
    const now = series.kc[i];
    const before = series.kc[i - 1];
    if (!now || !before) return null;
    const p = bars[i - 1].close;
    const risk = Math.max(Math.abs(c - now.middle), 0.5 * atr);
    if (c > now.upper && p <= before.upper) return { side: 'BUY', risk, kind: 'keltner' };
    if (c < now.lower && p >= before.lower) return { side: 'SELL', risk, kind: 'keltner' };
    return null;
  }
  if (setup === 'breakout') {
    // Channel of the 20 bars BEFORE bar i (a channel holding bar i can never be
    // broken by its own close), and only the first close beyond it.
    const up = series.upper;
    const lo = series.lower;
    if (i < 2 || up[i - 1] == null || up[i - 2] == null) return null;
    const p = bars[i - 1].close;
    if (c > up[i - 1] && p <= up[i - 2]) return { side: 'BUY', risk: BREAKOUT_STOP_ATR * atr, kind: 'breakout' };
    if (c < lo[i - 1] && p >= lo[i - 2]) return { side: 'SELL', risk: BREAKOUT_STOP_ATR * atr, kind: 'breakout' };
    return null;
  }
  const side = emaCrossAt(series.fast, series.slow, i);
  return side ? { side, risk: TREND_STOP_ATR * atr, kind: 'cross' } : null;
}

export function emaSeries(closes, period) {
  if (!closes.length) return [];
  const k = 2 / (period + 1);
  const out = [closes[0]];
  for (let i = 1; i < closes.length; i++) out.push(closes[i] * k + out[i - 1] * (1 - k));
  return out;
}


// ── Reversal detection ───────────────────────────────────────────────────────
// The engine's own score follows momentum — RSI 70 counts as bullish — so on
// its own it can never call a top or a bottom. These are the two reversal
// prints the desk reads off closed bars, shared by the chart markers and the
// signal generator:
//   sweep      — the bar runs an ESTABLISHED swing high (low) — the extreme of
//                the prior N bars, set at least SWING_AGE bars ago and not exceeded
//                since — then closes back inside the range in the lower (upper)
//                half of its own bar: resting liquidity taken and rejected.
//                Without the age rule every bar of a steady trend "swept" the
//                bar before it and the chart was a wall of arrows.
//   exhaustion — RSI was stretched (>= 75 / <= 25) into the bar and the bar is
//                the FIRST to close through the previous bar's low (high).
export const REVERSAL_LOOKBACK = 20;
const SWING_AGE = 3;

export function reversalAt(candles, i, lookback = REVERSAL_LOOKBACK) {
  if (!Array.isArray(candles) || i < Math.max(lookback, 15) || i >= candles.length) return null;
  const c = candles[i];
  const range = c.high - c.low;
  if (!(range > 0)) return null;
  let hi = -Infinity;
  let lo = Infinity;
  for (let j = i - lookback; j <= i - SWING_AGE; j++) {
    if (candles[j].high > hi) hi = candles[j].high;
    if (candles[j].low < lo) lo = candles[j].low;
  }
  let recentHi = -Infinity;
  let recentLo = Infinity;
  for (let j = i - SWING_AGE + 1; j < i; j++) {
    if (candles[j].high > recentHi) recentHi = candles[j].high;
    if (candles[j].low < recentLo) recentLo = candles[j].low;
  }
  if (recentHi <= hi && c.high > hi && c.close < hi && (c.high - c.close) / range >= 0.5) {
    return { side: 'SHORT', kind: 'sweep', time: c.time, level: hi, extreme: c.high };
  }
  if (recentLo >= lo && c.low < lo && c.close > lo && (c.close - c.low) / range >= 0.5) {
    return { side: 'LONG', kind: 'sweep', time: c.time, level: lo, extreme: c.low };
  }
  const prev = candles[i - 1];
  const prev2 = candles[i - 2];
  // calcRsi reads only the last 15 closes; copying the whole history at every
  // bar made a 60,000-bar reversal backtest quadratic (~25 s frozen tab).
  const rsi = calcRsi(candles.slice(Math.max(0, i - 15), i).map((x) => x.close));
  if (rsi >= 75 && c.close < prev.low && c.close < c.open && prev.close >= prev2.low) {
    return { side: 'SHORT', kind: 'exhaustion', time: c.time, level: prev.low, extreme: Math.max(c.high, prev.high), rsi };
  }
  if (rsi <= 25 && c.close > prev.high && c.close > c.open && prev.close <= prev2.high) {
    return { side: 'LONG', kind: 'exhaustion', time: c.time, level: prev.high, extreme: Math.min(c.low, prev.low), rsi };
  }
  return null;
}

// Every reversal on CLOSED bars — the last bar is still forming and can un-print
// a sweep before it closes, so it is never marked.
export function findReversals(candles, lookback = REVERSAL_LOOKBACK) {
  const out = [];
  for (let i = 0; i < (candles?.length ?? 0) - 1; i++) {
    const r = reversalAt(candles, i, lookback);
    if (r) out.push(r);
  }
  return out;
}

// The setup a signal may act on: a reversal on one of the last `within` closed
// bars that price has not already invalidated by trading through its extreme.
export function latestReversal(candles, price, within = 3) {
  const n = candles?.length ?? 0;
  for (let i = n - 2; i >= Math.max(0, n - 1 - within); i--) {
    const r = reversalAt(candles, i);
    if (!r) continue;
    const intact = r.side === 'SHORT' ? price < r.extreme : price > r.extreme;
    return intact ? r : null;
  }
  return null;
}

export const reversalLabel = (r) => (r
  ? `${r.side === 'SHORT' ? 'Bearish' : 'Bullish'} ${r.kind === 'sweep' ? 'liquidity-sweep' : 'RSI-exhaustion'} reversal`
  : '');

export function atrAt(candles, i, n = 14) {
  if (i < n) return null;
  let sum = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const c = candles[k];
    const p = candles[k - 1];
    sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  return sum / n;
}

