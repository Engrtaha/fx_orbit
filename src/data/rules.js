// ── Trading rules shared by live trading and the backtest ────────────────────
// Sessions, indicators, the entry rules of every setup and the reversal
// detector. marketEngine.js trades them live, backtest.js replays them; both
// read this one copy so live and replay cannot drift apart.

import { ADX, ChandelierExit, DonchianChannels, KeltnerChannels, SuperTrend } from 'trading-signals';
import { bookSetup } from '../utils/riskReward';
import { swingPoints } from '../utils/chartRead';
import { abcdSignals, flagSignals, flagTopSignals, flatTopSignals } from '../utils/pricePatterns';
import { nyCloseOn } from './costs';
import { volRatio } from './volCurve';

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

// ── Inside-bar book, and what two more rounds of testing found ───────────────
// 2026-12-21: every setup in this file, ten more popular rules (Candle Range
// Theory, Quasimodo, Judas swing, smc in the kill zones, Ichimoku, TTM squeeze,
// Connors RSI(2), RSI divergence, London breakout, inside bar) and then nine
// more (Donchian 55, MACD, Bollinger reversion, Parabolic SAR, Raschke's Holy
// Grail, NR7, Stochastic, DMI cross, ICT optimal trade entry) were run on 16
// instruments x 15m/1H/4H/1D beside ten random-entry controls.
// The gate (30 trades, PF 1.2, recent and windowed results positive) passed
// random entries on 35 of 631 cells (5.5%) and real rules on 66 of 1,125
// (5.9%): a single passing cell is what luck gives. Pooled over all markets, no
// rule on any timeframe reached t = 2; the best were Donchian 55, Keltner and
// MACD on daily bars (t 1.2 to 1.6). Random entries lose 0.33R a trade on 15m
// and 0.16R on 1H to costs alone, 0.04R on 1D.
// RSI divergence and the London breakout were added on one passing cell each
// and taken out again: pooled, both lose (t -3.9 and -5.2). Inside bar stays
// (pooled about zero on 4H and 1D, and two paper books trade it).
//
// Inside-bar breakout with the trend: bar i-1 sits inside bar i-2 (the mother
// bar); bar i closes beyond the mother bar on the side of the 50 EMA. Stop at
// the mother bar's other end. Returns sig[i] = { side, risk } (risk in price
// units), reading bars 0..i only.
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

// ── The desk's read: trend continuation on the signal's own timeframe ────────
// What the Signals page and auto-trade act on. Every figure comes from CLOSED
// bars of the timeframe the signal is for, in units of that timeframe's ATR, so
// the same rule means the same thing on gold, a coin or EUR/USD, and the
// backtest can replay it bar for bar (setup 'read').
// It replaced a score built from the 1-minute RSI and a 10-minute price change
// in fixed percent, whatever timeframe was asked for: of 100 signals taken on
// it (Oct-Dec 2026), 84 lost, most stopped within three minutes.
// LONG needs all of: price above the 50 EMA with the 21 above the 50 (trend),
// price above the 200 EMA once there are bars for it (the larger trend), a net
// gain of half an ATR over 10 bars (momentum), RSI(14) between 50 and 75 (with
// the move, not stretched) and ADX(14) at 20 or more (trending, not ranging).
// SHORT mirrors it. Anything else is WAIT. Textbook values, fixed before any
// backtest was run.
export const READ = {
  fast: 21, slow: 50, base: 200, baseWarm: 250, momBars: 10, momAtr: 0.5, rsiHot: 75, rsiCold: 25, stopAtr: 1.5, warm: 60,
  // A trade is refused when spread plus slippage in and out come to more than
  // this share of its risk: with no proven edge, costs are the expected loss.
  maxCostShare: 0.15,
};

export function readSeries(bars) {
  const closes = bars.map((b) => b.close);
  const adx = new ADX(ADX_PERIOD);
  return {
    fast: emaSeries(closes, READ.fast),
    slow: emaSeries(closes, READ.slow),
    base: emaSeries(closes, READ.base),
    adx: bars.map((c) => adx.update({ high: c.high, low: c.low, close: c.close }, false) ?? null),
  };
}

// The read on closed bar i, from bars 0..i only: { side: LONG | SHORT | WAIT,
// lean (1, -1, 0: where the trend points), checks, atr, rsi, mom, adx, risk }.
// `risk` is the stop distance in price units. null while there are too few bars.
export function readAt(bars, i, series) {
  if (!Array.isArray(bars) || i < READ.warm || i >= bars.length) return null;
  const atr = atrAt(bars, i);
  if (!(atr > 0)) return null;
  const c = bars[i].close;
  const fast = series.fast[i];
  const slow = series.slow[i];
  const lean = c > slow && fast > slow ? 1 : c < slow && fast < slow ? -1 : 0;
  const rsi = calcRsi(bars.slice(i - 14, i + 1).map((b) => b.close));
  const mom = (c - bars[i - READ.momBars].close) / atr;
  const adx = series.adx[i];
  const hasBase = i >= READ.baseWarm;
  const checks = {
    trend: lean !== 0,
    base: !hasBase || (lean !== 0 && Math.sign(c - series.base[i]) === lean),
    momentum: lean !== 0 && mom * lean >= READ.momAtr,
    rsi: lean > 0 ? rsi > 50 && rsi < READ.rsiHot : lean < 0 ? rsi < 50 && rsi > READ.rsiCold : false,
    regime: adx != null && adx >= ADX_MIN,
  };
  const all = Object.values(checks).every(Boolean);
  return {
    side: all ? (lean > 0 ? 'LONG' : 'SHORT') : 'WAIT',
    lean, checks, hasBase, atr, rsi, mom, adx: adx ?? null, risk: READ.stopAtr * atr,
  };
}

// The read at every closed bar, for the backtest: it enters whenever it is flat
// and the read names a side, as the Signals page does after each close.
export function readSignals(bars) {
  const series = readSeries(bars);
  return bars.map((_, i) => {
    const r = readAt(bars, i, series);
    return r && r.side !== 'WAIT' ? { side: r.side === 'LONG' ? 'BUY' : 'SELL', risk: r.risk } : null;
  });
}

// The read in words, for the page and the model: what holds and what is missing.
export function readReasons(r) {
  if (!r) return ['Not enough closed bars for a read yet'];
  const way = r.lean > 0 ? 'up' : r.lean < 0 ? 'down' : null;
  const out = [];
  out.push(way ? `Trend ${way}: price and the 21 EMA ${r.lean > 0 ? 'above' : 'below'} the 50 EMA` : 'No trend: price and the 21 EMA disagree about the 50 EMA');
  if (way && r.hasBase && !r.checks.base) out.push(`Against the larger trend: price is ${r.lean > 0 ? 'below' : 'above'} the 200 EMA`);
  if (way) out.push(r.checks.momentum
    ? `Momentum with it: ${Math.abs(r.mom).toFixed(1)} ATR over ${READ.momBars} bars`
    : r.mom * r.lean < 0
      ? `Momentum against it: price moved ${Math.abs(r.mom).toFixed(1)} ATR the other way over ${READ.momBars} bars`
      : `Momentum too weak: ${Math.abs(r.mom).toFixed(1)} ATR over ${READ.momBars} bars, needs ${READ.momAtr}`);
  if (r.rsi >= READ.rsiHot || r.rsi <= READ.rsiCold) out.push(`RSI ${r.rsi.toFixed(0)} is stretched: late to join`);
  else if (way && !r.checks.rsi) out.push(`RSI ${r.rsi.toFixed(0)} does not agree with the trend`);
  else if (way) out.push(`RSI ${r.rsi.toFixed(0)} agrees`);
  out.push(r.checks.regime ? `ADX ${r.adx.toFixed(0)}: trending` : `ADX ${r.adx == null ? 'not ready' : r.adx.toFixed(0)}: ranging market`);
  return out;
}

