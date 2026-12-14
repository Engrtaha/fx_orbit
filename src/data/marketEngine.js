// ── FxOrbit simulated market engine ──────────────────────────────────────────
// Generates realistic candle history per pair and streams live ticks via a
// tiny pub/sub. Data is simulated client-side; anchors sit near real market
// levels so the terminal feels alive without an API key.

import {
  accountBalance, contractSize, inAccount, isTradingPaused, loadSettings, saveSettings, stopTradingForToday, UNIVERSE, loadStrategies, saveStrategies,
} from './settings';
import { ADX, ChandelierExit, DonchianChannels, KeltnerChannels, SuperTrend } from 'trading-signals';
import { bookSetup, isReversalBook, strategyMaxHoldMs, strategyRewardRisk } from '../utils/riskReward';
import { swapCost } from './costs';
import { tradeR } from '../utils/tradeStats';

export const TIMEFRAMES = ['1m', '5m', '15m', '1H', '4H', '1D'];

const TF_MINUTES = { '1m': 1, '5m': 5, '15m': 15, '1H': 60, '4H': 240, '1D': 1440 };

// closeTrade pays `pips * lots * pipValueUsd(symbol)`. A flat 0.1 lot at the old
// universal $10/pip turned a 237-point US100 stop into a $237 loss on a $126
// account; sizing off the stop and the instrument's own pip value instead makes
// every stop-out cost the user's Risk Per Trade setting of equity.
// The floor is fractional on purpose: at 0.01 lot ($0.10/pip) a $126 account
// risking 2% ($2.52) was overridden by any stop wider than 25 pips, and a
// BTC/USD volatility stop is several hundred — one trade lost $50–80 and one
// target paid $200, the "best trade" of an account that should risk $2.52.
const MIN_LOTS = 0.000001;
// Only for a size asked without an instrument (no contract to read): the old
// flat $10/pip model and its 10-lot ceiling.
const MAX_LOTS = 10;
const PIP_VALUE_PER_LOT = 10;
// With an instrument, the ceiling is exposure, not a lot count — 10 lots is
// $1M of EUR/USD but 10 DOGE. A paper-thin stop may not lever the account past
// this multiple of equity, whatever the risk maths asks for.
const MAX_LEVERAGE = 30;
const EMA_FAST = 9;
const EMA_SLOW = 21;

const HISTORY_RETRY_MS = 30_000;

// Bars are bucketed on epoch-aligned boundaries (see genHistory), so the wall
// clock alone says when the running candle closes: 4H bars at 00/04/08… UTC
// and daily bars at midnight UTC.
export const tfPeriodMs = (tf) => (TF_MINUTES[tf] ?? 1) * 60000;

export const barCloseIn = (tf, now = Date.now()) => {
  const period = tfPeriodMs(tf);
  return period - (now % period);
};

const CCY_COLORS = {
  EUR: ['#3b82f6', '#6366f1'], USD: ['#10b981', '#0d9488'], GBP: ['#8b5cf6', '#d946ef'],
  JPY: ['#f43f5e', '#fb7185'], CHF: ['#ef4444', '#f59e0b'], AUD: ['#f59e0b', '#f97316'],
  NZD: ['#eab308', '#ca8a04'], CAD: ['#dc2626', '#f97316'], XAU: ['#fbbf24', '#d97706'],
  XAG: ['#94a3b8', '#64748b'],
  BTC: ['#f7931a', '#d97706'], ETH: ['#8b9df0', '#6366f1'], SOL: ['#14f195', '#0ea5e9'],
  BNB: ['#f0b90b', '#b45309'], XRP: ['#60a5fa', '#64748b'], DOGE: ['#c2a633', '#926e2a'],
  ADA: ['#3468d1', '#6366f1'],
};
export const ccyGradient = (code) => CCY_COLORS[code] ?? ['#64748b', '#475569'];

export const SESSIONS = [
  { name: 'Sydney',    utc: [21, 6] },
  { name: 'Tokyo',     utc: [0, 9]  },
  { name: 'London',    utc: [8, 17] },
  { name: 'New York',  utc: [13, 22] },
];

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

// FX and the index CFDs trade 24/5: the tape stops when New York closes on
// Friday (22:00 UTC) and prints again when Sydney opens on Sunday. Whatever the
// feed shows in between is Friday's last print, not a live price. Crypto is the
// exception — `alwaysOpen` instruments keep trading straight through the
// weekend, so the close is decided per symbol, never for the book as a whole.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const reopenLabel = (d) => (d
  ? `${WEEKDAYS[d.getUTCDay()]} ${String(d.getUTCHours()).padStart(2, '0')}:00 UTC`
  : '');

export function marketClosed(now = new Date()) {
  const day = now.getUTCDay();
  const hour = now.getUTCHours();
  const closed = (day === 5 && hour >= 22) || day === 6 || (day === 0 && hour < 22);
  if (!closed) return { closed: false, reopensAt: null };
  const reopensAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 22));
  reopensAt.setUTCDate(reopensAt.getUTCDate() + (day === 5 ? 2 : day === 6 ? 1 : 0));
  return { closed: true, reopensAt };
}

// The weekend window only binds instruments that actually shut. Crypto pairs
// carry `alwaysOpen` in the universe catalog and stay live Saturday to Sunday.
export function symbolMarketClosed(symbol, now = new Date()) {
  const def = UNIVERSE.find((d) => d.symbol === symbol);
  if (def?.alwaysOpen) return { closed: false, reopensAt: null };
  return marketClosed(now);
}

export const fmt = (v, d) =>
  v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function genHistory(def, tfMin, anchor) {
  const rng = seededRand(hashStr(`${def.symbol}:${tfMin}`));
  const count = 300;
  const step = tfMin * 60;
  const end = Math.floor(Date.now() / 1000 / step) * step;
  const volC = def.vol * Math.sqrt(tfMin);
  const candles = [];
  let price = anchor * (1 + (rng() - 0.5) * 0.012);
  for (let i = count - 1; i >= 0; i--) {
    const open = price;
    const close = open * (1 + (rng() - 0.5) * 2 * volC);
    const high = Math.max(open, close) * (1 + rng() * volC * 0.7);
    const low = Math.min(open, close) * (1 - rng() * volC * 0.7);
    const volume = Math.round(90 + rng() * 240 + (Math.abs(close - open) / volC) * 180);
    candles.push({ time: end - i * step, open, high, low, close, volume });
    price = close;
  }
  const k = anchor / candles[candles.length - 1].close;
  return candles.map((c) => ({
    ...c,
    open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k,
  }));
}