// ── The 2026-12-23 study, and the playbook it supports ───────────────────────
// 14 rules (every setup here, the desk's read, and four more: 55-bar breakout,
// time-series momentum, RSI(2) pullback in a trend, Bollinger fade in a range)
// x 3 exits (1.5R, 2.5R, Chandelier trail) x 16 instruments, long and short
// apart, on Dukascopy's 5 years of 1H and 8 years of 4H bars (recorded spreads)
// and TradingView's daily bars back to 2007. Costs as live: spread, slippage,
// financing, the stop floor and the desk's cost limit. Each history was cut in
// three by time (first half, next quarter, last quarter) to see what lasts.
//
// What it found, pooled:
// - FX (8 pairs): nothing. Every rule loses after costs on every timeframe,
//   long and short (1H: -0.05R to -0.17R a trade, t -3 to -10).
// - 1H, any market: every rule loses (pooled t -1.5 to -12). Costs are 0.06R
//   to 0.08R a trade there and no rule earns them back. 15m (two years, FX
//   and metals) is worse: -0.05R to -0.15R, t down to -10.
// - Shorting indices or gold loses with every trend rule (t -2 to -4).
// - US indices, 4H, long: trend rules made money in the first three quarters
//   of the history and lost in the last (the held-out part): not kept.
// - Gold, daily, long: channel breakouts hold. 55-bar: 153 trades in 19 years,
//   +0.13R a trade (t 2.6), up in 15 of 20 calendar years; the 20-bar breakout
//   and Keltner agree (t 2.6 and 2.0). Always-long with the same stop and
//   target made +0.03R, so the breakout is doing the work. Silver: nothing.
// - BTC, ETH and SOL, daily, long: every trend rule made money (55-bar
//   breakout: 100 trades, +0.50R, t 2.8; always-long: +0.24R). The last
//   quarter alone is 25 trades (+0.38R, t 1.1), and three coins move as one.
// About 1,300 pooled results were looked at, so t 2.6 to 2.8 is support, not
// proof. The four added rules: momentum, the pullback and the fade lose pooled
// (t -1 to -8) and were taken out again; the 55-bar breakout stays as a setup.
//
// The Turtles' long channel: the first close beyond the high (low) of the 55
// bars before it. Stop 2 ATR. sig[i] = { side, risk } from bars 0..i only.
export function donchian55Signals(bars) {
  const sig = new Array(bars.length).fill(null);
  for (let i = 56; i < bars.length; i++) {
    const atr = atrAt(bars, i);
    if (!(atr > 0)) continue;
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - 55; k < i; k++) { hi = Math.max(hi, bars[k].high); lo = Math.min(lo, bars[k].low); }
    const c = bars[i].close;
    if (c > hi && bars[i - 1].close <= hi) sig[i] = { side: 'BUY', risk: 2 * atr };
    else if (c < lo && bars[i - 1].close >= lo) sig[i] = { side: 'SELL', risk: 2 * atr };
  }
  return sig;
}

// ── The second study (2026-12-23): eight more rule families ──────────────────
// On the saved history (candleStore), same costs and the same three-way split:
// RSI(2) dips, internal bar strength, three closes down, the turn of the month
// and a 200-bar average cross (all with a time exit where the rule needs one),
// and the three below. 47 instruments on daily bars, 16 on 4H and 1H.
// - Rejected everywhere: the RSI(2) dip, bar strength, three closes down, the
//   turn of the month and the 200-bar cross (|t| under 1 or negative). Buying
//   index dips made nothing here: a long index CFD pays financing every night.
// - FX again: 23 more pairs on daily bars, best pooled result +0.001R.
// - Gold, daily, long, also holds for the 20-bar breakout (216 trades, +0.11R,
//   t 2.6) and for the reversal print (70 trades, +0.27R, t 2.7, 13 of 17 years).
// - The 55-day breakout, long, on three coins never looked at before (ADA, DOGE,
//   XRP): +0.30R over 50 trades, t 1.2. The same sign, not proof by itself.
// - Kept as setups, each with one market where every third of the history was
//   positive but the evidence is short of the first study's bar:
//   EMA pullback, gold 1H long with a trailing stop (701 trades, +0.14R, t 2.2);
//   MACD, US indices 4H short (159 trades, +0.27R, t 2.5, up in 5 of 8 years);
//   squeeze, coins daily short (28 trades, +1.1R: far too few).
// strategyBook.RESEARCHED lists these as ready-made books with their grade.
//
// ── The third study (2026-12-23): the Friday close ───────────────────────────
// Both studies above closed every FX, metal and index position on Friday, as
// live trading did: 143 of the gold daily breakout's 153 trades ended there,
// before their stop or target. A book can now hold through the weekend
// (holdWeekend; a Monday gap fills past the stop), and index financing is
// charged (costs.js). Every setup, long and short, 4 exits, with the hold:
// - Gold, long: the daily breakouts with a trailing stop make +0.5R to +0.7R a
//   trade (t 2.4 to 2.5) against +0.1R closed on Friday, about twice the R a
//   year; the 4H 55-bar breakout +0.35R (t 2.6) against +0.13R; the 4H EMA
//   pullback +0.34R (t 2.6) against +0.05R. Buying gold whenever flat made
//   +0.14R on 4H in the same years, so much of the 4H result is gold's rise.
//   The dip reversal is better closed on Friday (it is a short trade).
// - US indices, long, daily: +0.3R to +0.7R a trade before financing, t 3;
//   with financing +0.2R to +0.4R, t under 2, no better than always long.
// - USD against TRY, ZAR, MXN, long: t 5, and not real. Those currencies have
//   no rate in costs.js, so the interest a short pays there is not charged.
// - FX majors and crosses, 1D and 4H, and everything on 1H: still nothing
//   (best of 400 results on 1H: t 2.7, what luck gives).
//
// ── The fourth study (2026-12-23): what else could lift it ──────────────────
// - Stop size (0.5 to 1.5 times the rule's stop) x 3 exits on 23 gold and coin
//   cases: no stop size wins across cases. A half-size stop makes more R a year
//   on gold (4H pullback 16.5 against 12.7) with twice the drawdown and a lower t.
// - Coins: the 4H breakout and pullback at the rule's own stop, t 0.3 to 1.6;
//   a trailing stop on the daily breakouts makes less than the 1:2.5 target
//   (BTC 1.7 against 2.2 R a year); ADA, DOGE, XRP: 10 to 22 trades each.
// - Entries on 4H and 1H only on the side of the 200-day average: 15 markets,
//   6 setups, pooled within 0.04R of zero (best t 1.0). The filter adds nothing.
// - Hour of day, 1H: FX rises at 22:00 UTC (EUR/GBP +1.5 pips, t 14, and it
//   holds in the last 40%). Not real: the bars are bid prices and the spread
//   opens to 5 pips at the rollover; paying it leaves -3.3 pips (t -31).
//   Gold, indices and coins: nothing that holds in the last 40%.
//
// ── The fifth study (2026-12-23): markets the app does not have ─────────────
// Oil (WTI, Brent, gasoline, heating oil), natural gas, copper, platinum,
// palladium, four government bonds, three grains, five softs: 20 markets,
// daily bars 2007 to 2026 from TradingView's continuous futures, back-adjusted
// so a contract roll is not counted as a price move (unadjusted, natural gas
// alone hides 14.7 of roll cost in 19 years against a price of 3.5). Costs: a
// retail CFD spread, half a spread of slippage, 1% a year markup, held over
// the weekend. 11 rule and exit cases, long and short.
// - Pooled, best: the 55-day breakout, long, trailing stop: 858 trades, +0.09R,
//   t 1.6, and +0.02R in the first half. Long and short together +0.03R (t 0.6),
//   -0.18R in the last quarter. Always long -0.10R, always short -0.26R.
// - Energy alone +0.23R both ways (t 2.4), and it does not last: the long side
//   lost in the first half (-0.12R, 128 trades), the short side in the last
//   quarter (-0.70R, 65 trades). Four of its five markets are oil.
// - Metals -0.14R, bonds -0.03R, grains -0.05R, softs -0.05R.
// Nothing to add: these markets were not put in the app.

// ── The sixth study (2026-12-23): rules taught on YouTube ───────────────────
// 35 searches (scalping, day and swing trading, ICT/SMC, gold, indicator
// strategies), 497 videos found, the 65 most viewed picked, 33 transcripts
// read before YouTube stopped serving them. 20 rules could be written down and
// were coded as their video states them (a gap in the video filled with a
// plain default), then run with the costs above on the video own market and
// on the rest: 5m bars with the real spread of each bar for 2 years, 15m for
// 2 years, 1H for 5, 4H and 1D for all history. The other videos name no rule
// (direction or level picked by eye) or need 1-minute bars or single stocks.
// - None holds. Pooled, the best is within 0.04R of zero (t under 1).
// - Claimed against measured, same market and timeframe: Stochastic + RSI +
//   MACD on EUR/USD 30m, 56% wins claimed, 36% and -0.15R over 318 trades;
//   MACD under zero with the EMA 200, 62% claimed, 43% and -0.01R (254);
//   DEMA 200 + SuperTrend on 15m coins, 60% claimed, 34% and -0.06R (880);
//   London-range breakout on Nasdaq 5m, 44% claimed, 33% and -0.06 to -0.09R
//   (about 400). The videos count 18 to 100 trades over weeks, without costs.
// - Session ranges on 5m (London range, 15-minute opening range and its
//   failed-breakout fade, the 10:00 New York sweep, first 4-hour range):
//   +0.02 to -0.21R pooled. Break and retest -0.08 to -0.14R (t -4 to -7).
//   Fair value gap retest -0.03 to -0.11R. Supply/demand zone with the EMA 8
//   -0.06 to -0.16R. Bollinger re-entry -0.09 to -0.11R (t -9).
// - Daily FX mean reversion (four closes one way; a close in the bottom fifth
//   of the bar under the SMA 50) wins up to 84% of trades, as claimed, and
//   makes nothing: -0.02 to +0.01R pooled, because the rare loss is the size of the
//   stop. On the pair each video shows: GBP/USD +0.07R (t 1.95, 203 trades in
//   19 years, 0.7R a year), EUR/GBP +0.04R (t 1.25).
// - The one that looked alive: a 30m SuperTrend flip with the 4H SuperTrend,
//   Bitcoin +0.23R (t 1.6, 265 trades) and gold +0.17R (t 1.7, 250), every
//   third positive. It is two years of one trend: on gold, entries on a fixed
//   clock with the same direction and exit make +0.16 to +0.22R; on 1H bars
//   over 5 years the rule makes +0.05R on gold and -0.02R on Bitcoin; on 15m
//   bars Bitcoin is -0.02R and gold has a profit factor of 1.17, under the gate.
// Nothing to add.
//
// ── The seventh study (2026-12-23): rules from Reddit and one YouTube channel ─
// Reddit: 2,506 posts from eight trading subreddits (the year's top posts and
// the newest); the 30 with the most rule text were read in full: 17 rule sets,
// 6 with enough stated to code. YouTube: Craig Percoco's channel, transcribed
// from the audio (YouTube refused the captions, then the audio: 16 strategy
// videos of 173 were read). 15 teach one model with different filters and
// exits; one a pre-market breakout whose order levels are never said. Run on
// 1-minute bars with each bar's own spread (two years, Dukascopy) and on all
// the daily history.
// - Opening range + 1-minute fair value gap (five posts, one idea: the first 5
//   or 15 minutes of New York, a close outside with a gap, stop at the gap's
//   first candle, 1R to 2R). US100: 0.00 to -0.09R over 511 to 1,016 trades,
//   42% won against the 60% one post reports from 124 trades; before costs
//   +0.05 to -0.03R. US500, US30 and gold: -0.02 to -0.22R.
// - Gold, the first inverted gap of the Asian session, 1:1 (67% wins claimed):
//   53% won, -0.08R over 514 trades.
// - Bitcoin daily z-score trend (65-day EMA and deviation; the post hides its
//   two thresholds, so nine pairs were run): t 2.0 to 2.4 in every pair, 55 to
//   64% a year against 54% for holding, drawdown 52 to 76% against the 27%
//   claimed. A trend rule on a market the playbook already trades with one.
// - Percoco's 9:30 strategy (a break of structure that leaves a 1-minute gap,
//   limit order at the gap's midpoint, stop beyond the displacement candle,
//   stop to break-even after the next structure break, target 1:4; his own
//   test: 303 trades, 36% won). Here 14 to 18% won and a fifth ended at
//   break-even: before costs -0.08 to +0.06R; after costs US100 -0.13R (975
//   trades), US500 -0.16R, EUR/USD -0.18R, gold -0.36R, Bitcoin -0.67R. Asking
//   first for a reaction at the previous day's high or low, or at a 15-minute
//   gap, as taught, makes it worse (-0.16 to -0.73R). His other exit (half off
//   at 1:2, the rest trailed behind swing points) makes -0.15 to -0.65R. The
//   refinements of his other videos (stop beyond the swing the move began at,
//   entry only in the discount half of the move, three same-colour gap
//   candles, all with the 15-minute gate) on US100 and US500: -0.04 to -0.28R
//   on 1-minute bars; on 5-minute bars 61 and 64 trades, +0.16R and +0.02R
//   (t 0.6 and 0.1). Only after a swept swing point, only with the 15-minute
//   structure, or both with the gate: -0.14 to +0.06R (t -2.3 to 0.4, 157 to
//   691 trades). His results are from hand tests and live recordings.
// - His other rule set, the pre-market range scalp: after 9:30 a 1-minute
//   close outside the 8:00-9:30 range with EMA 20/50/200 stacked, then three
//   limit orders at the 0.618, 0.5 and 0.382 levels of the push, sized about
//   1 : 3 : 4.9, stop at 0.236, the target pulled in after each add-on so a win
//   is 0.21 of the full loss (levels and sizes read off his screen by Gemini).
//   It needs 83% winners; he shows 39 of 41 in one hand-tested week. Two
//   years: 64 to 82% won on US100, US500, gold and EUR/USD, 24 to 41% on BTC
//   and ETH once the spread is paid; a third to a fifth of trades take the
//   full loss. -0.08R (EUR/USD) to -0.93R (ETH) a trade, and -0.01 to -0.19R
//   before any cost. The first order alone with his 1.272 target: -0.03 to
//   -0.82R. His older grid for the same idea (3- or 5-minute bars after the
//   open window, limits at 0.618, 0.382 and 0.17, target 1.272; sizes not
//   stated, tried equal and 1 : 3 : 4.9): 30 runs over six markets, US100 on
//   5-minute bars +0.12R (142 trades, t 2.0), US500 zero, the rest negative.
// - His "first 5-minute gap after 9:30" (limit at the gap's midpoint, out when
//   RSI 14 reaches 70 or 30, one trade a day; 60% wins over 20 trades shown):
//   25 to 34% won, -0.50R on BTC and ETH, -0.12 to +0.01R on the indices, gold
//   and EUR/USD (400 to 600 trades each). The RSI exit does no better than
//   holding to 16:00.
// - Kept: the daily dip (dipSignals below). As posted, with no stop, on US500
//   since 2007: 205 trades, 76% won (75% claimed), +0.56% a trade after
//   financing (t 2.8); buying any close with the same exit made +0.08%. With
//   the app's 2 ATR stop and costs: US500 +0.11R (240 trades, t 2.3, every
//   third positive), US100 +0.16R (112 trades since 2017, t 2.7); US30 +0.02R;
//   GER40, UK100, FR40 and JP225 about +0.05R; HK50 zero. All 25 nearby
//   settings (band 1.5 to 3.5 ranges, bar strength 0.2 to any) were positive
//   on both US indices. In the nine months since the post: 8 and 9 trades,
//   +1.0% and +1.5% a trade. The second study's bar-strength rule left after
//   a fixed time and found nothing: the exit on the first close above the day
//   before's high carries this one, and closed every Friday it makes half.
//
// ── The eighth study (2026-12-23): the other published daily dip rules ───────
// Ten more "buy an index dip, sell into strength" rules, listed before any was
// run, on US500 (19 years) and US100 (9), 2 ATR stop, the app's costs. None is
// added:
// - RSI(2) under 10 above the 200-day average, three lower closes, a 7-day low
//   close (each with its own exit and with the dip's): -0.02 to +0.15R, t under
//   2 on both indices.
// - A close under the lower Bollinger band (20, 2), out over the day before's
//   high: +0.18R (133 trades, t 2.6) and +0.21R (59, t 2.4), but all but 17
//   and 11 of those entries fall on days the dip book already holds a trade.
// - A close in the bottom fifth of its bar, out in the top fifth: US100 +0.13R
//   over 315 trades (t 4.4), US500 +0.02R over 601 (t 0.9). One market of two,
//   and the nine US100 years only rose: buying any close there made +0.04R.
// - The dip only above the 200-day average: US500 +0.19R (137 trades, t 3.0)
//   against +0.11R, about the same R a year; US100 +0.20R (67, t 2.5) against
//   +0.17R, a quarter less R a year. One filter of ten tries: left out.
//
// ── The ninth study (2026-12-24): seven books the user asked for ─────────────
// USD/JPY SuperTrend 4H and smart money 4H, Bitcoin EMA cross 1D and inside bar
// 4H, Solana EMA cross 1D, Keltner 4H and inside bar 1D: the cells that passed
// the gate in the earlier lab runs. On the page's own history and costs, both
// ways with a 1:2.5 target, all seven pass the gate again; by the studies' bar:
// - USD/JPY SuperTrend 4H: 263 trades in 8 years, +0.11R (t 2.3), every third
//   positive. The only one above t 2. Eight FX pairs pooled make nothing with it.
// - The other six: 38 to 99 trades, +0.13R to +0.42R, t 1.0 to 1.6.
// - Bitcoin inside bar 4H passes on TradingView's 2.3 years (+0.17R, 96 trades)
//   and loses on Dukascopy's 7 years with its recorded spread (-0.05R, 309
//   trades; cost 0.17R a trade against 0.04R).
// - Long only, short only, a 1:1.5 target and a trailing stop were run beside
//   each (49 results): none changes the picture, so the books trade as named.
// Seven cells chosen because they had passed, so the gate tells nothing new:
// added as unproven books (strategyBook.RESEARCHED) for a forward test on paper.