function calcRsi(closes, period = 14) {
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

// Crypto volume is fractions of a coin per minute: rounding to integers made it 0.
const vol4 = (v) => (Number.isFinite(Number(v)) ? +Number(v).toFixed(4) : 0);
const STRATEGY_DEFAULT_RR = 2.5;
const CURRENCY_GROUPS = new Set(['Major', 'Cross', 'Exotic', 'Metal']);
// The News desk exists to trade releases, so the news pause does not apply to
// a trade the user places from it (source 'News AI', newsEngine.NEWS_SOURCE;
// not imported: newsEngine imports this module).
const pausedByNews = (source) => source !== 'News AI';
// The newest bar is still forming and opened within the last two minutes, so
// the bar before it has only just closed.
const freshClose = (bars) => bars.length > 1 && Date.now() / 1000 - bars[bars.length - 1].time <= 120;
const TREND_STOP_ATR = 1.4;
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
// Pass thresholds. Common practice, not a standard: at least ~30 trades before
// a result means anything, and a profit factor comfortably above 1 (a PF of
// 1.01 is noise). Both are settings (backtestMinTrades, backtestMinProfitFactor).
export const MIN_BACKTEST_TRADES = 30;
export const MIN_BACKTEST_PF = 1.2;
// Share of the history held back: the rule must also make money on the most
// recent 30% of bars, not just on the history as a whole.
export const OUT_OF_SAMPLE = 0.3;
// Rolling-window consistency: the history is cut into WALK_WINDOWS consecutive
// periods and the rule must make money in at least MIN_POSITIVE_WINDOWS of them
// (a setting). The rules have no fitted parameters, so this is a stability
// check across market regimes, not walk-forward optimisation.
export const WALK_WINDOWS = 5;
export const MIN_POSITIVE_WINDOWS = 3;
// Bumped when the gate gets stricter: a pass recorded by an older gate no
// longer arms a book, which then shows "Needs backtest" until it is re-run.
// 2 = rolling windows (and long history where the bridge has it).
export const BACKTEST_VERSION = 2;
// Forward test: once an armed book has FORWARD_MIN_TRADES live paper trades,
// their average R is compared with what its backtest promised. More than
// FORWARD_Z standard errors below it, and the book is disarmed — the live
// market is not paying what the history did.
export const FORWARD_MIN_TRADES = 20;
export const FORWARD_Z = -2;

// rs: the book's live results in R since its backtest. Pure, for the page too.
export function forwardVerdict(backtest, rs) {
  const n = rs.length;
  const avgR = n ? rs.reduce((a, r) => a + r, 0) / n : 0;
  const base = { n, avgR: +avgR.toFixed(3), expectedR: backtest?.avgR ?? null };
  if (n < FORWARD_MIN_TRADES || !(backtest?.sdR > 0) || backtest?.avgR == null) return { ...base, status: 'collecting', z: null };
  const z = (avgR - backtest.avgR) / (backtest.sdR / Math.sqrt(n));
  return { ...base, z: +z.toFixed(2), status: z < FORWARD_Z ? 'below' : 'in-line' };
}

// EMA fast/slow cross completed on closed bar i (from i-1 to i).
export function emaCrossAt(fast, slow, i) {
  if (i < 1 || fast[i] == null || slow[i] == null) return null;
  if (fast[i - 1] <= slow[i - 1] && fast[i] > slow[i]) return 'BUY';
  if (fast[i - 1] >= slow[i - 1] && fast[i] < slow[i]) return 'SELL';
  return null;
}

// Deterministic RNG (mulberry32), so a reshuffle gives the same answer twice.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The backtest's max drawdown is one ordering of its trades. Reshuffling them
// shows how deep it could have gone by bad luck alone: the 95th-percentile
// drawdown across `runs` orderings. Fewer than ~200 trades make the tail
// unreliable, which `reliable` says.
export function monteCarloDrawdown(trades, { runs = 1000, seed = 7 } = {}) {
  const rs = trades.map((t) => t.R);
  if (rs.length < 2) return { p95DrawdownR: 0, runs: 0, reliable: false };
  const rand = seededRandom(seed);
  const dds = [];
  for (let n = 0; n < runs; n++) {
    const order = rs.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    let total = 0;
    let peak = 0;
    let dd = 0;
    for (const r of order) { total += r; peak = Math.max(peak, total); dd = Math.max(dd, peak - total); }
    dds.push(dd);
  }
  dds.sort((a, b) => a - b);
  return { p95DrawdownR: +dds[Math.floor(0.95 * (dds.length - 1))].toFixed(2), runs, reliable: rs.length >= 200 };
}

// The book's stored backtest passed for the rule it trades now. Not so for a
// legacy book whose setup was re-read from its text, or a filter toggled
// without a rerun: such a book stays armed but must not trade.
export const backtestCovers = (book) => !!book?.backtest?.passed
  && (book.backtest.version ?? 1) >= BACKTEST_VERSION
  && (!book.backtest.setup || book.backtest.setup === bookSetup(book))
  && !!book.backtest.adxFilter === !!book.adxFilter
  && !!book.backtest.chandelier === !!book.chandelier
  && (book.backtest.sessions ?? '') === sessionKey(book);

// Per-bar indicator series a trend or breakout book's entry reads. ADX and
// Donchian come from trading-signals (checked against Tulip Indicators); EMA and
// ATR stay the engine's own so existing stops and crosses are unchanged.
export function entrySeries(book, bars) {
  const out = {};
  const setup = bookSetup(book);
  const hlc = (c) => ({ high: c.high, low: c.low, close: c.close });
  if (setup === 'supertrend') {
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

function emaSeries(closes, period) {
  if (!closes.length) return [];
  const k = 2 / (period + 1);
  const out = [closes[0]];
  for (let i = 1; i < closes.length; i++) out.push(closes[i] * k + out[i - 1] * (1 - k));
  return out;
}


// Collaborators share one archive (data/fxorbit.db through git), so two machines
// counting T-001, T-002… would mint the same id and one trade would overwrite
// the other. Time + randomness is unique without coordination and still sorts
// by open time.
export const newTradeId = () =>
  `T-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5).padEnd(3, '0')}`.toUpperCase();

class MarketEngine {
  constructor() {
    this.listeners = new Set();
    this.timer = null;
    this.tickCount = 0;
    this.states = new Map();
    this.defs = new Map(UNIVERSE.map((d) => [d.symbol, d]));
    this.trades = [];
    // Bumped whenever the trade book changes (open, close, restore, booked
    // signal). The engine emits on every price tick; pages whose numbers come
    // only from the book compare this and skip the recompute.
    this.tradesVersion = 0;
    this.strategyOpen = new Map(); // `${strategyId}:${symbol}` -> tradeId
    this.autoOpen = new Map();     // symbol -> tradeId
    this.strategies = loadStrategies();
    this.started = false;
  }

  createState(def) {
    const rng = seededRand(hashStr(def.symbol + '@day'));
    const dayOpen = def.price * (1 + (rng() - 0.5) * 0.009);
    const state = {
      ...def,
      mid: def.price,
      dir: 0,
      dayOpen,
      dayHigh: Math.max(dayOpen, def.price) * 1.0004,
      dayLow: Math.min(dayOpen, def.price) * 0.9996,
      spark: [],
      candlesByTf: new Map(),
      rsi: 50, momentum: 0, score: 0, signal: 'NEUTRAL', confidence: 54,
      detailKey: '', detail: null,
      tv: false,
      lastLiveMid: null,
      // Timeframes whose bars came from the feed. Any other timeframe in
      // candlesByTf is the seeded random walk (see getCandles).
      liveTfs: new Set(),
    };
    const m1 = genHistory(def, 1, def.price);
    state.candlesByTf.set('1m', m1);
    state.liveCandle = m1[m1.length - 1];
    state.mid = state.liveCandle.close;
    state.spark = m1.slice(-90).map((c) => c.close);
    this.derive(state);
    return state;
  }

  start() {
    if (this.started) return;
    this.started = true;
    const settings = loadSettings();
    for (const sym of settings.pairs) {
      const def = this.defs.get(sym);
      if (def && !this.states.has(sym)) this.states.set(sym, this.createState(def));
    }
    // Paint immediately: without this the first snapshot only arrives from
    // tick() 900ms later, so a hard reload of #/charts renders nothing and
    // #/signals shows a Generate button that silently does nothing.
    this.emit();
    if (!this.timer) this.timer = setInterval(() => this.tick(), 900);
  }
  applyUniverse(symbols) {
    const next = new Set(symbols);
    for (const sym of [...this.states.keys()]) {
      if (next.has(sym)) continue;
      // Exits are only checked for live states, so an open trade left behind here
      // could never hit its TP/SL. Close it at the last real price while its state
      // — and therefore its pip size — is still available. With no live price the
      // walk's mark is fiction, so it closes flat at entry.
      const s = this.states.get(sym);
      for (const t of this.trades) {
        if (t.status === 'open' && t.symbol === sym) this.closeTrade(t, s.tv ? s.mid : t.entry, 'Pair disabled');
      }
      this.states.delete(sym);
    }
    for (const sym of next) {
      const def = this.defs.get(sym);
      if (def && !this.states.has(sym)) this.states.set(sym, this.createState(def));
    }
    saveSettings({ pairs: [...next] });
    this.emit();
  }

  derive(s) {
    const c = s.liveCandle;
    s.bid = c.close - (s.spread * s.pip) / 2;
    s.ask = c.close + (s.spread * s.pip) / 2;
    s.change = c.close - s.dayOpen;
    s.changePct = (s.change / s.dayOpen) * 100;
  }

  refreshIndicators(s) {
    const m1 = s.candlesByTf.get('1m');
    if (!m1 || !m1.length) return;
    s.liveCandle = m1[m1.length - 1];
    const closes = m1.map((c) => c.close);
    const next = s.liveCandle.close;
    s.rsi = calcRsi(closes);
    const back = closes[closes.length - 11] ?? closes[0];
    s.momentum = ((next - back) / back) * 100;

    // RSI past 75 / under 25 is stretched, not strong: it used to add the full
    // two trend points there, so RSI 88 read as a high-confidence LONG at
    // exactly the spot a reversal is likeliest. A stretched reading now adds
    // nothing; the reversal detector decides whether it actually turned.
    const score =
      (s.rsi >= 75 ? 0 : s.rsi > 65 ? 2 : s.rsi > 55 ? 1 : 0) +
      (s.rsi <= 25 ? 0 : s.rsi < 35 ? -2 : s.rsi < 45 ? -1 : 0) +
      (s.momentum > 0.05 ? 2 : s.momentum > 0.015 ? 1 : 0) +
      (s.momentum < -0.05 ? -2 : s.momentum < -0.015 ? -1 : 0);
    s.score = score;
    s.signal =
      score >= 3 ? 'STRONG BUY' : score >= 1 ? 'BUY'
      : score <= -3 ? 'STRONG SELL' : score <= -1 ? 'SELL' : 'NEUTRAL';
    s.confidence = Math.min(97, 54 + Math.abs(score) * 10);
  }

  tick() {
    this.tickCount += 1;
    const cadence = this.tickCount % 8 === 0;
    // Open losses count toward the daily limit, so it can trip with nothing new
    // being opened; checked every few seconds, not every tick.
    if (cadence) this.checkDailyLoss();
    const nowSec = Math.floor(Date.now() / 1000);
    for (const s of this.states.values()) {
      if (s.tv) {
        // Price is driven by the TradingView feed; tick() only runs the
        // trade/strategy bookkeeping on top of the realtime candles.
        this.refreshIndicators(s);
        this.closeWeekendPositions(s);
        // s.tv is also set by a higher-timeframe backfill, before any live 1m
        // price exists; s.mid is then still the catalog seed, and exits or fills
        // against it book phantom SL/TP hits on restored trades.
        const live = this.lastLivePrice(s);
        if (live != null && this.bookOpenFor(s)) {
          this.checkTradeExits(s, live);
          this.maybeAutoTrade(s);
          if (cadence) { this.trailStops(s); this.checkStrategies(s); }
        }
        continue;
      }
      const stepVol = s.vol * 0.12;
      const prev = s.liveCandle.close;
      const next = Math.max(prev * (1 + (Math.random() - 0.5) * 2 * stepVol), s.pip * 10);
      s.dir = next > prev ? 1 : next < prev ? -1 : 0;
      for (const [tf, arr] of s.candlesByTf) {
        const last = arr[arr.length - 1];
        last.close = next;
        if (next > last.high) last.high = next;
        if (next < last.low) last.low = next;
        last.volume += Math.round(2 + Math.random() * 14);
        // Bars roll on the wall clock, like the real feed and the countdown do.
        // Adding a bar every 8 ticks advanced simulated time ~8x faster than the
        // clock, so the chart painted bars minutes into the future.
        const step = TF_MINUTES[tf] * 60;
        const bucket = nowSec - (nowSec % step);
        if (bucket > last.time) {
          arr.push({
            time: bucket,
            open: last.close,
            high: last.close * 1.00002,
            low: last.close * 0.99998,
            close: last.close,
            volume: Math.round(60 + Math.random() * 140),
          });
          if (arr.length > 320) arr.shift();
        }
      }
      s.mid = next;
      s.dayHigh = Math.max(s.dayHigh, next);
      s.dayLow = Math.min(s.dayLow, next);
      s.spark.push(next);
      if (s.spark.length > 90) s.spark.shift();

      this.refreshIndicators(s);
      this.derive(s);
      // No trade management here: this is the random walk, not a market. After a
      // reload the walk starts from the catalog seed, so acting on that price
      // would book phantom TP/SL hits. Open trades wait for the live feed;
      // openTrade() already refuses to open one without it.
    }
    this.emit();
  }

  // Normal entries and TP/SL management stop while the tape is shut. Weekend
  // liquidation is separate: it uses the last live print, never the random walk.
  // Crypto instruments never shut, so the check is per symbol.
  bookOpenFor(s) {
    return s.alwaysOpen ? true : !marketClosed().closed;
  }

  lastLivePrice(s) {
    if (Number.isFinite(s?.lastLiveMid) && s.lastLiveMid > 0) return s.lastLiveMid;
    // Tests and direct feed ticks can mark a state live without a 1m history.
    // A higher-timeframe backfill alone must not turn the seeded mid into a fill.
    return s?.tv && s.liveTfs.size === 0 && Number.isFinite(s.mid) && s.mid > 0 ? s.mid : null;
  }

  closeWeekendPositions(s) {
    if (symbolMarketClosed(s.symbol).closed === false) return;
    const price = this.lastLivePrice(s);
    if (price == null) return;
    this.checkTradeExits(s, price);
    for (const t of this.trades) {
      if (t.status === 'open' && t.symbol === s.symbol) this.closeTrade(t, price, 'Weekend Close');
    }
  }

  // ── TradingView realtime ingest ─────────────────────────────────────────────
  // All TV payloads already use the engine candle serialization
  // ({ time: unixSeconds, open, high, low, close, volume }), so ingestion is
  // a straight merge; symbols flagged tv=true skip the simulated random walk.

  scheduleEmit() {
    if (this._emitQueued) return;
    this._emitQueued = true;
    setTimeout(() => {
      this._emitQueued = false;
      this.emit();
    }, 250);
  }

  setTvLive(symbol, live) {
    const s = this.states.get(symbol);
    if (s) this.setLive(s, live);
  }

  markAllTv(live) {
    for (const s of this.states.values()) this.setLive(s, live);
  }

  // While the feed is down the random walk runs on every timeframe array,
  // real bars included. Forgetting which timeframes were loaded makes the next
  // use refetch them, so a 5-minute outage cannot leave invented highs and lows
  // in the 15m ATR and reversal scan until the page is reloaded.
  setLive(s, live) {
    if (!live && s.tv) {
      s.liveTfs.clear();
      for (const key of this.historyAsked?.keys() ?? []) {
        if (key.startsWith(`${s.symbol}:`)) this.historyAsked.delete(key);
      }
    }
    s.tv = live;
  }

  // There is deliberately no sim → live "rebase" of open trades. Every position
  // is opened on a live price (openTrade refuses otherwise) and none is managed
  // on the random walk, so a trade's levels are always real. The old rebase
  // multiplied a trade restored from the archive by live/seed — on gold about
  // 1.7× — stretching its entry, stop, target and therefore its P&L.

  // ── Live higher timeframes ──────────────────────────────────────────────────
  // The feed streams 1-minute bars only. Any other timeframe used to be the
  // seeded random walk unless the Charts page happened to load it — and the
  // 15m ATR that sizes every stop, the bars the signal model reads and the
  // reversal detector all ran on those invented candles. A timeframe is now
  // backfilled from the bridge on first use (tvClient installs the loader) and
  // kept current by folding each live 1m update into its running bar.
  requestHistory(symbol, tf) {
    if (!this.historyLoader) return;
    this.historyAsked ??= new Map();
    const key = `${symbol}:${tf}`;
    const at = this.historyAsked.get(key) ?? 0;
    if (Date.now() - at < HISTORY_RETRY_MS) return;
    this.historyAsked.set(key, Date.now());
    Promise.resolve()
      .then(() => this.historyLoader(symbol, tf))
      .catch(() => { /* bridge busy or offline — retried after HISTORY_RETRY_MS */ });
  }

  // Real bars for a timeframe, or null while they are not loaded yet (the load
  // is requested on the way). Only meaningful on a live symbol.
  liveCandles(symbol, tf) {
    const s = this.states.get(symbol);
    if (!s?.tv) return null;
    if (tf === '1m' || s.liveTfs.has(tf)) return s.candlesByTf.get(tf) ?? null;
    this.requestHistory(symbol, tf);
    return null;
  }

  // Roll a live price into every loaded higher timeframe's running bar, opening
  // the next bar when the period turns over. Periods are counted from the feed's
  // own last bar, not from the epoch: TradingView can anchor FX 4H/1D bars to the
  // New York session (22:00 UTC), and an epoch grid then dropped every update
  // or inserted bars between the real ones.
  // `open` is the first price of the new period (the 1m candle's own open) and
  // `volume` the volume added since the last fold. A new bar used to open at
  // the previous bar's close with zero volume: right for FX, which rarely gaps,
  // but every US100 bar opened a few points off TradingView's, and the volume
  // histogram of every built bar was empty.
  foldLive(s, price, timeSec, high = price, low = price, open = price, volume = 0) {
    for (const tf of s.liveTfs) {
      if (tf === '1m') continue;
      const arr = s.candlesByTf.get(tf);
      const last = arr?.[arr.length - 1];
      if (!last || timeSec < last.time) continue;
      const step = (TF_MINUTES[tf] ?? 1) * 60;
      if (timeSec >= last.time + step) {
        // A whole empty period means the market was shut (a weekend): the feed
        // restarts its grid at the session open (US100 4H: 23:00, 03:00, 07:00
        // on Sunday night), so the new bar starts at the reopening hour instead
        // of continuing Friday's grid.
        const time = timeSec >= last.time + 2 * step
          ? timeSec - (timeSec % Math.min(step, 3600))
          : last.time + Math.floor((timeSec - last.time) / step) * step;
        arr.push({ time, open, high, low, close: price, volume });
        if (arr.length > 320) arr.shift();
        // The bar that just closed was built from 1m candles, and the feed's 1m
        // history can miss a session's first minutes. Its own bar is the
        // authority: refetch the timeframe so the closed bar is TradingView's.
        const key = `${s.symbol}:${tf}`;
        this.refetching ??= new Set();
        if (this.historyLoader && !this.refetching.has(key)) {
          this.refetching.add(key);
          Promise.resolve().then(() => this.historyLoader(s.symbol, tf))
            .catch(() => { /* keep the built bar */ })
            .finally(() => this.refetching.delete(key));
        }
      } else {
        last.close = price;
        if (high > last.high) last.high = high;
        if (low < last.low) last.low = low;
        last.volume = +((last.volume || 0) + volume).toFixed(4);
      }
    }
  }

  // Volume a 1m update adds: the feed resends the forming minute with its
  // running total, so only the growth since the last update counts.
  volumeDelta(s, c) {
    const prev = s.foldVol;
    s.foldVol = { time: c.time, volume: c.volume };
    if (prev?.time === c.time) return Math.max(0, +(c.volume - prev.volume).toFixed(4));
    return c.volume;
  }

  applyTvHistory(symbol, tf, candles) {
    const s = this.states.get(symbol);
    if (!s || !candles?.length) return;
    const arr = candles
      .map((c) => ({
        time: Math.floor(c.time),
        open: +c.open,
        high: +c.high,
        low: +c.low,
        close: +c.close,
        volume: vol4(c.volume),
      }))
      .sort((a, b) => a.time - b.time);
    const deduped = [];
    for (const c of arr) {
      if (deduped.length && deduped[deduped.length - 1].time === c.time) deduped[deduped.length - 1] = c;
      else deduped.push(c);
    }
    // A reply that does not reach the bar already forming (the feed has not
    // published it yet) keeps the newer local bars instead of dropping them.
    const prevBars = s.candlesByTf.get(tf);
    if (s.liveTfs.has(tf) && prevBars?.length && deduped.length) {
      const lastTime = deduped[deduped.length - 1].time;
      for (const b of prevBars) if (b.time > lastTime) deduped.push(b);
    }
    while (deduped.length > 320) deduped.shift();
    s.candlesByTf.set(tf, deduped);
    s.liveTfs.add(tf);
    // Lets a chart showing this timeframe repaint the replaced bars, not just
    // the last one (e.g. after the refetch on bar close).
    s.histStamp = { ...s.histStamp, [tf]: (s.histStamp?.[tf] ?? 0) + 1 };
    // History already counts the forming minute's volume so far; later 1m
    // updates of that minute add only what comes on top.
    const m1Last = s.candlesByTf.get('1m')?.at(-1);
    if (m1Last && s.liveTfs.has('1m')) s.foldVol = { time: m1Last.time, volume: m1Last.volume };
    if (tf === '1m') {
      const prev = s.liveCandle?.close;
      const last = deduped[deduped.length - 1];
      s.lastLiveMid = last.close;
      s.dir = prev != null && last.close > prev ? 1 : last.close < prev ? -1 : 0;
      s.mid = last.close;
      // Re-anchor the day range to the real window; the seeded sim anchor
      // would otherwise distort change/changePct.
      s.dayOpen = deduped[0].open;
      s.dayHigh = Math.max(...deduped.map((c) => c.high));
      s.dayLow = Math.min(...deduped.map((c) => c.low));
      s.spark = deduped.slice(-90).map((c) => c.close);
      this.refreshIndicators(s);
      this.derive(s);
    }
    s.tv = true;
    if (tf === '1m') this.closeWeekendPositions(s);
    this.scheduleEmit();
  }

  applyTvCandle(symbol, tf, candle) {
    const s = this.states.get(symbol);
    if (!s) return;
    const c = {
      time: Math.floor(candle.time),
      open: +candle.open,
      high: +candle.high,
      low: +candle.low,
      close: +candle.close,
      volume: vol4(candle.volume),
    };
    let arr = s.candlesByTf.get(tf);
    if (!arr) {
      arr = [];
      s.candlesByTf.set(tf, arr);
    }
    const last = arr[arr.length - 1];
    if (!last || c.time > last.time) {
      arr.push(c);
      if (arr.length > 320) arr.shift();
    } else if (c.time === last.time) {
      arr[arr.length - 1] = c;
    } else {
      return; // stale bar
    }
    s.tv = true;
    if (tf !== '1m') {
      this.scheduleEmit();
      return;
    }
    s.liveTfs.add('1m');
    s.lastLiveMid = c.close;
    this.foldLive(s, c.close, c.time, c.high, c.low, c.open, this.volumeDelta(s, c));
    const prev = s.liveCandle?.close;
    s.dir = prev != null && c.close > prev ? 1 : c.close < prev ? -1 : 0;
    s.mid = c.close;
    s.dayHigh = Math.max(s.dayHigh, c.high);
    s.dayLow = Math.min(s.dayLow, c.low);
    s.spark.push(c.close);
    if (s.spark.length > 90) s.spark.shift();
    this.refreshIndicators(s);
    this.derive(s);
    this.closeWeekendPositions(s);
    if (this.bookOpenFor(s)) {
      this.checkTradeExits(s, c.close, c);
      this.maybeAutoTrade(s);
    }
    this.scheduleEmit();
  }

  applyTvTick(symbol, tick) {
    const s = this.states.get(symbol);
    if (!s || tick.price == null) return;
    const prev = s.mid;
    s.dir = tick.price > prev ? 1 : tick.price < prev ? -1 : 0;
    s.mid = tick.price;
    s.lastLiveMid = tick.price;
    s.dayHigh = Math.max(s.dayHigh, tick.price);
    s.dayLow = Math.min(s.dayLow, tick.price);
    s.spark.push(tick.price);
    if (s.spark.length > 90) s.spark.shift();
    const m1 = s.candlesByTf.get('1m');
    const last = m1?.[m1.length - 1];
    // The quote's own time, when it has one: a tick just past a boundary belongs
    // to the next bar, which the feed's next 1m candle opens. Writing it into the
    // closed 1m bar (and through it the closed 15m/1H bar) skewed both.
    // Trusted only near the wall clock (unix seconds), so a stale or ms-scaled
    // stamp can never open bars in the future. The live quote feed sends no
    // time at all, so the clock stands in: a tick in a minute the feed has not
    // opened yet belongs to that minute, not to the closed bar.
    const nowSec = Math.floor(Date.now() / 1000);
    const stamp = Math.floor(Number(tick.time));
    const at = Number.isFinite(stamp) && Math.abs(stamp - nowSec) < 86400 ? stamp : nowSec;
    // Only ever folded into the minute the feed has open, never used to roll a
    // bar: the clock is not the feed's, and a tick that opened the next 15m/1H
    // bar would fix its open at the tick price, which the feed's 1m candle never
    // corrects. The next 1m candle rolls bars with its own open.
    if (last && at < last.time + 60) {
      last.close = tick.price;
      if (tick.price > last.high) last.high = tick.price;
      if (tick.price < last.low) last.low = tick.price;
      s.liveCandle = last;
      this.foldLive(s, tick.price, last.time);
    }
    if (tick.bid != null) s.bid = tick.bid;
    if (tick.ask != null) s.ask = tick.ask;
    if (tick.change != null) s.change = tick.change;
    if (tick.changePct != null) s.changePct = tick.changePct;
    s.tv = true;
    this.closeWeekendPositions(s);
    if (this.bookOpenFor(s)) this.checkTradeExits(s);
    this.scheduleEmit();
  }

  emit() {
    const snap = [...this.states.values()];
    // One page failing must not stop the others from ever hearing about a price
    // again: listeners run in subscription order, so an uncaught throw here
    // silently freezes every surface below it — including the topbar.
    this.listeners.forEach((fn) => {
      try { fn(snap, this.tickCount); } catch { /* a broken subscriber stays broken, not fatal */ }
    });
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getSnapshot() {
    return [...this.states.values()];
  }

  getState(symbol) {
    return this.states.get(symbol);
  }

  getCandles(symbol, tf) {
    const s = this.states.get(symbol);
    if (!s) return [];
    // A live symbol asks for the real bars; the walk below only stands in until
    // they arrive (applyTvHistory replaces it).
    if (s.tv && !s.liveTfs.has(tf)) this.requestHistory(symbol, tf);
    if (!s.candlesByTf.has(tf)) {
      s.candlesByTf.set(tf, genHistory(s, TF_MINUTES[tf] ?? 1, s.mid));
    }
    return s.candlesByTf.get(tf);
  }

  // ── Signal detail (entry / SL / TP / reasons) ──────────────────────────────
  getDetail(s) {
    // Keyed on what the detail is computed from, not the tick count alone: a
    // live candle moves score and price between ticks, and a detail cached
    // before that handed out a stale side.
    const key = `${this.tickCount}:${s.score}:${s.mid}`;
    if (s.detailKey === key && s.detail) return s.detail;
    s.detailKey = key;

    // A live symbol sizes stops from real 15m bars only; until they load, the
    // volatility fallback below beats an ATR of the seeded walk.
    const c15 = s.tv ? (this.liveCandles(s.symbol, '15m') ?? []) : this.getCandles(s.symbol, '15m');
    const atr = (() => {
      if (c15.length < 15) return s.mid * s.vol * 4;
      let sum = 0;
      for (let i = c15.length - 14; i < c15.length; i++) {
        const c = c15[i], p = c15[i - 1];
        sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
      }
      return sum / 14;
    })();

    const side = s.score >= 1 ? 'LONG' : s.score <= -1 ? 'SHORT' : 'WAIT';
    const entry = s.mid;
    const slDist = 1.4 * atr;
    const tpDist = 3.5 * atr;
    const sl = side === 'SHORT' ? entry + slDist : entry - slDist;
    const tp = side === 'SHORT' ? entry - tpDist : entry + tpDist;
    const slPips = slDist / s.pip;
    const tpPips = tpDist / s.pip;

    const reasons = [];
    if (s.rsi >= 75) reasons.push(`RSI ${s.rsi.toFixed(0)} overbought — stretched, reversal risk`);
    else if (s.rsi >= 65) reasons.push(`RSI ${s.rsi.toFixed(0)} strong bullish momentum`);
    else if (s.rsi >= 55) reasons.push(`RSI ${s.rsi.toFixed(0)} bullish momentum`);
    else if (s.rsi <= 25) reasons.push(`RSI ${s.rsi.toFixed(0)} oversold — stretched, reversal risk`);
    else if (s.rsi <= 35) reasons.push(`RSI ${s.rsi.toFixed(0)} strong bearish momentum`);
    else if (s.rsi <= 45) reasons.push(`RSI ${s.rsi.toFixed(0)} bearish momentum`);
    if (s.momentum >= 0.015) reasons.push(`1m momentum +${s.momentum.toFixed(3)}% rising`);
    else if (s.momentum <= -0.015) reasons.push(`1m momentum ${s.momentum.toFixed(3)}% falling`);
    const hour = new Date().getUTCHours();
    const active = SESSIONS.filter((x) => sessionOpen(x, hour)).map((x) => x.name).join(' + ');
    if (active) reasons.push(`${active} session liquidity`);
    reasons.push(`Spread ${s.spread.toFixed(1)} pips — ${s.spread < 2 ? 'tight' : 'wide'} cost`);

    s.detail = { side, entry, sl, tp, rr: tpPips / Math.max(slPips, 0.01), slPips, tpPips, atr, reasons };
    return s.detail;
  }

  // ── Trade manager ──────────────────────────────────────────────────────────
  // The book starts empty and is restored from PostgreSQL on boot (see
  // src/data/persistence.js); there is no generated demo history.
  //
  // Every numeric column in trade_history is nullable — an open trade has no
  // exit, pips, pnl or closed_at at all — and the pages format those fields
  // directly, so a raw NULL would throw inside fmt() and blank the page.
  // Coerce once, at the archive boundary.
  loadTrades(rows) {
    const incoming = (rows ?? []).filter((r) => r?.id && r.symbol && r.side && r.status);
    if (!incoming.length) return 0;
    const byId = new Map();
    for (const r of incoming) {
      byId.set(r.id, {
        ...r,
        lots: Number(r.lots) || 0.1,
        entry: Number(r.entry) || 0,
        sl: Number(r.sl) || 0,
        tp: Number(r.tp) || 0,
        exit: Number(r.exit) || 0,
        pips: Number(r.pips) || 0,
        pnl: Number(r.pnl) || 0,
        openedAt: Number(r.openedAt) || 0,
        closedAt: r.status === 'open' ? null : (Number(r.closedAt) || 0),
        maxHoldMs: Number(r.maxHoldMs) > 0 ? Number(r.maxHoldMs) : null,
        context: r.context && typeof r.context === 'object' ? r.context : null,
        exitReason: r.exitReason ?? (r.status === 'open' ? null : 'Closed'),
        openTick: r.status === 'open' ? this.tickCount : 0,
        restored: r.status === 'open',
      });
    }
    for (const t of this.trades) if (!byId.has(t.id)) byId.set(t.id, t);
    this.trades = [...byId.values()]
      .sort((a, b) => (b.closedAt ?? b.openedAt ?? 0) - (a.closedAt ?? a.openedAt ?? 0));
    this.tradesVersion += 1;
    this.emit();
    return incoming.length;
  }

  // ── Account risk limits (Settings → Trading Preferences) ───────────────────
  // Today's result: realized P&L of trades closed since 00:00 UTC plus the open
  // trades marked at their live price, against the balance the day started on.
  dailyResult(settings = loadSettings()) {
    const now = new Date();
    const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    let realized = 0;
    for (const t of this.accountTrades(settings)) if ((Number(t.closedAt) || 0) >= dayStart) realized += Number(t.pnl) || 0;
    let open = 0;
    for (const t of this.trades) {
      if (t.status !== 'open') continue;
      const price = this.lastLivePrice(this.states.get(t.symbol));
      if (price != null) open += this.pnlAt(t, price).pnl;
    }
    const startBalance = this.accountEquity() - realized;
    return { realized, open, startBalance, pct: startBalance > 0 ? ((realized + open) / startBalance) * 100 : 0 };
  }

  // Trips the daily loss limit: pauses new entries until 00:00 UTC.
  checkDailyLoss(settings = loadSettings()) {
    const limit = Number(settings.dailyLossLimitPct) || 0;
    if (limit <= 0 || isTradingPaused()) return false;
    const day = this.dailyResult(settings);
    if (day.pct > -limit) return false;
    stopTradingForToday(`Daily loss limit: today is at ${day.pct.toFixed(1)}% (limit ${limit}%), open losses included.`);
    return true;
  }

  // How a position leans on each currency: BUY EUR/USD is long EUR, short USD.
  // Only FX pairs and metals are currency bets; an index, a stock or a coin is
  // quoted in USD but long US100 is not a short-dollar trade.
  currencyLean(symbol, side) {
    const def = this.defs.get(symbol);
    if (!CURRENCY_GROUPS.has(def?.group)) return [];
    const dir = side === 'BUY' || side === 'LONG' ? 1 : -1;
    const out = [];
    if (/^[A-Z]{3}$/.test(def?.base ?? '')) out.push([def.base, dir]);
    if (/^[A-Z]{3}$/.test(def?.quote ?? '')) out.push([def.quote, -dir]);
    return out;
  }

  // Why a new position would break an account limit, or null.
  riskBlock(symbol, side, settings = loadSettings()) {
    if (this.checkDailyLoss(settings)) return `the daily loss limit (${settings.dailyLossLimitPct}%) is reached — new entries resume at 00:00 UTC`;
    const max = Number(settings.maxSameCurrency) || 0;
    if (max <= 0 || !side) return null;
    const positions = [
      ...this.trades.filter((t) => t.status === 'open').map((t) => [t.symbol, t.side]),
      ...(this.activeSignalSides?.() ?? []).map((x) => [x.symbol, x.side]),
    ];
    for (const [ccy, lean] of this.currencyLean(symbol, side)) {
      const same = positions.filter(([sym, sd]) => this.currencyLean(sym, sd).some(([c, l]) => c === ccy && l === lean)).length;
      if (same >= max) return `${same} open position${same === 1 ? '' : 's'} already lean ${lean > 0 ? 'long' : 'short'} ${ccy} (limit ${max})`;
    }
    return null;
  }

  // Why openTrade would refuse `symbol` right now, in words for a toast; null
  // when nothing blocks it (sizing or level errors aside).
  entryRefusal(symbol, side = null, source = null) {
    const s = this.states.get(symbol);
    if (!s) return `${symbol} is not enabled`;
    if (this.hasOpenTrade(symbol)) return `${symbol} already has an open trade`;
    if (this.hasActiveSignal?.(symbol)) return `${symbol} has an active signal`;
    const block = pausedByNews(source) ? this.entryBlockReason?.(symbol) : null;
    if (block) return block;
    if (symbolMarketClosed(symbol).closed) return `the ${symbol} market is closed`;
    const risk = this.riskBlock(symbol, side);
    if (risk) return risk;
    if (isTradingPaused()) return 'trading is paused for today';
    if (!s.tv || this.lastLivePrice(s) == null) return `${symbol} has no live price yet`;
    return null;
  }

  hasOpenTrade(symbol) {
    return this.trades.some((t) => t.status === 'open' && t.symbol === symbol);
  }

  openTrade({ symbol, side, source = 'Manual', strategyId = null, slPips, tpPips, note = null, maxHoldMs = null, context = null }) {
    const s = this.states.get(symbol);
    if (!s || this.hasOpenTrade(symbol) || this.hasActiveSignal?.(symbol) || (pausedByNews(source) && this.entryBlock?.(symbol))
      || symbolMarketClosed(symbol).closed || isTradingPaused() || this.riskBlock(symbol, side)) return null;
    // Without the bridge the engine is a random walk, and those fills would sit
    // in the archived book forever and drag the balance with them.
    if (!s.tv) return null;
    const mid = this.lastLivePrice(s);
    if (mid == null) return null;
    const dir = side === 'BUY' ? 1 : -1;
    // A buy fills at the ask and a sell at the bid. The whole spread is charged
    // at entry (exits trigger on mid), the way the backtest charges it, so paper
    // results carry the cost a broker would take.
    const entry = this.entryFill(s, mid, side);
    const sl = entry - dir * slPips * s.pip;
    // No tpPips: no target (a trailing stop exits it). 0 is a missing level.
    const tp = tpPips > 0 ? entry + dir * tpPips * s.pip : 0;
    const trade = {
      id: newTradeId(),
      symbol, side, lots: this.riskLots(slPips, symbol), entry, sl, tp,
      openedAt: Date.now(), openTick: this.tickCount,
      source, strategyId, status: 'open', note,
      maxHoldMs: Number(maxHoldMs) > 0 ? Number(maxHoldMs) : null,
      // The first stop: R is measured against it even after a trailing stop moves sl.
      context: { ...this.entryContext(s), ...context, initialSl: sl },
    };
    this.trades.unshift(trade);
    this.tradesVersion += 1;
    return trade;
  }

  spreadPrice(s) {
    return (Number(s?.spread) || 0) * (Number(s?.pip) || 0);
  }

  entryFill(s, mid, side) {
    return mid + (side === 'BUY' || side === 'LONG' ? 1 : -1) * this.spreadPrice(s);
  }

  // What the market looked like when a trade or signal was taken, stored with
  // it (trade_history.context) so the History page can show what actually wins:
  // by session, by setup, AI vs engine, with or against the news.
  // `newsBias` is installed by newsWatch.js (the engine cannot import it).
  entryContext(s) {
    if (!s) return {};
    const hour = new Date().getUTCHours();
    const d = this.getDetail(s);
    const bias = this.newsBiasFor?.(s.symbol);
    return {
      rsi: +Number(s.rsi).toFixed(1),
      momentum: +Number(s.momentum).toFixed(4),
      score: s.score,
      spreadPips: s.spread,
      atrPips: +(d.atr / s.pip).toFixed(1),
      sessions: SESSIONS.filter((x) => sessionOpen(x, hour)).map((x) => x.name),
      hourUtc: hour,
      newsBias: Number.isFinite(bias) ? +bias.toFixed(2) : null,
    };
  }

  // Closed trades that belong to the current account (see inAccount): history
  // from before the account's start stays visible but stops moving the balance.
  accountTrades(settings = loadSettings()) {
    return this.trades.filter((t) => t.status === 'closed' && inAccount(t, settings));
  }

  realizedPnl(settings = loadSettings()) {
    return +this.accountTrades(settings).reduce((sum, t) => sum + (Number(t.pnl) || 0), 0).toFixed(2);
  }

  // The same number Portfolio and Dashboard show: the user's anchor plus the
  // realized P&L of the account's closed trades.
  accountEquity() {
    const settings = loadSettings();
    return accountBalance(settings, this.realizedPnl(settings));
  }

  // Settings → "Risk Per Trade (%)" is the user's number; the clamp keeps a
  // mistyped value (or a free-text 200) from sizing an account into one trade.
  riskPct() {
    const raw = Number(loadSettings().riskPerTrade);
    return Math.min(10, Math.max(0.1, Number.isFinite(raw) ? raw : 1)) / 100;
  }

  // A wide stop gets a smaller position, never a cheaper one. A blown account
  // trades the smallest unit until the user resets their anchor in Portfolio.
  riskLots(slPips, symbol = null) {
    const stop = Number(slPips);
    if (!Number.isFinite(stop) || stop <= 0) return MIN_LOTS;
    const def = symbol ? this.defs.get(symbol) : null;
    const equity = this.accountEquity();
    if (def) {
      const pipValue = this.pipValueUsd(symbol);
      let lots = (equity * this.riskPct()) / (stop * pipValue);
      const price = this.states.get(symbol)?.mid || def.price;
      const notionalPerLot = contractSize(def) * price * this.quoteToUsd(def.quote);
      if (notionalPerLot > 0 && equity > 0) lots = Math.min(lots, (equity * MAX_LEVERAGE) / notionalPerLot);
      return Math.max(MIN_LOTS, Math.floor(lots * 1e6) / 1e6);
    }
    const lots = (equity * this.riskPct()) / (stop * PIP_VALUE_PER_LOT);
    // Rounded DOWN: rounding to nearest sized some stops a couple of percent
    // over the user's risk.
    return Math.min(MAX_LOTS, Math.max(MIN_LOTS, Math.floor(lots * 1e6) / 1e6));
  }

  // Pip size for a symbol, straight from the universe catalog. The live state is
  // not enough: a trade on a pair the user switched off has no state, and the
  // old 0.0001 guess was 100x wrong for JPY crosses, 10000x for DOGE and 10x for
  // US100 — it priced the P&L of every such close.
  pipFor(symbol) {
    return this.defs.get(symbol)?.pip ?? 0.0001;
  }

  // USD per unit of a quote currency: the live cross when the feed has it, else
  // the catalog anchor (close enough for converting a pip, never a fill price).
  quoteToUsd(quote) {
    const q = String(quote ?? 'USD').toUpperCase();
    if (q === 'USD') return 1;
    const priceOf = (sym) => {
      const s = this.states.get(sym);
      if (s?.tv && s.mid > 0) return s.mid;
      return this.defs.get(sym)?.price ?? null;
    };
    const direct = priceOf(`${q}/USD`);
    if (direct) return direct;
    const inverse = priceOf(`USD/${q}`);
    return inverse ? 1 / inverse : 1;
  }

  // What one pip of one lot is worth in USD. Every instrument used to count $10
  // — right for EUR/USD and gold, but 10x off for US100 ($1/point per CFD lot)
  // and meaningless for a coin. Sizing and P&L both use this, so a stop-out
  // still costs exactly Risk Per Trade.
  pipValueUsd(symbol) {
    const def = this.defs.get(symbol);
    if (!def) return PIP_VALUE_PER_LOT;
    return contractSize(def) * def.pip * this.quoteToUsd(def.quote);
  }

  // USD P&L of a trade at a given price (realized at close, floating while open).
  pnlAt(t, price) {
    const dir = t.side === 'BUY' ? 1 : -1;
    const pips = ((price - t.entry) * dir) / this.pipFor(t.symbol);
    return { pips, pnl: pips * (Number(t.lots) || 0) * this.pipValueUsd(t.symbol) };
  }

  // Worst (MAE) and best (MFE) move against / for an open trade, in R of its
  // stop. Kept on the trade object while it is open and written into its
  // context only when it closes, so an open trade's archive row does not change
  // on every tick. MFE far above the exit says exits come too early; MAE close
  // to -1R on winners says the stop is tight.
  trackExcursion(t, hi, lo) {
    const risk = Math.abs(Number(t.entry) - Number(t.context?.initialSl ?? t.sl));
    if (!(risk > 0)) return;
    const dir = t.side === 'BUY' ? 1 : -1;
    const best = ((dir > 0 ? hi : lo) - t.entry) * dir / risk;
    const worst = ((dir > 0 ? lo : hi) - t.entry) * dir / risk;
    t.mfeR = Math.max(t.mfeR ?? 0, best);
    t.maeR = Math.min(t.maeR ?? 0, worst);
  }

  closeTrade(t, exit, reason) {
    if (t.status !== 'open') return;
    if (t.mfeR != null || t.maeR != null) {
      t.context = { ...t.context, mfeR: +(t.mfeR ?? 0).toFixed(2), maeR: +(t.maeR ?? 0).toFixed(2) };
    }
    t.status = 'closed';
    t.exit = exit;
    t.closedAt = Date.now();
    const { pips, pnl } = this.pnlAt(t, exit);
    // Overnight financing for every rollover the trade was held over, as the
    // backtest charges it (costs.js); nothing for instruments it does not model.
    const settings = loadSettings();
    const fin = Number(t.openedAt) > 0
      ? swapCost(this.defs.get(t.symbol), t.side, t.entry, Number(t.openedAt) / 1000, t.closedAt / 1000,
        { rates: settings.policyRates, markup: settings.swapMarkupPct })
      : null; // no open time (an old archived row): no basis for a charge
    const swapUsd = fin ? (fin / this.pipFor(t.symbol)) * (Number(t.lots) || 0) * this.pipValueUsd(t.symbol) : 0;
    if (swapUsd) t.context = { ...t.context, swapUsd: +swapUsd.toFixed(2) };
    t.pips = +pips.toFixed(1);
    t.pnl = +(pnl + swapUsd).toFixed(2);
    t.exitReason = reason;
    this.tradesVersion += 1;
    if (t.source === 'Strategy' && t.strategyId) this.forwardCheck(t.strategyId);
  }

  // Records the book's forward test on it, and disarms it when live results
  // fall well short of its backtest (forwardVerdict). Saved to the library;
  // the Strategies page reloads on 'fxorbit-strategies'.
  forwardCheck(strategyId) {
    const st = this.strategies.find((x) => x.id === strategyId);
    if (!st?.backtest) return;
    const since = Number(st.backtest.at) || 0;
    const rs = this.trades
      .filter((t) => t.strategyId === strategyId && t.status === 'closed' && (Number(t.openedAt) || 0) >= since)
      .map(tradeR).filter((r) => r != null);
    const verdict = forwardVerdict(st.backtest, rs);
    const disarm = st.armed && verdict.status === 'below';
    const next = {
      ...st,
      armed: disarm ? false : st.armed,
      forward: { ...verdict, at: Date.now(), ...(disarm ? { disarmedAt: Date.now() } : {}) },
    };
    this.strategies = this.strategies.map((x) => (x.id === strategyId ? next : x));
    const stored = loadStrategies();
    saveStrategies((Array.isArray(stored) ? stored : []).map((x) => (x.id === strategyId ? { ...x, armed: next.armed, forward: next.forward } : x)));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('fxorbit-strategies'));
  }

  closeTradeManually(t) {
    if (!t || t.status !== 'open') return null;
    const price = this.lastLivePrice(this.states.get(t.symbol));
    if (price == null) return null;
    this.closeTrade(t, price, 'Manual Close');
    this.emit();
    return t;
  }

  bookSignalOutcome(outcome) {
    if (!outcome?.id || this.trades.some((t) => t.id === outcome.id)) return null;
    const pips = Number(outcome.pips) || 0;
    const lots = Number(outcome.lots) || this.riskLots(Number(outcome.slPips) || 0, outcome.symbol);
    const pnl = +(pips * lots * this.pipValueUsd(outcome.symbol)).toFixed(2);
    const trade = {
      id: outcome.id,
      symbol: outcome.symbol,
      side: outcome.side === 'SHORT' ? 'SELL' : 'BUY',
      lots,
      entry: Number(outcome.entry) || 0,
      sl: Number(outcome.sl) || 0,
      tp: Number(outcome.tp) || 0,
      status: 'closed',
      source: 'Trade Signal',
      strategyId: outcome.strategyRules?.id ?? null,
      exit: Number(outcome.exitPrice) || 0,
      pips,
      pnl,
      exitReason: outcome.status === 'tp'
        ? 'TP Hit'
        : outcome.status === 'sl'
          ? 'SL Hit'
          : outcome.status === 'weekend' ? 'Weekend Close'
            : outcome.status === 'manual' ? 'Manual Close' : 'Expired',
      note: outcome.summary || null,
      openedAt: Number(outcome.createdAt) || Date.now(),
      closedAt: Number(outcome.closedAt) || Date.now(),
      maxHoldMs: Number(outcome.expiresAt) > 0 && Number(outcome.createdAt) > 0
        ? Number(outcome.expiresAt) - Number(outcome.createdAt)
        : null,
      // Captured by saveSignal when the signal was booked, not now at its close.
      context: outcome.context ?? null,
    };
    this.trades.unshift(trade);
    this.tradesVersion += 1;
    this.emit();
    return trade;
  }

  // `bar` is the 1m candle the price belongs to: its wick counts for trades
  // opened before the bar started (an earlier wick in the opening bar is from
  // before the fill). When one bar reaches both levels the stop is assumed
  // first. A stop is a market order, so a gap past it fills at the price, not
  // at the level; a target is a limit and fills at the level. A level of 0 is
  // a missing one (restored rows with NULL), never a price to hit.
  checkTradeExits(s, price = s.mid, bar = null) {
    for (const t of this.trades) {
      if (t.status !== 'open' || t.symbol !== s.symbol) continue;
      const wick = bar && bar.time * 1000 >= (Number(t.openedAt) || 0);
      const hi = wick ? Math.max(bar.high, price) : price;
      const lo = wick ? Math.min(bar.low, price) : price;
      const hasSl = t.sl > 0;
      const hasTp = t.tp > 0;
      this.trackExcursion(t, hi, lo);
      // A trade restored from the archive gets its first live price after a
      // gap the app was closed for: a broker would have filled its stop near
      // the level back then, so that first check fills at the level, not at
      // today's price.
      const restored = t.restored;
      t.restored = false;
      if (t.side === 'BUY') {
        if (hasSl && lo <= t.sl) this.closeTrade(t, restored ? t.sl : Math.min(price, t.sl), 'SL Hit');
        else if (hasTp && hi >= t.tp) this.closeTrade(t, t.tp, 'TP Hit');
      } else if (hasSl && hi >= t.sl) this.closeTrade(t, restored ? t.sl : Math.max(price, t.sl), 'SL Hit');
      else if (hasTp && lo <= t.tp) this.closeTrade(t, t.tp, 'TP Hit');
      // The book's time stop ("exit after 6 hours", the news horizon): out at
      // the market once the hold is used up, as the backtest does.
      if (t.status === 'open' && Number(t.maxHoldMs) > 0 && Date.now() - (Number(t.openedAt) || 0) >= Number(t.maxHoldMs)) {
        this.closeTrade(t, price, 'Time Stop');
      }
    }
  }

  maybeAutoTrade(s) {
    const settings = loadSettings();
    if (!settings.autoTrade.includes(s.symbol)) return;
    if (this.autoOpen.has(s.symbol)) {
      const t = this.trades.find((x) => x.id === this.autoOpen.get(s.symbol));
      if (!t || t.status !== 'open') this.autoOpen.delete(s.symbol);
      else return;
    }
    if (Math.abs(s.score) < 3) return;
    const d = this.getDetail(s);
    const side = s.score > 0 ? 'BUY' : 'SELL';
    const t = this.openTrade({
      symbol: s.symbol, side, source: 'AI Signal',
      slPips: Math.max(d.slPips, 3), tpPips: Math.max(d.tpPips, 5),
      context: { setup: 'momentum' },
    });
    if (t) this.autoOpen.set(s.symbol, t.id);
  }

  setAutoTrade(symbol, on) {
    const settings = loadSettings();
    const set = new Set(settings.autoTrade);
    if (on) set.add(symbol); else set.delete(symbol);
    saveSettings({ autoTrade: [...set] });
  }

  // ── Custom strategy execution ──────────────────────────────────────────────
  syncStrategies(list) {
    this.strategies = list;
    const ids = new Set(list.filter((x) => x.armed).map((x) => x.id));
    for (const [key, tradeId] of [...this.strategyOpen]) {
      if (!ids.has(key.split(':')[0])) this.strategyOpen.delete(key);
      else {
        const t = this.trades.find((x) => x.id === tradeId);
        if (!t || t.status !== 'open') this.strategyOpen.delete(key);
      }
    }
  }

  // An armed book trades the EMA cross on the instrument it names, in the
  // direction(s) its own rules describe. Levels come from the same volatility
  // math as every other fill: the 12/24-pip pair it used to read was dead config
  // no UI can write, and on BTC/USD (pip = 1) a 12-pip stop is 0.015% of price —
  // ordinary noise closed that trade within seconds.
  checkStrategies(s) {
    if (!this.strategies.length) return;
    for (const st of this.strategies) {
      // A book trades only after its own rule made money on past bars
      // (backtestStrategy, run when it is armed on the Strategies page).
      if (!st.armed || !backtestCovers(st)) continue;
      if (st.pair !== s.symbol) continue;
      if (this.strategyOpen.has(`${st.id}:${s.symbol}`)) continue;

      const dirs = st.directions ?? [];
      const wantLong = !dirs.length || dirs.includes('bull');
      const wantShort = !dirs.length || dirs.includes('bear');
      const d = this.getDetail(s);
      let side = null;
      let slPips = Math.max(d.slPips, 3);

      if (isReversalBook(st)) {
        // A reversal book trades the reversal its rules describe — a swept swing
        // rejected, or RSI exhaustion broken — on its own timeframe, with the
        // stop beyond the swept extreme. An EMA cross is a trend signal and
        // would trade it the wrong way round. Each print is traded once.
        const tf = st.timeframes?.[0] ?? '15m';
        const bars = this.liveCandles(s.symbol, tf);
        // Only a reversal on the bar that just closed, entered while that close
        // is fresh — the backtest enters at the reversal bar's close. Accepting
        // one up to 3 bars back, or after a reload, entered late at another price.
        const r = bars && freshClose(bars) ? latestReversal(bars, s.mid, 1) : null;
        this.reversalSeen ??= new Map();
        if (!r || this.reversalSeen.get(st.id) === r.time) continue;
        this.reversalSeen.set(st.id, r.time);
        if ((r.side === 'LONG' && !wantLong) || (r.side === 'SHORT' && !wantShort)) continue;
        side = r.side === 'LONG' ? 'BUY' : 'SELL';
        // ATR of the book's own timeframe at the reversal bar, as the backtest
        // reads it (it used the 15m ATR whatever the timeframe).
        const atr = atrAt(bars, bars.findIndex((b) => b.time === r.time)) ?? d.atr;
        const beyond = r.side === 'SHORT' ? r.extreme - s.mid : s.mid - r.extreme;
        slPips = Math.max((beyond + 0.25 * atr) / s.pip, (0.5 * atr) / s.pip, 3);
      } else {
        // The EMA cross (trend) or Donchian breakout on the book's own
        // timeframe, on closed bars, once per signal bar — trendEntry, the same
        // rule backtestStrategy replays.
        const tf = st.timeframes?.[0] ?? '15m';
        const all = this.liveCandles(s.symbol, tf) ?? [];
        if (!freshClose(all)) continue; // the signal bar closed a while ago: too late to enter at its close
        const bars = all.slice(0, -1);
        // Too little history for a meaningful signal; ADX needs ~2×14 bars to warm up.
        if (bars.length < (st.adxFilter ? 50 : 30)) continue;
        const i = bars.length - 1;
        const e = trendEntry(st, bars, i, entrySeries(st, bars));
        this.crossSeen ??= new Map();
        if (!e || this.crossSeen.get(st.id) === bars[i].time) continue;
        this.crossSeen.set(st.id, bars[i].time);
        if ((e.side === 'BUY' && !wantLong) || (e.side === 'SELL' && !wantShort)) continue;
        side = e.side;
        slPips = Math.max(e.risk / s.pip, 3);
      }
      if (!side) continue;
      if (!inSessions(st, Date.now() / 1000)) continue; // the book trades only in the sessions it names

      // The book's own R:R ("TP at 1:4.5") sizes the target; 2.5 is only the
      // default for a book that names none.
      const rr = strategyRewardRisk(st) ?? STRATEGY_DEFAULT_RR;
      const t = this.openTrade({
        symbol: s.symbol, side, source: 'Strategy', strategyId: st.id,
        slPips, tpPips: st.chandelier ? null : slPips * rr,
        maxHoldMs: strategyMaxHoldMs(st),
        context: {
          setup: bookSetup(st),
          adxFilter: !!st.adxFilter,
          trail: st.chandelier ? 'chandelier' : null,
          tf: st.timeframes?.[0] ?? '15m',
          rr,
          backtestAvgR: st.backtest?.avgR ?? null,
        },
      });
      if (t) this.strategyOpen.set(`${st.id}:${s.symbol}`, t.id);
    }
  }

  // Chandelier trailing stop for open trades whose book trails: when a bar of
  // the book's timeframe closes, the stop moves to that bar's Chandelier level
  // if that is tighter — the rule backtestStrategy replays, never loosened.
  trailStops(s) {
    for (const t of this.trades) {
      if (t.status !== 'open' || t.symbol !== s.symbol || t.context?.trail !== 'chandelier') continue;
      const all = this.liveCandles(s.symbol, t.context.tf ?? '15m') ?? [];
      if (!freshClose(all)) continue;
      const bars = all.slice(0, -1);
      const last = bars[bars.length - 1];
      if (!last || t.trailedAt === last.time || last.time * 1000 < (Number(t.openedAt) || 0)) continue;
      t.trailedAt = last.time;
      const ce = chandelierSeries(bars).at(-1);
      if (!ce) continue;
      const next = t.side === 'BUY' ? Math.max(t.sl, ce.long) : Math.min(t.sl, ce.short);
      if (next !== t.sl) { t.sl = next; this.tradesVersion += 1; }
    }
  }

  getTrades() {
    return this.trades;
  }

  tradeStats() {
    const closed = this.accountTrades();
    const open = this.trades.filter((t) => t.status === 'open');
    const netPnl = closed.reduce((a, t) => a + t.pnl, 0);
    const wins = closed.filter((t) => t.pnl > 0);
    const losses = closed.filter((t) => t.pnl <= 0);
    const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((a, t) => a + t.pnl, 0));
    return {
      netPnl: +netPnl.toFixed(2),
      winRate: closed.length ? Math.round((wins.length / closed.length) * 100) : 0,
      closedCount: closed.length,
      openCount: open.length,
      profitFactor: grossLoss > 0 ? +(grossWin / grossLoss).toFixed(2) : grossWin > 0 ? 99 : 0,
    };
  }
}

export const engine = new MarketEngine();
export const volatilityPips = (s) => {
  const m1 = s.candlesByTf.get('1m');
  const tail = m1.slice(-20);
  if (!tail.length) return 0;
  return tail.reduce((acc, c) => acc + (c.high - c.low) / s.pip, 0) / tail.length;
};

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
  const rsi = calcRsi(candles.slice(0, i).map((x) => x.close));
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

// ── Reversal backtest ────────────────────────────────────────────────────────
// Replays every reversal on CLOSED bars the way the engine trades it: entry at
// the reversal bar's close, stop beyond the swept extreme (+0.25 ATR, at least
// 0.5 ATR), target at `rr` times the stop, closed at market after `maxBars`.
// Pessimistic by construction — a bar that touches both levels is a loss — and
// one position at a time, like an armed book. Trades whose window runs past the
// data are left out rather than guessed. The detector's thresholds are NOT
// tuned against this: fitting them to a few hundred bars would fit noise.
function atrAt(candles, i, n = 14) {
  if (i < n) return null;
  let sum = 0;
  for (let k = i - n + 1; k <= i; k++) {
    const c = candles[k];
    const p = candles[k - 1];
    sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  return sum / n;
}

// ── Strategy backtest ────────────────────────────────────────────────────────
// Replays a book's own entry rule over past bars of its timeframe with the stop
// and target math checkStrategies trades live: a reversal book enters on each
// sweep / RSI-exhaustion print with the stop beyond the extreme, a trend book on
// each closed-bar EMA 9/21 cross with a 1.4×ATR stop; the target is the book's
// R:R (2.5 by default). Like the live engine there is no time stop unless
// maxBars is given, so a trade still open when the data ends is left out rather
// than guessed. `spread` (price units) is charged on every trade, `minRisk` is
// the live 3-pip floor. A book passes with at least MIN_BACKTEST_TRADES trades
// and a positive average R.
// `swap(side, price, fromSec, toSec)` returns the overnight financing for a
// holding in price units (signed), or null when it is not modelled; a bar with
// a `spread` (the feed's own ask − bid) is charged that when it is wider than
// the configured `spread`, so rollover and news spikes cost what they did.
// `news`: { events: [{ time, currency }], currencies, minutes } — high-impact
// releases from the archive; no entry within `minutes` of one on the pair's
// currencies, as live trading pauses. Only bars after the first archived event
// are covered; the result says how many trades that was.
export function backtestStrategy(book, candles, {
  spread = 0, minRisk = 0, rr: rrIn = null, maxBars = Infinity, closesWeekend = false, criteria = {}, swap = null, news = null,
} = {}) {
  const closed = (candles ?? []).slice(0, -1); // the last bar is still forming
  // The bar spacing, and what counts as the market shutting (a weekend): live
  // trading closes FX/index/stock positions at the Friday close
  // (closeWeekendPositions), so the backtest closes them at the last bar before
  // such a gap instead of carrying them through it.
  let step = Infinity;
  for (let k = 1; k < Math.min(closed.length, 60); k++) step = Math.min(step, closed[k].time - closed[k - 1].time);
  const shutGap = Math.max(1.5 * step, 6 * 3600);
  const reversal = isReversalBook(book);
  const rr = rrIn ?? strategyRewardRisk(book) ?? STRATEGY_DEFAULT_RR;
  const dirs = book?.directions ?? [];
  const wantLong = !dirs.length || dirs.includes('bull');
  const wantShort = !dirs.length || dirs.includes('bear');
  const series = reversal ? null : entrySeries(book, closed);
  const pause = news?.minutes > 0 && news.events?.length
    ? news.events.filter((e) => (news.currencies ?? []).includes(String(e.currency ?? '').toUpperCase())).map((e) => e.time).sort((a, b) => a - b)
    : null;
  const newsFrom = pause?.length ? Math.min(...news.events.map((e) => e.time)) : null;
  let newsSkipped = 0;
  const nearRelease = (t) => {
    if (!pause?.length) return false;
    const w = news.minutes * 60;
    let lo = 0;
    let hi = pause.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pause[m] < t - w) lo = m + 1; else hi = m; }
    return lo < pause.length && pause[lo] <= t + w;
  };
  const trail = book?.chandelier ? chandelierSeries(closed) : null;
  const trades = [];
  let busyUntil = -1;
  for (let i = EMA_SLOW; i < closed.length - 1; i++) {
    if (i <= busyUntil) continue;
    const atr = atrAt(closed, i);
    if (!(atr > 0)) continue;
    const entry = closed[i].close;
    let side = null;
    let risk = 0;
    let kind = 'cross';
    if (reversal) {
      const r = reversalAt(closed, i);
      if (!r) continue;
      side = r.side === 'LONG' ? 'BUY' : 'SELL';
      const beyond = r.side === 'SHORT' ? r.extreme - entry : entry - r.extreme;
      risk = Math.max(beyond + 0.25 * atr, 0.5 * atr, minRisk);
      kind = r.kind;
    } else {
      const e = trendEntry(book, closed, i, series);
      if (!e) continue;
      side = e.side;
      risk = Math.max(e.risk, minRisk);
      kind = e.kind;
    }
    if (!side || (side === 'BUY' && !wantLong) || (side === 'SELL' && !wantShort)) continue;
    // Entry is at this bar's close, the next bar's open time.
    if (!inSessions(book, closed[i + 1].time)) continue;
    if (nearRelease(closed[i + 1].time)) { newsSkipped += 1; continue; }
    const dir = side === 'BUY' ? 1 : -1;
    let sl = entry - dir * risk;
    // A trailing book has no fixed target: the Chandelier stop takes it out.
    const tp = trail ? dir * Infinity : entry + dir * risk * rr;
    const last = Number.isFinite(maxBars) ? i + maxBars : closed.length - 1;
    let R = null;
    let exit = last;
    let weekend = false;
    for (let j = i + 1; j <= Math.min(last, closed.length - 1); j++) {
      const c = closed[j];
      // The stop is assumed first when one bar reaches both, as live.
      if (dir > 0 ? c.low <= sl : c.high >= sl) {
        const fill = dir > 0 ? Math.min(c.open, sl) : Math.max(c.open, sl); // a gap fills past the stop
        R = ((fill - entry) * dir) / risk;
        exit = j;
        break;
      }
      if (dir > 0 ? c.high >= tp : c.low <= tp) { R = rr; exit = j; break; }
      if (closesWeekend && j + 1 < closed.length && closed[j + 1].time - c.time > shutGap) {
        R = ((c.close - entry) * dir) / risk;
        exit = j;
        weekend = true;
        break;
      }
      // Trail after the bar closes, only ever tighter — the next bar sees it.
      const ce = trail?.[j];
      if (ce) sl = dir > 0 ? Math.max(sl, ce.long) : Math.min(sl, ce.short);
    }
    if (R == null) {
      if (!Number.isFinite(maxBars) || last > closed.length - 1) break; // unresolved: unknown, not a loss
      R = ((closed[last].close - entry) * dir) / risk;
    }
    const stopped = exit < last;
    const outcome = weekend ? 'weekend' : !trail && R >= rr ? 'tp' : trail && stopped && R >= 0 ? 'trail' : R < 0 && stopped ? 'sl' : 'time';
    const paid = Math.max(spread, Number(closed[i].spread) || 0);
    const fin = swap ? swap(side, entry, closed[i].time, closed[exit].time) : null;
    trades.push({
      time: closed[i].time, exitTime: closed[exit].time, side, kind, outcome,
      R: +(R - paid / risk + (fin ?? 0) / risk).toFixed(3),
      costR: +(paid / risk).toFixed(3),
      swapR: fin == null ? null : +(fin / risk).toFixed(3),
    });
    busyUntil = exit;
  }
  // Held-out check: the trades opened in the last OUT_OF_SAMPLE of the bars.
  const splitTime = closed.length ? closed[Math.floor(closed.length * (1 - OUT_OF_SAMPLE))]?.time ?? Infinity : Infinity;
  const summary = ({ trades: _t, passed: _p, reason: _r, ...rest }) => rest;
  const inSample = backtestStats(trades.filter((t) => t.time < splitTime));
  const outOfSample = backtestStats(trades.filter((t) => t.time >= splitTime));
  const windows = windowStats(trades, closed);
  const all = backtestStats(trades, { ...criteria, outOfSample, windows });
  return {
    version: BACKTEST_VERSION,
    setup: bookSetup(book),
    adxFilter: !reversal && !!book?.adxFilter,
    chandelier: !!book?.chandelier,
    sessions: sessionKey(book),
    swapModelled: trades.some((t) => t.swapR != null),
    newsPause: newsFrom == null ? null : { from: newsFrom, skipped: newsSkipped, covered: trades.filter((t) => t.time >= newsFrom).length },
    avgSwapR: trades.length ? +(trades.reduce((a, t) => a + (t.swapR ?? 0), 0) / trades.length).toFixed(3) : 0,
    avgCostR: trades.length ? +(trades.reduce((a, t) => a + t.costR, 0) / trades.length).toFixed(3) : 0,
    rr,
    bars: closed.length,
    ...all,
    inSample: summary(inSample),
    outOfSample: summary(outOfSample),
    windows,
    monteCarlo: monteCarloDrawdown(trades),
  };
}

// The trades of each of WALK_WINDOWS equal stretches of bars: { from, to,
// count, avgR }. A stretch with no trades made no money.
export function windowStats(trades, bars, k = WALK_WINDOWS) {
  if (!bars.length) return [];
  const edge = (w) => (w >= k ? Infinity : bars[Math.floor((w * bars.length) / k)].time);
  return Array.from({ length: k }, (_, w) => {
    const inWin = trades.filter((t) => t.time >= edge(w) && t.time < edge(w + 1));
    const sum = inWin.reduce((a, t) => a + t.R, 0);
    return { from: edge(w), to: w + 1 < k ? edge(w + 1) : bars[bars.length - 1].time, count: inWin.length, avgR: inWin.length ? +(sum / inWin.length).toFixed(3) : 0 };
  });
}

export function backtestStats(trades, {
  minTrades = MIN_BACKTEST_TRADES, minProfitFactor = MIN_BACKTEST_PF, outOfSample = null,
  windows = null, minPositiveWindows = MIN_POSITIVE_WINDOWS,
} = {}) {
  let totalR = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  let gain = 0;
  let loss = 0;
  for (const t of trades) {
    totalR += t.R;
    peak = Math.max(peak, totalR);
    maxDrawdownR = Math.max(maxDrawdownR, peak - totalR);
    if (t.R > 0) gain += t.R; else loss -= t.R;
  }
  const count = trades.length;
  const wins = trades.filter((t) => t.R > 0).length;
  const avgR = count ? totalR / count : 0;
  const profitFactor = loss > 0 ? +(gain / loss).toFixed(2) : gain > 0 ? 99 : 0;
  // Win rate needed to break even at the R the wins and losses actually made:
  // a 2.5R book breaks even near 29%, so its win rate is judged against that.
  const avgWinR = wins ? gain / wins : 0;
  const avgLossR = count - wins ? loss / (count - wins) : 0;
  const breakevenWinRate = avgWinR + avgLossR > 0 ? avgLossR / (avgWinR + avgLossR) : null;
  let reason = null;
  if (count < minTrades) reason = `only ${count} trade${count === 1 ? '' : 's'} in the history — needs ${minTrades}`;
  else if (avgR <= 0) reason = avgR < -0.005 ? `loses ${Math.abs(avgR).toFixed(2)}R per trade` : 'breaks even at best — no edge after costs';
  else if (profitFactor < minProfitFactor) reason = `profit factor ${profitFactor} is below ${minProfitFactor}`;
  else if (outOfSample && outOfSample.avgR <= 0) {
    reason = `made money on the older bars but ${outOfSample.count ? `lost ${Math.abs(outOfSample.avgR).toFixed(2)}R per trade` : 'took no trades'} on the most recent ${Math.round(OUT_OF_SAMPLE * 100)}%`;
  } else if (windows?.length && windows.filter((w) => w.avgR > 0).length < Math.min(minPositiveWindows, windows.length)) {
    reason = `made money in only ${windows.filter((w) => w.avgR > 0).length} of ${windows.length} periods — needs ${Math.min(minPositiveWindows, windows.length)}`;
  }
  return {
    trades,
    count,
    wins,
    winRate: count ? wins / count : 0,
    breakevenWinRate: breakevenWinRate == null ? null : +breakevenWinRate.toFixed(3),
    avgWinR: +avgWinR.toFixed(2),
    avgLossR: +avgLossR.toFixed(2),
    avgR: +avgR.toFixed(3),
    // Spread of single-trade results: what a forward test compares against.
    sdR: count > 1 ? +Math.sqrt(trades.reduce((a, t) => a + (t.R - avgR) ** 2, 0) / (count - 1)).toFixed(3) : null,
    totalR: +totalR.toFixed(2),
    profitFactor,
    maxDrawdownR: +maxDrawdownR.toFixed(2),
    passed: reason == null,
    reason,
  };
}

export function backtestReversals(candles, { rr = 2.5, maxBars = 16, lookback = REVERSAL_LOOKBACK } = {}) {
  const closed = (candles ?? []).slice(0, -1); // the last bar is still forming
  const trades = [];
  let busyUntil = -1;
  for (let i = 0; i < closed.length - 1; i++) {
    if (i <= busyUntil) continue;
    const r = reversalAt(closed, i, lookback);
    const atr = r ? atrAt(closed, i) : null;
    if (!r || !(atr > 0)) continue;
    const dir = r.side === 'LONG' ? 1 : -1;
    const entry = closed[i].close;
    const beyond = r.side === 'SHORT' ? r.extreme - entry : entry - r.extreme;
    const risk = Math.max(beyond + 0.25 * atr, 0.5 * atr);
    const sl = entry - dir * risk;
    const tp = entry + dir * risk * rr;
    const last = i + maxBars;
    let R = null;
    let exit = last;
    for (let j = i + 1; j <= Math.min(last, closed.length - 1); j++) {
      const c = closed[j];
      if (dir > 0 ? c.low <= sl : c.high >= sl) { R = -1; exit = j; break; }
      if (dir > 0 ? c.high >= tp : c.low <= tp) { R = rr; exit = j; break; }
    }
    if (R == null) {
      if (last > closed.length - 1) break; // window not over yet — unknown, not a loss
      R = ((closed[last].close - entry) * dir) / risk;
    }
    trades.push({ time: r.time, side: r.side, kind: r.kind, R, outcome: R === rr ? 'tp' : R === -1 ? 'sl' : 'time' });
    busyUntil = exit;
  }
  const totalR = trades.reduce((a, t) => a + t.R, 0);
  const wins = trades.filter((t) => t.R > 0).length;
  return {
    trades,
    count: trades.length,
    wins,
    winRate: trades.length ? wins / trades.length : 0,
    avgR: trades.length ? totalR / trades.length : 0,
    totalR,
    rr,
    maxBars,
  };
}