// ── The tenth study (2026-12-24): a course's "above the 50-day average" ──────
// A "Claude + TradingView" course backtests one rule: Bitcoin daily, long while
// the close is above the 50-day simple average, flat under it; claimed about
// 1.8x buy and hold since 2015 after 0.1% commission.
// - The claim, compounded as stated on the saved daily bars: Bitcoin 3.75x buy
//   and hold (104 trades, 59% drawdown), ahead in each third (1.13x, 1.85x,
//   1.72x). Ether 6.6x overall, behind in 2019-2022. Gold 0.72x, US500 0.39x,
//   EUR/USD 0.71x: it is a way to sit out crypto's bear markets, not a rule.
//   The length matters: on Bitcoin SMA 20 gives 0.86x and SMA 200 1.04x.
// - As a setup here (smaSignals: entry on the cross, 3 ATR stop, costs): Bitcoin
//   +1.13R (104 trades, t 1.7, 24% won), Ether +0.73R (t 1.8), Solana +0.57R
//   (t 1.1), gold +0.17R (t 1.5), US100 +0.16R (t 1.5), US500 -0.06R. A few
//   large winners carry it; no market reaches t 2.
// Kept as a setup to test with (sma50), no ready-made book: Bitcoin and Solana
// already have a daily trend book armed. It is in the forward test.

// ── The eleventh study (2026-12-24): every cell at once (server/factory.js) ──
// The "strategy factory" of agent-framework videos, done as code: all 13 setups
// on 26 instruments, 1H, 4H and 1D, both ways, long only and short only, with
// the page's costs: 3,042 cells. The court (60+ trades, t 2.5+, positive in
// both halves and in 4 of 5 periods) passed 12. A grid of that size passes
// about 14 on the t test by luck alone, so the grid as a whole shows nothing
// beyond chance. The 12: four on USD/TRY (one currency falling for 19 years;
// its financing is not modelled), four on gold (three are books already
// here), three on USD/JPY 1H, one on Bitcoin 1D. They are candidates with a
// forward record that starts on 2026-12-24, not books.
// Corrected the same day: the four USD/TRY passes left the carry out (the rate
// table has no lira rate; against a long it is about 35% a year), so no cell on
// an instrument without a financing rate can pass now (costs.swapKnown); and a
// long-only setup was counted as two tries ("both" and "long"). 7 candidates
// against about 12 by luck.
//
// ── The twelfth study (2026-12-24): a day-trading skill pack ─────────────────
// github.com/jakeschincariol/day-trader-skill: eleven Claude skills for US
// stocks (scanner, news, entry timer, exit planner, "Time Machine", budget,
// risk, broker, alerts, earnings, Congress's trades). Its one rule, coded as its
// files state it: the range of the first 15 minutes from 09:30 New York, entry
// on the first 5-minute close above the high (09:45 to 15:30), stop at the
// range midpoint, 2R, flat at 15:55, long only. Two years of 1-minute bars with
// each bar's spread: US100 +0.09R (359 trades, t 1.3), US500 +0.10R (370,
// t 1.4), US30 -0.05R, gold -0.14R, EUR/USD -0.04R, Bitcoin -0.46R, Ether
// -0.60R; together -0.21R over 2,723 trades (t -7.7). With a 1R target (the
// pack's worked example) the indices make +0.06R; the short mirror loses on
// both. The pack claims no edge (its example: 13 targets and 15 stops in 33
// signals), and the sixth and seventh studies found the same of other opening
// ranges. No setup added; the rule is in the forward test (daytrader-orb-2r,
// daytrader-orb-1r). Kept from the pack: its Time Machine (utils/timeMachine.js,
// MCP time_machine), a flat-by time on a plan (propose_trade holdMinutes) and
// its order of work (hermes/skills/fxorbit-day-trader).

// ── The thirteenth study (2026-12-25): trial books, and the desk's first trades ──
// Asked for: more paper trades, to get numbers. Twelve factory cells under its
// court (t 1.0 to 2.1 where 2.5 is asked) that still pass the Strategies page's
// backtest became trial books (strategyBook.js, t-*): four hourly (USD/JPY
// Keltner long, gold SuperTrend long, EUR/USD MACD short, GBP/USD squeeze
// short) and eight 4-hour crypto books. They trade a fifth of the risk per trade
// (riskScale, marketEngine.bookShare) and stay out of the other books' split.
// With about 3,000 cells tried, cells this good are what luck alone leaves: the
// point is the forward record, not the backtest.
// The same day Claude Code's own desk took four paper trades by chart reading and
// lost all four (-4.3R): three crypto shorts sent together into a rally (one idea,
// three positions) and a breakout long sent after two losses. The Time Machine
// had rated the shorts break-even to +0.13R and the long -0.29R; its 60-day pool
// was a falling market, so it leans with the drift. Since then the bridge refuses
// an outside plan while one is open or after two losses in a UTC day (team.js).
// 2026-12-26, asked for: trades on US100 and gold. Of ten more cells of the two
// markets, three pass the page's backtest and became trial books (t-us100-pull-1d,
// t-xau-trend-4h, t-xau-kelt-4h; t 1.4 to 2.1). Every hourly cell tried failed it
// (profit factor 1.12 to 1.18), so the faster trades there are the desk's, by the
// chart-desk and day-trader skills: US100 and gold are read first at each wake-up.
// Then the profit-factor bar itself: 21 cells of the two markets sit between 1.04
// and 1.2. Thirteen pass the page's other checks (recent 30% positive, 3 of 5
// periods); US100's hourly cells mostly do not: they lost on the recent bars. At a
// bar of 1.1, five that do not repeat an armed book became trial books (t-xau-kelt-1h,
// t-xau-d55-1h, t-xau-brk-4h, t-xau-inside-4h, t-us100-d55-1h), about 25 trades a
// month together on the backtest's count. Their t is 0.9 to 1.4: among 3,354 cells
// that is what chance leaves, and below 1.1 it falls under 1. The bar was lowered in
// the paper runner's settings only (backtestMinProfitFactor 1.1); the default is 1.2.

// ── The fourteenth study (2026-12-25): a weekly SPY call calendar (options) ──
// YouTube 1GX8bv1EaAA: every Friday sell the at-the-money SPY call about 60 days
// out, buy the same strike about 90 days out, close at +30% of the debit or the
// day before the short call expires, no stop. Its claim: 72% wins and +$9,790 on
// one contract from 2018 to 2026, before commissions and slippage.
// FX Orbit trades no options and no free source of past option prices exists, so
// the rule was priced by a model (social-lab scripts/study/calendar.mjs): S&P 500
// daily closes, implied volatility from the CBOE indices VIX, VIX3M and VIX6M,
// Black-Scholes with a flat smile. 524 Friday entries, July 2016 to December 2026:
//   before costs  74% wins, +$8,027, +0.045R a trade (the video's shape, about)
//   after costs   74% wins, +$3,520, +0.013R, largest fall $6,295, 7 of 11 years lost
//   t 0.69 counting every trade; about 0.3 for the trades that do not overlap
//   volatility 10% lower: -$1,881; 10% higher: +$10,900
//   Friday was the weakest entry day of five; 45/75 and 90/120 days both lost
// The win rate is the target's doing: seven small wins, then one loss of most of
// the debit. Nothing here separates the result from zero, and the answer turns
// on a pricing input the model cannot know to 10%. Not a book (no option prices,
// no option orders). It is on the forward test as calendar-6090, model-priced,
// counted when a trade closes: the first entries are in January 2027.

// ── The fifteenth study (2026-12-26): a trendline projection, a stop on the close, the night ──
// One YouTube interview (AVVM-FyewLg), three claims, each measured.
// 1. The trendline measured move (measuredMoveSignals, setup 'measured'): its
//    examples are nine charts that all reached the target. Through the factory:
//    258 cells (every market, 1H/4H/1D, long/short/both), no candidate, 58
//    positive after costs. Pooled, both ways: -0.05R a trade on daily bars (7,368
//    trades), -0.11R on 4H, -0.21R on 1H. Held to the end the target was reached
//    in 28 to 31% of trades and the stop in the rest. The interview's strongest
//    case (first pivot at the outer Bollinger band) lost a little less: daily,
//    held over the weekend, -0.003R (1,901 trades). Best single cell USD/JPY 1H
//    long, +0.15R, t 2.1: under the court's 2.5. The setup stays (Strategies page,
//    backtest tool) and the desk has it as a tool (measured_move): a level, not a rule.
// 2. "Stop on a candle close, not a wick" (backtestStrategy stopOnClose, a study
//    option): on the 42 researched books with 30+ trades, pooled +0.166R against
//    +0.157R with the stop on touch (8,535 and 9,096 trades), better in 23 of 42.
//    The worst trade went from -2.8R to -7.4R, and a loss no longer has a known
//    size, which the risk per trade depends on. Not adopted.
// 3. "The New York session is net negative, the rest of the day positive": two
//    years of 1-minute bars, the cash session against the hours outside it:
//    US100 -0.1% and +26.8%, US500 +0.4% and +21.0%, gold -11.1% and +43.5% (t 1.2
//    to 1.6 for the night). Traded (buy the 16:00 close, sell the 9:30 open) after
//    spread and financing: +0.024R a trade over 1,494, t 1.2. On the forward test
//    as `overnight`. No hour of the session stands out beyond chance.

// ── The sixteenth study (2026-12-26): a chart course's patterns ──────────────
// YouTube ul34Jfh-LOk, a momentum day trader's guide to reading a chart: candle
// anatomy, the hammer and the shooting star, doji, the bull flag (his main
// trade), the flat-top breakout, the ABCD, VWAP, EMA 9/20/200, volume on the
// pullback, several timeframes agreeing, daily levels and gaps. It claims no
// numbers for any of them. Measured on every market with priced financing:
// - Candles (the app's own detector, which already asks for a move to reverse),
//   the move in the pattern's direction, in ATR, less the market's drift: the
//   daily hammer +0.20 over 5 days (858 cases, t 3.7, 59% up) and +0.24 over 10;
//   the daily inverted hammer +0.13 over 10 (t 2.2); the daily bearish engulfing
//   +0.09 over 10 (t 2.2). On 4H nothing. On 1H the bullish ones point the wrong
//   way (hammer -0.13 over 10 bars, t -3.5). Forty-four lines were read, so only
//   the daily hammer is beyond what chance leaves.
// - Flag, flat top, ABCD (utils/pricePatterns.js, setups flag/flattop/abcd,
//   mirrored for the short side), through the factory: 774 cells, no candidate.
//   Pooled R a trade at 1:2.5: flag -0.25 (1H), -0.13 (4H), -0.02 (1D); flat top
//   -0.16, -0.12, -0.02; ABCD -0.20, -0.15, 0.00.
// - His filters. With the 200-bar EMA the 1H patterns lose less (-0.07 to -0.21
//   against -0.27 to -0.37). The second flag of a run is worse than the first on
//   4H (-0.22, -0.10) and daily (-0.05, 0.00), as he says. A low-volume pullback
//   is not better (4H: -0.16 quiet, -0.04 loud); the volume here is a tick count.
// The course trades small stocks on news, in the first minutes of the day, long
// only: none of that is these markets. The patterns are in chart_read as context
// and on the Strategies page as setups; none is armed. The daily hammer, bought
// at its close and sold five days later with a 3 ATR stop, is on the forward test
// (hammer-1d): as a trade after spread and financing on eight markets it made
// +0.045R over 163 trades (t 1.2), and lost on EUR/USD (-0.31R, 20 trades).

// ── The seventeenth study (2026-12-26): the same course at length ────────────
// YouTube BUCPPCXOHbs (1h31): body and wick size, the doji family, the topping
// tail, the hammer and its confirmation, the pullback traded candle over candle
// to the high of the day, EMA 9/20/200, VWAP, a MACD cross as the exit, whole
// and half figures, double tops, trendlines, gaps, and a 2:1 reward. No success
// rate for any pattern. Measured as the sixteenth (pricePatterns.candleShapes;
// the move over the next five bars in the shape's direction, in ATR, less drift):
// - Doji after a move, gravestone, dragonfly, topping tail, a small bar after
//   three long ones, double top and bottom, a round number tapped: 36 lines over
//   three timeframes, none beyond chance (the largest: the 1H double bottom the
//   wrong way, -0.09, t -2.7).
// - A hammer "confirmed" by a close above its high: on daily bars the move came
//   from the ones not yet confirmed (+0.19 over the next five bars, t 3.0) and
//   not from the confirmed ones (-0.03). Confirmation is the move already made.
// - The flag traded to the top of its run (setup flagtop, up to five bars of
//   pullback): once the entry bar has closed the top is as far as the stop in one
//   flag of twenty; those lost -0.46R on 1H (323 trades) and -0.12R on 4H (157).
// - MACD against the trade: flags lost -0.34R (1H) and -0.25R (4H) against -0.24R
//   and -0.12R with it. A touch of the 9-bar EMA changed nothing.
// The five pattern setups (measured, flag, flattop, abcd, flagtop) are on the
// forward test on 1H bars as pat-*: 21 rules.

// ── The eighteenth study (2026-12-26): the opening range as a book ───────────
// The forward test's opening-range rules were ahead after three days (6 to 12
// trades each), so the day-trader pack's rule was coded as a setup a book can
// arm (orb, above): 15-minute bars, the first close beyond the 09:30 New York
// bar, stop at its midpoint, 2R, flat at 15:45 through a per-trade flat-by time
// (flatAt: backtestStrategy closes at the last bar's close by then, the engine
// by maxHoldMs). Two years of 15-minute bars, the app's costs:
// - US100 long: 342 trades, +0.064R, t 1.0, profit factor 1.13, worst drawdown
//   16.1R. A quarter made it (+22.9R in 2025 Q2); the most recent 30% lost
//   -0.09R over 99 trades, so the page's own check refuses to arm it.
// - US100 short +0.04R (PF 1.08). US500 long -0.21R: the app's spread there is
//   0.28R of a midpoint stop. US30 -0.08R. Gold -0.12R long, -0.11R short.
//   EUR/USD -0.04R. Bitcoin -0.29R.
// - The four Reddit opening-range rules, whose forward results prompted this,
//   lost -0.10R to -0.13R over 1,500 to 3,000 trades in two years: three good
//   days are noise against that.
// Nothing armed. The setup is on the Strategies page and on the forward test
// (orb-15m, 22 rules), where it collects a record on real bars without a book.
//
// ── The nineteenth study (2026-12-26): published rules for gold and US100 ────
// Four research agents listed rules with a source and figures (papers, write-ups)
// for gold and US100, swing and intraday. 26 were run as published through one
// court (social-lab court.mjs and candidates.mjs): the app's costs, 60+ trades,
// t 2.5 or more, both halves and four of five periods positive, the latest 30%
// positive, and a long-only rule also against the same hold from any bar. By
// luck about 0.2 of 26 pass. Then the survivors on longer histories.
// - Passed, now setups with armed books (and the factory's two best cells of 5,676):
//   friday on gold: 278 trades in 19 years, +0.09R (2 ATR stop), t 3.9, profit
//   factor 1.98, worst drawdown 1.5R, 16 of 20 years, positive in 2007-13,
//   2014-19 and 2020-26. Thursdays outside the band made nothing (0.85-0.91:
//   0.00; over 1.00: -0.01 ATR), neighbouring bands less (0.88-0.97: t 2.8),
//   other weekdays nothing, and the rule lost on the S&P 500 (t -3.2), silver,
//   the euro and bitcoin. The band is the source's and was set on these years.
//   weakclose on US100: 346 trades in 10 years, +0.09R, t 3.5, profit factor
//   1.60, 9 of 10 years; on the Nasdaq 100 cash index since 2007 with the same
//   costs 696 trades, +0.07R, t 3.2, profit factor 1.36, 17 of 20 years, every
//   period positive (2023-26 the weakest: t 0.9; 2026 -2.9R). Against buying any
//   close with the same exit: t 2.7 and 3.1. Nothing on the S&P 500, the Dow,
//   gold, the euro or the yen; on 4-hour and hourly bars nothing. A quarter of
//   its entries are the dip book's days; the rest pass alone (265 trades, t 3.0).
// - Passed on five years, failed on fifteen: gold held through the Asian hours
//   (17:00 to 03:00 New York) made t 3.4 on the hourly bars of 2022-26, t 0.2
//   and -0.2 on 2012-16 and 2017-21, and +2.9 basis points (t 0.8) on 1-minute
//   bars at the real spread of 17:00, which is three times the app's.
// - Near miss, kept as the setup noise for the forward test: noise-area momentum
//   on US100. As published (turned round at the other band) t 1.8 over 13 years
//   of half-hour bars, the long side 2.2, losing in 2014-17; as a book with its
//   stop at the band +0.01R over 2,004 trades (t 0.7, profit factor 1.04).
// - Failed: gold's 12- and 24-month momentum (no better than always long, t 0.4
//   and 0.3 against it), January and the year-end (19 trades each), the London
//   breakout of the Asian range (t 1.1 over 11 years; +0.11R only in 2023-26,
//   the years its seller fitted), the last half-hour following the day on gold
//   and US100 (-0.09R and -0.12R after the spread), the half-hour predictor
//   (-0.08R), the short through London and New York (-0.24), US100's weekly
//   reversal (t -0.5), Turnaround Tuesday (no better than any day), expiry week,
//   the European-open hour, and the first five-minute candle (+0.08R, t 0.8).
// The Friday trade reads VIX over VIX3M from the bridge (/api/vol, server/vol.js,
// volCurve.js); without a figure for the day it does not trade.

const smaSeries = (v, n) => {
  const out = new Array(v.length).fill(null);
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    sum += v[i];
    if (i >= n) sum -= v[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
};
// sig[i] from bars 0..i only, once 200 bars of history are behind it.
const warmSignals = (bars, at) => {
  const sig = new Array(bars.length).fill(null);
  for (let i = 201; i < bars.length; i++) {
    const atr = atrAt(bars, i);
    if (atr > 0) sig[i] = at(i, atr) ?? null;
  }
  return sig;
};

// Pullback in a trend: EMA 50 above EMA 200 and price above the EMA 50; the bar
// dips to the EMA 20 and closes back above it, up on the bar. Mirrored for
// shorts. Stop 1.5 ATR.
export function emaPullSignals(bars) {
  const c = bars.map((b) => b.close);
  const e20 = emaSeries(c, 20);
  const e50 = emaSeries(c, 50);
  const e200 = emaSeries(c, 200);
  return warmSignals(bars, (i, atr) => {
    const b = bars[i];
    if (e50[i] > e200[i] && c[i] > e50[i] && b.low <= e20[i] && c[i] > e20[i] && c[i] > b.open) return { side: 'BUY', risk: 1.5 * atr };
    if (e50[i] < e200[i] && c[i] < e50[i] && b.high >= e20[i] && c[i] < e20[i] && c[i] < b.open) return { side: 'SELL', risk: 1.5 * atr };
    return null;
  });
}

// MACD(12, 26, 9) crossing its signal line on the trend's side of zero: up
// through it below zero with price above the 200-bar average (a dip ending in
// an uptrend), down through it above zero with price below the average.
// Stop 2 ATR.
export function macdSignals(bars) {
  const c = bars.map((b) => b.close);
  const fast = emaSeries(c, 12);
  const slow = emaSeries(c, 26);
  const macd = fast.map((x, i) => x - slow[i]);
  const line = emaSeries(macd, 9);
  const avg = smaSeries(c, 200);
  return warmSignals(bars, (i, atr) => {
    if (macd[i] > line[i] && macd[i - 1] <= line[i - 1] && macd[i] < 0 && c[i] > avg[i]) return { side: 'BUY', risk: 2 * atr };
    if (macd[i] < line[i] && macd[i - 1] >= line[i - 1] && macd[i] > 0 && c[i] < avg[i]) return { side: 'SELL', risk: 2 * atr };
    return null;
  });
}

// Bollinger squeeze: the bands (20, 2) were within 15% of their narrowest in
// 120 bars on the bar before, and this bar is the first close outside them.
// Stop 2 ATR.
export function squeezeSignals(bars) {
  const c = bars.map((b) => b.close);
  const mid = smaSeries(c, 20);
  const sq = smaSeries(c.map((x) => x * x), 20);
  const sd = mid.map((m, i) => (m == null ? null : Math.sqrt(Math.max(sq[i] - m * m, 0))));
  const width = mid.map((m, i) => (m == null ? null : (4 * sd[i]) / m));
  return warmSignals(bars, (i, atr) => {
    let narrow = Infinity;
    for (let k = i - 120; k < i; k++) narrow = Math.min(narrow, width[k]);
    if (!(width[i - 1] <= narrow * 1.15)) return null;
    if (c[i] > mid[i] + 2 * sd[i] && c[i - 1] <= mid[i - 1] + 2 * sd[i - 1]) return { side: 'BUY', risk: 2 * atr };
    if (c[i] < mid[i] - 2 * sd[i] && c[i - 1] >= mid[i - 1] - 2 * sd[i - 1]) return { side: 'SELL', risk: 2 * atr };
    return null;
  });
}

// Daily dip (r/Daytrading and r/algotrading, 2026): the close sits more than
// 2.5 average daily ranges (25 days) under the 10-day high and in the bottom
// 30% of its own bar. Long only, as posted. The post has no stop; DIP_STOP_ATR
// is the app's. Out on the first close above the bar before's high (SETUP_EXITS).
const DIP_STOP_ATR = 2;
export function dipSignals(bars) {
  const sig = new Array(bars.length).fill(null);
  for (let i = 25; i < bars.length; i++) {
    const atr = atrAt(bars, i);
    const c = bars[i];
    if (!(atr > 0) || !(c.high > c.low) || (c.close - c.low) / (c.high - c.low) >= 0.3) continue;
    let top = -Infinity;
    let range = 0;
    for (let k = i - 9; k <= i; k++) top = Math.max(top, bars[k].high);
    for (let k = i - 24; k <= i; k++) range += (bars[k].high - bars[k].low) / 25;
    if (c.close < top - 2.5 * range) sig[i] = { side: 'BUY', risk: DIP_STOP_ATR * atr };
  }
  return sig;
}

// Above the average (a "Claude + TradingView" course on YouTube, 2026): long on
// the first close above the 50-bar simple average, out on the first close under
// it (SETUP_EXITS). Long only, as taught. The course names no stop;
// SMA_STOP_ATR is the app's, and after a stop the next entry waits for a new cross.
export const SMA_LEN = 50;
const SMA_STOP_ATR = 3;
function smaAt(bars, i, n = SMA_LEN) {
  if (i < n - 1) return null;
  let sum = 0;
  for (let k = i - n + 1; k <= i; k++) sum += bars[k].close;
  return sum / n;
}
export function smaSignals(bars) {
  const sig = new Array(bars.length).fill(null);
  for (let i = SMA_LEN; i < bars.length; i++) {
    const atr = atrAt(bars, i);
    if (atr > 0 && bars[i].close > smaAt(bars, i) && bars[i - 1].close <= smaAt(bars, i - 1)) sig[i] = { side: 'BUY', risk: SMA_STOP_ATR * atr };
  }
  return sig;
}

// Trendline measured move (a futures trader's interview on YouTube, 2026, where
// it is called the "Little Rizzy"): after a drop and a bounce, a line over the
// two lower highs; the lowest low between them sits a distance D under that
// line; the next leg is expected to reach D under that low. Mirrored for a rise.
// Coded as: the second swing high is confirmed (MEASURED_SWING bars after it),
// it is lower than the one before, and the close is still under the line. Stop
// beyond that second high plus a quarter ATR; target the projection, so each
// signal carries its own reward (rr), at least 1x the risk as taught. Only the
// first two lower highs of a run: by the third setup "the move is tired".
// `band` records whether the first pivot stood at or beyond the outer Bollinger
// band (20, 2), which the interview calls the strongest case; the rule trades both.
// Left out: the exit on a close back across the line (the stop above the second
// high stands in for it), and anything drawn by eye.
export const MEASURED_SWING = 3;
export function measuredMoveSignals(bars) {
  const sig = new Array(bars.length).fill(null);
  const k = MEASURED_SWING;
  const c = bars.map((b) => b.close);
  const mid = smaSeries(c, 20);
  const sq = smaSeries(c.map((x) => x * x), 20);
  const band = (i, up) => (mid[i] == null ? null : mid[i] + (up ? 2 : -2) * Math.sqrt(Math.max(sq[i] - mid[i] * mid[i], 0)));
  const pts = { high: [], low: [] };
  for (const p of swingPoints(bars, k)) {
    const list = pts[p.kind];
    list.push(p);
    const i = p.i + k; // the bar that confirms the swing: nothing after it is read
    const atr = atrAt(bars, i);
    const [a, b] = [list[list.length - 2], p];
    const up = p.kind === 'low'; // higher lows: a rise, bought; lower highs: a drop, sold
    const dir = up ? 1 : -1;
    if (!a || !(atr > 0) || !((b.price - a.price) * dir > 0)) continue;
    const run = [list[list.length - 3], list[list.length - 4]];
    if (run[0] && run[1] && (a.price - run[0].price) * dir > 0 && (run[0].price - run[1].price) * dir > 0) continue; // the third setup of a run, or later
    const line = (x) => a.price + ((b.price - a.price) * (x - a.i)) / (b.i - a.i);
    let e = a.i;
    for (let x = a.i; x <= b.i; x++) if (up ? bars[x].high > bars[e].high : bars[x].low < bars[e].low) e = x;
    const extreme = up ? bars[e].high : bars[e].low;
    const distance = (extreme - line(e)) * dir;
    const entry = c[i];
    if (!(distance >= atr) || !((entry - line(i)) * dir > 0)) continue; // a flat pattern, or price already back across the line
    const target = extreme + dir * distance;
    const risk = Math.max((entry - b.price) * dir + 0.25 * atr, 0.5 * atr);
    const rr = ((target - entry) * dir) / risk;
    if (!(rr >= 1)) continue;
    const edge = band(a.i, !up);
    sig[i] = {
      side: up ? 'BUY' : 'SELL', risk, rr: +Math.min(rr, 20).toFixed(2), target, distance,
      line: [{ time: a.time, price: a.price }, { time: b.time, price: b.price }],
      extreme: { time: bars[e].time, price: extreme },
      band: edge != null && (a.price - edge) * dir <= 0,
    };
  }
  return sig;
}

// The newest measured move in the last `within` closed bars and what became of it:
// 'open' (neither level reached since), 'target' or 'stopped'. For the desk's
// measured_move tool (server/mcp.js); null when there is none.
export function measuredMoveRead(bars, within = 60) {
  const sig = measuredMoveSignals(bars);
  for (let i = bars.length - 1; i >= Math.max(0, bars.length - within); i--) {
    const s = sig[i];
    if (!s) continue;
    const dir = s.side === 'BUY' ? 1 : -1;
    const entry = bars[i].close;
    const stop = entry - dir * s.risk;
    let status = 'open';
    for (let j = i + 1; j < bars.length && status === 'open'; j++) {
      if (dir > 0 ? bars[j].low <= stop : bars[j].high >= stop) status = 'stopped';
      else if (dir > 0 ? bars[j].high >= s.target : bars[j].low <= s.target) status = 'target';
    }
    return { ...s, time: bars[i].time, entry, stop, status, barsAgo: bars.length - 1 - i, last: bars[bars.length - 1].close };
  }
  return null;
}

// Weak-close reversal (internal bar strength: Pagonidis, 2013; Quantpedia's
// 2013-2026 follow-up found the buying side held; the nineteenth study): buy a
// close in the bottom fifth of its own bar, out on the first close in the top
// fifth (SETUP_EXITS). Long only: the selling side decayed. The sources name no
// stop; WEAK_STOP_ATR is the app's.
const WEAK_CLOSE = 0.2;
const STRONG_CLOSE = 0.8;
const WEAK_STOP_ATR = 2;
const barStrength = (b) => (b.high > b.low ? (b.close - b.low) / (b.high - b.low) : 0.5);
export function weakCloseSignals(bars) {
  const sig = new Array(bars.length).fill(null);
  for (let i = 1; i < bars.length; i++) {
    const atr = atrAt(bars, i);
    if (atr > 0 && barStrength(bars[i]) < WEAK_CLOSE) sig[i] = { side: 'BUY', risk: WEAK_STOP_ATR * atr };
  }
  return sig;
}

// A setup whose rule names its own way out: (bars, j) is true when a trade is
// closed at bar j's close. Such a book has no target; its stop stays.
const SETUP_EXITS = {
  dip: (bars, j) => j > 0 && bars[j].close > bars[j - 1].high,
  sma50: (bars, j) => j >= SMA_LEN - 1 && bars[j].close < smaAt(bars, j),
  weakclose: (bars, j) => barStrength(bars[j]) > STRONG_CLOSE,
};
export const setupExit = (book) => SETUP_EXITS[bookSetup(book)] ?? null;

// The only places the study supports a trade: what the signal desk trades when
// no strategy is picked, and all that auto-trade acts on.
const TURTLE_LONG = { setup: 'donchian55', directions: ['bull'], rr: 2.5 };
export const PLAYBOOK = [
  {
    symbols: ['XAU/USD'], tf: '1D', book: TURTLE_LONG, name: '55-day breakout, long only',
    evidence: '153 trades in 19 years made +0.13R each after costs (t 2.6), up in 15 of 20 years.',
  },
  {
    symbols: ['BTC/USD', 'ETH/USD', 'SOL/USD'], tf: '1D', book: TURTLE_LONG, name: '55-day breakout, long only',
    evidence: '107 trades on three coins since 2015 made +0.56R each (t 3.3). Few trades, and the three coins move together.',
  },
];
export const playbookFor = (symbol, tf) => PLAYBOOK.find((p) => p.tf === tf && p.symbols.includes(symbol)) ?? null;
// What the study says about a market, for the page.
export function studyNote(symbol, tf) {
  const here = playbookFor(symbol, tf);
  if (here) return `Tested rule for ${symbol} on ${tf}: ${here.name}. ${here.evidence} Support, not proof.`;
  const other = PLAYBOOK.find((p) => p.symbols.includes(symbol));
  if (other) return `No rule tested has an edge on ${symbol} ${tf} after costs. The one that does is on ${other.tf}: ${other.name}.`;
  return `No rule tested has an edge on ${symbol} after costs: 22 rules, long and short, 5 to 19 years of history. A signal here is practice.`;
}

// ── Opening-range breakout on 15-minute bars ────────────────────────────────
// The day-trader pack's rule (github.com/jakeschincariol/day-trader-skill) as a
// book can trade it: the range is the 09:30 New York bar; in on the first later
// bar that closes above its high (below its low for a sale), no later than
// 15:30; stop at the range's midpoint; one trigger a day each way; flat at 15:45 (flatAt).
// The pack triggers on 5-minute closes: FX Orbit keeps 15-minute history, so the
// trigger is a 15-minute close, measured as such (the eighteenth study).
const NY_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit' });
const nyOffsets = new Map(); // UTC day → minutes to add for New York: one Intl call a day
export function nyMinute(sec) {
  const day = Math.floor(sec / 86400);
  let off = nyOffsets.get(day);
  // Noon UTC is 07:00 or 08:00 there; the clocks change on a Sunday morning, when nothing trades.
  if (off == null) { off = (Number(NY_HOUR.format(new Date((day * 86400 + 43200) * 1000))) - 12) * 60; nyOffsets.set(day, off); }
  return ((((sec % 86400) / 60 + off) % 1440) + 1440) % 1440;
}
const ORB_OPEN = 570; // 09:30
const ORB_LAST = 915; // a bar starting 15:15 closes at 15:30, the last that may enter
const ORB_FLAT = 945; // 15:45, a 15-minute bar's close (the pack says 15:55)
export function orbSignals(bars) {
  const sig = new Array(bars.length).fill(null);
  let range = null; // today's opening bar, and which sides have triggered
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const m = nyMinute(b.time);
    if (m >= ORB_OPEN && m < ORB_OPEN + 15) { range = { high: b.high, low: b.low, at: b.time, done: {} }; continue; }
    if (!range || b.time - range.at > 7 * 3600) { range = null; continue; }
    if (m > ORB_LAST) continue;
    const side = b.close > range.high ? 'BUY' : b.close < range.low ? 'SELL' : null;
    if (!side || range.done[side]) continue;
    range.done[side] = true; // one trigger a day each way, taken or refused
    const risk = Math.abs(b.close - (range.high + range.low) / 2);
    // The pack's refusal: a stop under 0.05% of the price is too tight for the spread.
    if (risk >= b.close * 0.0005) sig[i] = { side, risk, flatAt: b.time + (ORB_FLAT - m) * 60 };
  }
  return sig;
}

// The gold Friday trade (a 2026 write-up, "The Friday Gold Trade"; the nineteenth
// study): on daily bars, buy Thursday's close and sell Friday's, only when
// Thursday's VIX is 0.91 to 1.00 of the three-month VIX (volCurve: the CBOE
// closes at 16:15 New York, the gold day at 17:00). The write-up has no stop;
// FRIDAY_STOP_ATR is the app's. Out five minutes before Friday's close (flatAt).
const FRIDAY_BAND = [0.91, 1.0];
const FRIDAY_STOP_ATR = 2;
export function fridaySignals(bars) {
  const sig = new Array(bars.length).fill(null);
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (b.time - bars[i - 1].time < 72000) continue; // daily bars only
    // A daily bar opens at 22:00 or 23:00 UTC the evening before its session, or at midnight.
    const day = new Date((b.time + 21600) * 1000);
    if (day.getUTCDay() !== 4) continue;
    const ratio = volRatio(day.toISOString().slice(0, 10));
    const atr = atrAt(bars, i);
    if (atr > 0 && ratio >= FRIDAY_BAND[0] && ratio <= FRIDAY_BAND[1]) sig[i] = { side: 'BUY', risk: FRIDAY_STOP_ATR * atr, flatAt: b.time + 2 * 86400 - 3900 };
  }
  return sig;
}

// Noise-area momentum (Zarattini, Aziz and Barbon, "Beat the Market", 2024; the
// nineteenth study), on bars of 30 minutes or less: at each half-hour from 10:00
// to 15:30 New York, buy a close above the upper band, sell one below the lower.
// Upper band = the higher of today's 09:30 open and yesterday's 16:00 close, plus
// the average move since the open at that time of day over the 14 sessions
// before; the lower band mirrors it. Stop at the other band as it stood at the
// entry (the paper turns the trade round there at a half-hour close); no target; flat at 16:00.
const NOISE_DAYS = 14;
const NOISE_RR = 10; // no target in the paper: out of reach within a session
export function noiseSignals(bars) {
  const sig = new Array(bars.length).fill(null);
  let step = Infinity;
  for (let i = 1; i < Math.min(bars.length, 50); i++) step = Math.min(step, bars[i].time - bars[i - 1].time);
  if (!(step <= 1800) || 1800 % step) return sig;
  const moves = new Map(); // a bar's closing minute → the last 14 sessions' |close / open - 1|
  let open = null;
  let prior = null;
  let lastClose = null;
  let today = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const start = nyMinute(b.time);
    const m = start + step / 60;
    if (start === 570) { // the 09:30 bar: yesterday's moves join the averages
      for (const [k, v] of today) {
        const list = moves.get(k) ?? [];
        list.push(v);
        if (list.length > NOISE_DAYS) list.shift();
        moves.set(k, list);
      }
      today = [];
      open = b.open;
      prior = lastClose;
    }
    if (open == null || m <= 570 || m > 960) continue;
    today.push([m, Math.abs(b.close / open - 1)]);
    if (m === 960) { lastClose = b.close; open = null; continue; }
    const list = moves.get(m);
    if (!prior || list?.length !== NOISE_DAYS || m < 600 || m % 30) continue;
    const noise = list.reduce((a, x) => a + x, 0) / NOISE_DAYS;
    const upper = Math.max(open, prior) * (1 + noise);
    const lower = Math.min(open, prior) * (1 - noise);
    const side = b.close > upper ? 'BUY' : b.close < lower ? 'SELL' : null;
    if (side) sig[i] = { side, risk: side === 'BUY' ? b.close - lower : upper - b.close, rr: NOISE_RR, flatAt: b.time + step + (960 - m) * 60 };
  }
  return sig;
}

const SIGNAL_SETUPS = {
  insidebar: insideBarSignals, read: readSignals, donchian55: donchian55Signals,
  emapull: emaPullSignals, macd: macdSignals, squeeze: squeezeSignals, dip: dipSignals, sma50: smaSignals,
  measured: measuredMoveSignals,
  // A chart course's three continuation patterns (utils/pricePatterns.js).
  flag: flagSignals, flattop: flatTopSignals, abcd: abcdSignals, flagtop: flagTopSignals,
  orb: orbSignals,
  friday: fridaySignals, noise: noiseSignals, weakclose: weakCloseSignals,
};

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
    // A setup that names its own target passes its reward multiple along (rr).
    // And a day trade its flat-by time (flatAt, unix seconds).
    return s ? { side: s.side, risk: s.risk, kind: setup, ...(s.rr ? { rr: s.rr } : {}), ...(s.flatAt ? { flatAt: s.flatAt } : {}) } : null;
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

