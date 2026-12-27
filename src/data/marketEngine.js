// ── FxOrbit simulated market engine ──────────────────────────────────────────
// Generates realistic candle history per pair and streams live ticks via a
// tiny pub/sub. Data is simulated client-side; anchors sit near real market
// levels so the terminal feels alive without an API key.

import {
  accountBalance, contractSize, inAccount, isTradingPaused, loadSettings, saveSettings, startNewAccount, stopTradingForToday, UNIVERSE, loadStrategies, saveStrategies,
} from './settings';
import {
  PLAYBOOK, READ, SESSIONS, STRATEGY_DEFAULT_RR, atrAt, calcRsi, chandelierSeries, entrySeries, inSessions, latestReversal, playbookFor, sessionOpen, setupExit, trendEntry,
} from './rules';
import { loadVolCurve } from './volCurve';
import { backtestCovers, forwardVerdict } from './backtest';
import { bookSetup, isReversalBook, strategyMaxHoldMs, strategyRewardRisk } from '../utils/riskReward';
import { nyCloseOn, swapCost } from './costs';
import { verdictOf, statR } from '../utils/tradeStats';
import { tiltState } from '../utils/tilt';
import { findLeaks, leakLine, leakMatching } from '../utils/leaks';
import { patternAtEntry } from '../utils/candlePatterns';
import {
  MAX_ORDERS, cleanOrder, loadOrders, loadWatched, orderName, saveOrders, saveWatched,
} from './orders';

export const TIMEFRAMES = ['1m', '5m', '15m', '1H', '4H', '1D'];

// What a price chart offers. Wider than TIMEFRAMES, which is what signals,
// strategies and backtests run on.
export const CHART_TIMEFRAMES = ['1m', '2m', '3m', '5m', '10m', '15m', '30m', '1H', '4H', '1D', '1W'];

const TF_MINUTES = {
  '1m': 1, '2m': 2, '3m': 3, '5m': 5, '10m': 10, '15m': 15, '30m': 30, '1H': 60, '4H': 240, '1D': 1440, '1W': 10080,
};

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

const HISTORY_RETRY_MS = 30_000;

// Bars are bucketed on epoch-aligned boundaries (see genHistory), so the wall
// clock alone says when the running candle closes: 4H bars at 00/04/08… UTC
// and daily bars at midnight UTC.
export const tfPeriodMs = (tf) => (TF_MINUTES[tf] ?? 1) * 60000;

// engine.feedStatus as a suffix for a symbol's label (Signals picker, chart caption).
export const FEED_NOTE = { live: '', stale: ' — no fresh price', waiting: ' — waiting for the feed' };

export const barCloseIn = (tf, now = Date.now(), symbol = null) => {
  if (tf === '1W') return weekCloseAt(now, symbol) - now;
  const period = tfPeriodMs(tf);
  return period - (now % period);
};

// A weekly bar ends with the trading week: Friday 17:00 New York, or Monday
// 00:00 UTC for crypto (the epoch grid would end weeks on a Thursday).
function weekCloseAt(now, symbol) {
  const day = Math.floor(now / 86_400_000) * 86_400;
  const weekday = new Date(now).getUTCDay();
  if (UNIVERSE.find((d) => d.symbol === symbol)?.alwaysOpen) return (day + (((8 - weekday) % 7) || 7) * 86_400) * 1000;
  const friday = nyCloseOn(day + ((5 - weekday + 7) % 7) * 86_400) * 1000;
  return friday > now ? friday : nyCloseOn(day + 7 * 86_400) * 1000;
}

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

// FX and the index CFDs trade 24/5: the tape stops when New York closes on
// Friday (22:00 UTC) and prints again when Sydney opens on Sunday. Whatever the
// feed shows in between is Friday's last print, not a live price. Crypto is the
// exception — `alwaysOpen` instruments keep trading straight through the
// weekend, so the close is decided per symbol, never for the book as a whole.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const reopenLabel = (d) => (d
  ? `${WEEKDAYS[d.getUTCDay()]} ${String(d.getUTCHours()).padStart(2, '0')}:00 UTC`
  : '');

// The FX week runs from 17:00 New York on Sunday to 17:00 New York on Friday:
// 22:00 UTC in winter, 21:00 UTC under US daylight time (costs.js).
export function marketClosed(now = new Date()) {
  const day = now.getUTCDay();
  const dayStart = Math.floor(now.getTime() / 86_400_000) * 86_400;
  const nowSec = now.getTime() / 1000;
  const closed = (day === 5 && nowSec >= nyCloseOn(dayStart)) || day === 6
    || (day === 0 && nowSec < nyCloseOn(dayStart));
  if (!closed) return { closed: false, reopensAt: null };
  const sunday = dayStart + (day === 5 ? 2 : day === 6 ? 1 : 0) * 86_400;
  return { closed: true, reopensAt: new Date(nyCloseOn(sunday) * 1000) };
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

export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededRand(seed) {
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

// Crypto volume is fractions of a coin per minute: rounding to integers made it 0.
const vol4 = (v) => (Number.isFinite(Number(v)) ? +Number(v).toFixed(4) : 0);
const CURRENCY_GROUPS = new Set(['Major', 'Cross', 'Exotic', 'Metal']);
// The News desk exists to trade releases, so the news pause does not apply to
// a trade the user places from it (source 'News AI', newsEngine.NEWS_SOURCE;
// not imported: newsEngine imports this module).
const pausedByNews = (source) => source !== 'News AI';
// The newest bar is still forming and opened within the last two minutes, so
// the bar before it has only just closed.
// The timeframe auto-trade reads: the playbook's (rules.PLAYBOOK).
const AUTO_TF = '1D';
const freshClose = (bars) => bars.length > 1 && Date.now() / 1000 - bars[bars.length - 1].time <= 120;
// Collaborators share one archive (data/fxorbit.db through git), so two machines
// counting T-001, T-002… would mint the same id and one trade would overwrite
// the other. Time + randomness is unique without coordination and still sorts
// by open time.
export const newTradeId = () =>
  `T-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5).padEnd(3, '0')}`.toUpperCase();

// A trade's review, in one shape: short lists of short strings, a known emotion,
// a yes/no/unknown rule check and capped notes (the archive keeps it as JSON).
export const MISTAKES = ['Entered early', 'Entered late', 'Moved stop', 'Took profit early', 'Oversized', 'Revenge trade', 'Off-plan trade', 'Ignored news'];
export const EMOTIONS = ['calm', 'confident', 'anxious', 'fearful', 'greedy', 'frustrated', 'bored'];
const shortList = (v, max) => [...new Set((Array.isArray(v) ? v : [])
  .map((x) => String(x ?? '').trim().slice(0, 40)).filter(Boolean))].slice(0, max);
export function normalizeJournal(j = {}) {
  return {
    tags: shortList(j.tags, 12),
    mistakes: shortList(j.mistakes, 12),
    emotion: EMOTIONS.includes(j.emotion) ? j.emotion : null,
    rulesFollowed: j.rulesFollowed === true ? true : j.rulesFollowed === false ? false : null,
    notes: String(j.notes ?? '').slice(0, 1500),
  };
}

// A trade whose last exit check is older than this was not watched in between
// (sleep, feed outage, throttled tab): its stop fills at the level, not the gap.
const UNWATCHED_MS = 3 * 60_000;
// How often strategy entries, trailing stops and the daily limit are checked.
const CADENCE_MS = 7_000;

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
    this.autoOpen = new Map();     // symbol -> tradeId
    this.orders = [];              // paper limit and stop orders waiting for their price
    this.at = null;                // the moment being replayed (replayMissed), else null: now
    this.watched = new Map();      // symbol -> when its orders and trades were last checked (ms)
    this.catching = new Set();     // symbols whose missed time is being replayed
    this.bookReady = true;         // false while the archived trades are still loading (persistence.js)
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
    // Here, not at load: a tab that waited while another traded must not fill
    // orders that one already filled or cancelled.
    this.orders = loadOrders();
    this.watched = loadWatched();
    this.watchedBefore = new Map(this.watched);
    startNewAccount();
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
        if (t.status === 'open' && t.symbol === sym && this.manages(t)) this.closeTrade(t, this.lastLivePrice(s) ?? t.entry, 'Pair disabled');
      }
      this.dropOrders((o) => o.symbol === sym);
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

  // Strategy entries and trailing stops run every few seconds per symbol, timed
  // by the clock, not by counting ticks: a hidden tab gets about one timer a
  // minute, and counting 8 of those put entries 8 minutes apart against a
  // 2-minute entry window. Feed messages also run it (applyTvCandle).
  runCadence(s, now = Date.now()) {
    if (now - (s.cadenceAt ?? 0) < CADENCE_MS) return;
    s.cadenceAt = now;
    this.trailStops(s);
    this.checkStrategies(s);
  }

  tick() {
    this.tickCount += 1;
    const now = Date.now();
    // Open losses count toward the daily limit, so it can trip with nothing new
    // being opened; checked every few seconds, not every tick.
    if (now - (this.dailyCheckedAt ?? 0) >= CADENCE_MS) {
      this.dailyCheckedAt = now;
      this.checkDailyLoss();
    }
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
        if (live != null && this.bookOpenFor(s) && this.upToDate(s)) {
          this.checkOrders(s, live);
          this.checkTradeExits(s, live);
          this.maybeAutoTrade(s);
          this.runCadence(s, now);
        }
        continue;
      }
      // Feed down: positions still close for the weekend, at the last real price
      // the feed sent (none: they stay open; the walk below is never a fill).
      this.closeWeekendPositions(s);
      // With the live feed switched on (feedWanted, set by syncTvFeed) nothing is
      // invented while the link is down or still connecting: every price and bar
      // holds where the feed left it, and the history is asked for again on return
      // (setLive). The walk below is the demo, for a terminal whose live feed is
      // switched off in Settings; it used to start on every bridge restart.
      if (this.feedWanted) continue;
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

  // A price the feed sent (1m bar or tick). s.mid alone counts only when the
  // symbol was declared live outright (setTvLive / markAllTv(true): tests and
  // scripts standing in for the feed; the app only ever declares symbols not
  // live). s.tv alone is not enough: a higher-timeframe bar sets it before any
  // price arrives, while s.mid is still the catalog seed (gold 2384 against
  // ~3600), and signals then closed at the seed.
  // What a symbol's price is worth, for the pages: 'live' (the feed sent one in
  // the last 2 minutes), 'stale' (longer ago: market shut, feed dropped) or
  // 'waiting' (none yet: s.mid is the catalog's starting price, and nothing
  // opens or closes on it).
  feedStatus(s) {
    if (!(Number(s?.lastLiveMid) > 0)) return 'waiting';
    return Date.now() - (Number(s.lastLiveAt) || 0) <= 120_000 ? 'live' : 'stale';
  }

  lastLivePrice(s) {
    if (Number.isFinite(s?.lastLiveMid) && s.lastLiveMid > 0) return s.lastLiveMid;
    return s?.tv && s.declaredLive && s.liveTfs.size === 0 && Number.isFinite(s.mid) && s.mid > 0 ? s.mid : null;
  }

  closeWeekendPositions(s) {
    if (symbolMarketClosed(s.symbol).closed === false) return;
    const price = this.lastLivePrice(s);
    if (price == null || !this.upToDate(s)) return;
    this.checkTradeExits(s, price);
    for (const t of this.trades) {
      if (t.status === 'open' && t.symbol === s.symbol && this.manages(t) && !t.context?.holdWeekend) this.closeTrade(t, price, 'Weekend Close');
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
    s.declaredLive = live;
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
      s.lastLiveAt = Math.min(Date.now(), (last.time + 60) * 1000); // the bar's end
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
    s.lastLiveAt = Math.min(Date.now(), (c.time + 60) * 1000);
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
    if (this.bookOpenFor(s) && this.upToDate(s)) {
      this.checkOrders(s, c.close, c);
      this.checkTradeExits(s, c.close, c);
      this.maybeAutoTrade(s);
      this.runCadence(s);
    }
    // Signal exits too (App sets the hook; signalEngine imports this module).
    const now = Date.now();
    if (this.afterCandle && now - (this.afterCandleAt ?? 0) >= 1000) {
      this.afterCandleAt = now;
      this.afterCandle();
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
    s.lastLiveAt = Date.now();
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
    if (this.bookOpenFor(s) && this.upToDate(s)) {
      this.checkOrders(s, s.mid);
      this.checkTradeExits(s);
    }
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
    const atr = c15.length < 15 ? s.mid * s.vol * 4 : atrAt(c15, c15.length - 1);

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
  // The book starts empty and is restored from the archive on boot (see
  // src/data/persistence.js); there is no generated demo history.
  //
  // Every numeric column in trade_history is nullable — an open trade has no
  // exit, pips, pnl or closed_at at all — and the pages format those fields
  // directly, so a raw NULL would throw inside fmt() and blank the page.
  // Coerce once, at the archive boundary.
  loadTrades(rows) {
    const incoming = (rows ?? []).filter((r) => r?.id && r.symbol && r.side && r.status);
    if (!incoming.length) return 0;
    // Trades that were open before this start: nobody checked them since then.
    for (const r of incoming) {
      if (r.status === 'open' && !this.trades.some((t) => t.id === r.id)) {
        this.watched.set(r.symbol, this.watchedBefore?.get(r.symbol) ?? (Number(r.openedAt) || Date.now()));
      }
    }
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
    const now = new Date(this.now());
    const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    let realized = 0;
    for (const t of this.accountTrades(settings)) if ((Number(t.closedAt) || 0) >= dayStart) realized += Number(t.pnl) || 0;
    let open = 0;
    for (const t of this.trades) {
      if (t.status !== 'open') continue;
      const price = this.lastLivePrice(this.states.get(t.symbol));
      if (price != null) open += this.pnlAt(t, price).pnl;
    }
    // Active signals are positions too until they close (signalEngine sets the hook).
    for (const sig of this.activeSignalPositions?.() ?? []) {
      const price = this.lastLivePrice(this.states.get(sig.symbol));
      if (price != null) open += this.pnlAt(sig, price).pnl;
    }
    const startBalance = this.accountEquity() - realized;
    return { realized, open, startBalance, pct: startBalance > 0 ? ((realized + open) / startBalance) * 100 : 0 };
  }

  // Trips the daily loss limit: pauses new entries until 00:00 UTC.
  checkDailyLoss(settings = loadSettings()) {
    const limit = Number(settings.dailyLossLimitPct) || 0;
    if (limit <= 0 || isTradingPaused(this.now())) return false;
    const day = this.dailyResult(settings);
    if (day.pct > -limit) return false;
    // Replaying an earlier day: that day was over the limit, today is not paused for it.
    if (Math.floor(this.now() / 86_400_000) !== Math.floor(Date.now() / 86_400_000)) return true;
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
    // One entry per instrument and side: the books of an instrument split one
    // trade's risk between them (bookShare), so together they lean once, and a
    // book joining a side its instrument already holds adds no new lean.
    const held = new Map([
      ...this.trades.filter((t) => t.status === 'open').map((t) => [t.symbol, t.side]),
      ...(this.activeSignalSides?.() ?? []).map((x) => [x.symbol, x.side]),
    ].map((p) => [p.join('|'), p]));
    if (held.has(`${symbol}|${side}`)) return null;
    const positions = [...held.values()];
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
    const block = pausedByNews(source) ? this.entryBlockReason?.(symbol, this.now()) : null;
    if (block) return block;
    if (symbolMarketClosed(symbol, new Date(this.now())).closed) return `the ${symbol} market is closed`;
    const risk = this.riskBlock(symbol, side);
    if (risk) return risk;
    if (isTradingPaused(this.now())) return 'trading is paused for today';
    if (source === 'Manual' || source === 'News AI') {
      const tilt = this.tilt();
      if (tilt.block) return tilt.block;
    }
    if (!s.tv || this.lastLivePrice(s) == null) return `${symbol} has no live price yet`;
    return null;
  }

  // Tilt guard (utils/tilt.js): the trader's own trades after losses.
  tilt(settings = loadSettings()) {
    return tiltState(this.trades, this.now(), settings.tiltGuard);
  }

  // Leak finder (utils/leaks.js) over the closed book, worked out again only
  // when the book changes. Replay practice is not the trader's record.
  leaks() {
    if (this.leakCache?.v !== this.tradesVersion) {
      this.leakCache = { v: this.tradesVersion, out: findLeaks(this.trades.filter((t) => t.source !== 'Replay'), { now: this.now() }) };
    }
    return this.leakCache.out;
  }

  // The solid leak a trade opened now would fall in (leak guard), or null.
  leakFor(symbol, side, source, settings = loadSettings()) {
    if (settings.leakGuard === false) return null;
    const context = { ...this.entryContext(this.states.get(symbol)), ...(source === 'AI Signal' ? { setup: 'donchian55' } : {}) };
    return leakMatching(this.leaks().leaks, { symbol, side, source, status: 'open', openedAt: this.now(), context });
  }

  // Which machine opened a trade (the bridge's id, persistence.hydrateTrades). A
  // synced book holds the other machine's open trades too; only the machine that
  // opened one closes it, so the two never book different exits. Trades from
  // before this, or with no id known yet, are managed wherever they are open.
  ownerStamp() {
    return this.machine ? { machine: this.machine } : {};
  }

  manages(t) {
    const owner = t?.context?.machine;
    return !owner || !this.machine || owner === this.machine;
  }

  // Everything open: trades plus live signals, which the pages show as one book.
  openPositions() {
    return [...this.trades.filter((t) => t.status === 'open'), ...(this.activeSignalPositions?.() ?? [])];
  }

  hasOpenTrade(symbol) {
    return this.trades.some((t) => t.status === 'open' && t.symbol === symbol);
  }

  // An armed book holds its own position: only its own open trade, or one that
  // is not a book's (manual, a signal, the agent team), keeps it out. Sharing
  // one position between the books of an instrument let the fastest take it:
  // replayed together (2026-12-24) the gold 55-day breakout kept 1 of its 14
  // trades and the 4H breakout 18 of 101, so no forward test read its own book.
  busyFor(symbol, source, strategyId) {
    const book = source === 'Strategy' && strategyId;
    return this.trades.some((t) => t.status === 'open' && t.symbol === symbol
      && (!book || t.source !== 'Strategy' || t.strategyId === strategyId));
  }

  // The share of the risk per trade one book's position takes: the armed books
  // of an instrument split it, so six books on gold risk together what one
  // trade does. R is measured against the stop, whatever the size.
  // A trial book (riskScale) takes its own fixed fraction and is left out of the
  // split, so arming one does not shrink the other books' positions.
  bookShare(symbol, strategyId = null) {
    const scale = this.strategies.find((b) => b.id === strategyId)?.riskScale;
    if (scale > 0 && scale < 1) return scale;
    return 1 / Math.max(1, this.strategies.filter((b) => b.armed && b.pair === symbol && backtestCovers(b) && !(b.riskScale > 0 && b.riskScale < 1)).length);
  }

  openTrade({ symbol, side, source = 'Manual', strategyId = null, slPips, tpPips, note = null, maxHoldMs = null, context = null, fillPrice = null }) {
    const s = this.states.get(symbol);
    const share = source === 'Strategy' && strategyId ? this.bookShare(symbol, strategyId) : 1;
    if (!s || this.busyFor(symbol, source, strategyId) || this.hasActiveSignal?.(symbol) || (pausedByNews(source) && this.entryBlock?.(symbol, this.now()))
      || symbolMarketClosed(symbol, new Date(this.now())).closed || isTradingPaused(this.now()) || this.riskBlock(symbol, side)) return null;
    // Without the bridge the engine is a random walk, and those fills would sit
    // in the archived book forever and drag the balance with them.
    if (!s.tv) return null;
    const mid = this.lastLivePrice(s);
    if (mid == null) return null;
    const dir = side === 'BUY' ? 1 : -1;
    // A stop within the spread is hit by the next tick (the entry pays the
    // spread, exits trigger on mid): widen it to the floor, keeping the R:R.
    const floor = this.minStopPips(s);
    if (Number(slPips) > 0 && slPips < floor) {
      if (Number(tpPips) > 0) tpPips *= floor / slPips;
      slPips = floor;
    }
    // A buy fills at the ask and a sell at the bid. The whole spread is charged
    // at entry (exits trigger on mid), the way the backtest charges it, so paper
    // results carry the cost a broker would take.
    // A waiting order brings its own fill (checkOrders), spread and slippage included.
    const entry = fillPrice > 0 ? fillPrice : this.entryFill(s, mid, side);
    const sl = entry - dir * slPips * s.pip;
    // No tpPips: no target (a trailing stop exits it). 0 is a missing level.
    const tp = tpPips > 0 ? entry + dir * tpPips * s.pip : 0;
    const trade = {
      id: newTradeId(),
      symbol, side, lots: Math.max(MIN_LOTS, Math.floor(this.riskLots(slPips, symbol) * share * 1e6) / 1e6), entry, sl, tp,
      openedAt: this.now(), openTick: this.tickCount,
      source, strategyId, status: 'open', note,
      maxHoldMs: Number(maxHoldMs) > 0 ? Number(maxHoldMs) : null,
      // The first stop: R is measured against it even after a trailing stop moves sl.
      context: { ...this.entryContext(s), ...context, initialSl: sl, ...this.ownerStamp() },
    };
    this.trades.unshift(trade);
    this.tradesVersion += 1;
    this.onTradeEvent?.('trade_opened', trade);
    return trade;
  }

  // ── Paper limit and stop orders ────────────────────────────────────────────
  now() { return this.at ?? Date.now(); }

  // What an order at `price` would be: a limit waits for a better price, a stop
  // for the price to break through. null when it sits at the market.
  orderKind(symbol, side, price) {
    const s = this.states.get(symbol);
    const mid = s?.tv ? this.lastLivePrice(s) : null;
    if (mid == null || !(price > 0)) return null;
    const market = mid + (side === 'BUY' ? 1 : -1) * this.spreadPrice(s);
    if (price === market) return null;
    return (side === 'BUY') === (price < market) ? 'limit' : 'stop';
  }

  // Why an order at `price` cannot be placed now, or null. The account limits,
  // the news pause and the one-trade-per-instrument rule are read when it
  // fills, as they may have changed by then.
  orderRefusal(symbol, side, price) {
    const s = this.states.get(symbol);
    if (!s) return `${symbol} is not enabled`;
    if (!s.tv || this.lastLivePrice(s) == null) return `${symbol} has no live price yet`;
    if (!(price > 0)) return 'the price is missing';
    if (!this.orderKind(symbol, side, price)) return 'that is the market price now: use a paper trade';
    if (this.orders.length >= MAX_ORDERS) return `there are already ${MAX_ORDERS} orders waiting`;
    return this.tilt().block;
  }

  placeOrder({ symbol, side, price, slPips, tpPips, context = null }) {
    if (this.orderRefusal(symbol, side, price) || !(slPips > 0) || !(tpPips > 0)) return null;
    const order = cleanOrder({
      id: newTradeId().replace('T-', 'L-'), symbol, side, kind: this.orderKind(symbol, side, price), price, slPips, tpPips, context, createdAt: Date.now(),
    });
    if (!order) return null;
    order.checkedAt = Date.now();
    this.orders = [...this.orders, order];
    this.ordersChanged();
    return order;
  }

  // Moves an order's price (its stop and target go with it), or its stop or
  // target alone. Returns why it cannot, or null when done.
  moveOrder(id, part, price) {
    const o = this.orders.find((x) => x.id === id);
    if (!o) return 'that order is gone';
    const dir = o.side === 'BUY' ? 1 : -1;
    const pip = this.pipFor(o.symbol);
    const at = +Number(price).toFixed(this.states.get(o.symbol)?.decimals ?? 5);
    let patch;
    if (part === 'sl' || part === 'tp') {
      const pips = ((at - o.price) * dir * (part === 'tp' ? 1 : -1)) / pip;
      if (!(pips > 0)) return part === 'sl' ? 'the stop must sit on the losing side of the order' : 'the target must sit on the winning side of the order';
      patch = part === 'sl' ? { slPips: pips } : { tpPips: pips };
    } else {
      const kind = this.orderKind(o.symbol, o.side, at);
      if (!kind) return `${o.symbol} has no live price to place it against`;
      if (kind !== o.kind) return `a ${orderName(o).toLowerCase()} must stay ${(dir > 0) === (o.kind === 'limit') ? 'below' : 'above'} the market price`;
      patch = { price: at };
    }
    this.orders = this.orders.map((x) => (x.id === id ? { ...x, ...patch } : x));
    this.ordersChanged();
    return null;
  }

  // Drops the orders `match` picks (a cancel, or the instrument switched off).
  dropOrders(match) {
    const kept = this.orders.filter((o) => !match(o));
    if (kept.length === this.orders.length) return;
    this.orders = kept;
    this.ordersChanged();
  }

  cancelOrder(id) { this.dropOrders((o) => o.id === id); }

  ordersChanged() {
    saveOrders(this.orders);
    this.tradesVersion += 1;
    this.scheduleEmit();
  }

  // Fills the orders the price reached: a buy by the ask, a sell by the bid.
  // `bar` is the 1m candle, whose wick counts for orders older than it. A limit
  // fills at its own price; a stop is a market order, so it fills past its price
  // when the market jumped over it, plus slippage. An order the account rules
  // refuse at that moment is cancelled, with the reason: its price has been and gone.
  checkOrders(s, price, bar = null) {
    const spread = this.spreadPrice(s);
    for (const o of this.orders) {
      if (o.symbol !== s.symbol || (this.at != null && o.createdAt > this.at)) continue;
      const wick = bar && bar.time * 1000 >= o.createdAt;
      const lo = wick ? Math.min(bar.low, price) : price;
      const hi = wick ? Math.max(bar.high, price) : price;
      const now = this.now();
      const unwatched = now - (o.checkedAt ?? 0) > UNWATCHED_MS;
      o.checkedAt = now;
      const buy = o.side === 'BUY';
      const stop = o.kind === 'stop';
      if (buy ? (stop ? hi + spread < o.price : lo + spread > o.price) : (stop ? lo - spread > o.price : hi - spread < o.price)) continue;
      const slip = this.slippagePrice(s.symbol);
      const fillPrice = !stop ? o.price
        : buy ? (unwatched ? o.price : Math.max(o.price, price + spread)) + slip
          : (unwatched ? o.price : Math.min(o.price, price - spread)) - slip;
      const why = this.entryRefusal(s.symbol, o.side, 'Manual');
      const t = why ? null : this.openTrade({
        symbol: o.symbol, side: o.side, source: 'Manual', slPips: o.slPips, tpPips: o.tpPips, fillPrice,
        note: `${stop ? 'Stop' : 'Limit'} order filled`, context: { setup: `${o.kind} order`, ...o.context },
      });
      // Reached while the app was not watching: its stop, if passed too, fills at the level.
      if (t && unwatched) t.restored = true;
      this.cancelOrder(o.id);
      const name = `${orderName(o)} ${o.symbol} at ${fmt(o.price, s.decimals)}`;
      this.onOrderEvent?.(`${t ? `${name} filled: ${fmt(t.lots, 3)} lots` : `${name} cancelled at its price: ${why ?? 'the engine refused it'}`}${this.awayText()}`);
      // A replayed bar that filled it and also reached its stop: the stop is
      // assumed (a limit's always came after the fill).
      if (t && this.at != null && bar && (buy ? bar.low <= t.sl : bar.high >= t.sl)) this.closeTrade(t, t.sl - (buy ? slip : -slip), 'SL Hit');
    }
  }

  // " (while you were away, Tue 14:05 UTC)" during a replay.
  awayText() {
    return this.at == null ? '' : ` (while you were away, ${new Date(this.at).toUTCString().slice(0, 3)} ${new Date(this.at).toISOString().slice(11, 16)} UTC)`;
  }

  // ── The time nobody was watching ───────────────────────────────────────────
  // Whether this instrument's orders and open trades have been followed up to
  // now. After a gap (the app was closed, the laptop slept) they have not: the
  // bars of the gap are fetched (catchUpLoader, tvClient.js) and replayed first,
  // and nothing on it is filled or closed until that is done.
  upToDate(s) {
    if (!this.catchUpLoader) return true;
    const { symbol } = s;
    if (!this.bookReady || this.catching.has(symbol)) return false;
    const now = Date.now();
    const busy = this.hasOpenTrade(symbol) || this.orders.some((o) => o.symbol === symbol);
    const since = this.watched.get(symbol) ?? now;
    if (!busy || now - since <= UNWATCHED_MS) {
      this.watched.set(symbol, now);
      if (now - (this.watchedSavedAt ?? 0) > 15_000) { this.watchedSavedAt = now; saveWatched(this.watched); }
      return true;
    }
    this.catching.add(symbol);
    Promise.resolve()
      .then(() => this.catchUpLoader(symbol, since, now))
      .then(({ bars, stepSec }) => this.replayMissed(s, bars, stepSec, since))
      .catch(() => { /* no bars: the next price is checked the old way, at the levels */ })
      .finally(() => {
        this.catching.delete(symbol);
        this.watched.set(symbol, Date.now());
        this.emit();
      });
    return false;
  }

  // Orders and exits over bars nobody watched, in order, as if live: each bar's
  // open first (a gap fills there), then its range at the levels, the stop first
  // when a bar reaches both. FX trades close with the week, as they do live.
  replayMissed(s, bars, stepSec, since) {
    const last = s.lastLiveMid;
    const mine = () => this.trades.filter((t) => t.status === 'open' && t.symbol === s.symbol && this.manages(t));
    const before = new Set(mine().map((t) => t.id));
    try {
      for (const bar of bars) {
        const open = bar.time * 1000;
        const end = open + stepSec * 1000 - 1;
        if (end <= since || end > Date.now()) continue;
        if (open >= since) {
          this.at = open;
          s.lastLiveMid = bar.open;
          for (const x of [...mine(), ...this.orders]) { x.checkedAt = open; x.restored = false; }
          this.checkOrders(s, bar.open);
          this.checkTradeExits(s, bar.open);
        }
        this.at = end;
        s.lastLiveMid = bar.close;
        for (const o of this.orders) o.checkedAt = 0;
        this.checkOrders(s, bar.close, bar);
        for (const t of mine()) t.restored = true;
        this.checkTradeExits(s, bar.close, bar);
        if (symbolMarketClosed(s.symbol, new Date(end + 1000)).closed) for (const t of mine()) if (!t.context?.holdWeekend) this.closeTrade(t, bar.close, 'Weekend Close');
      }
    } finally {
      for (const x of [...mine(), ...this.orders]) { x.checkedAt = Date.now(); x.restored = false; }
      this.at = null;
      s.lastLiveMid = last;
    }
    for (const t of this.trades) {
      if (before.has(t.id) && t.status === 'closed') {
        this.onOrderEvent?.(`${t.side} ${t.symbol} closed while you were away: ${t.exitReason}, ${t.pnl >= 0 ? '+' : '-'}$${Math.abs(t.pnl).toFixed(2)}`);
      }
    }
  }

  // The closest a stop may sit, in pips: twice the spread. The backtest uses the
  // same floor (StrategiesPage runBacktest minRisk).
  minStopPips(s) {
    return 2 * (Number(s?.spread) || 0);
  }

  spreadPrice(s) {
    return (Number(s?.spread) || 0) * (Number(s?.pip) || 0);
  }

  // Slippage per market fill, in price units: a share of the typical spread
  // (Settings → slippage), the same figure the backtest charges.
  slippagePrice(symbol) {
    const def = this.defs.get(symbol);
    const share = Number(loadSettings().slippageSpreads);
    return (Number(def?.spread) || 0) * (Number.isFinite(share) && share > 0 ? share : 0) * this.pipFor(symbol);
  }

  entryFill(s, mid, side) {
    return mid + (side === 'BUY' || side === 'LONG' ? 1 : -1) * (this.spreadPrice(s) + this.slippagePrice(s?.symbol));
  }

  // What the market looked like when a trade or signal was taken, stored with
  // it (trade_history.context) so the History page can show what actually wins:
  // by session, by setup, AI vs engine, with or against the news.
  // `newsBias` is installed by newsWatch.js (the engine cannot import it).
  entryContext(s) {
    if (!s) return {};
    const hour = new Date(this.now()).getUTCHours();
    // Replayed: the indicators are today's, not that moment's, so they are left out.
    if (this.at != null) return { sessions: SESSIONS.filter((x) => sessionOpen(x, hour)).map((x) => x.name), hourUtc: hour, newsBias: null };
    const d = this.getDetail(s);
    const bias = this.newsBiasFor?.(s.symbol);
    const chatter = this.socialBiasFor?.(s.symbol);
    // The 15m bars stops are sized on (getDetail); none yet → not recorded.
    const c15 = s.tv ? (this.liveCandles(s.symbol, '15m') ?? []) : this.getCandles(s.symbol, '15m');
    return {
      ...(c15.length >= 4 ? { pattern: patternAtEntry(c15) } : {}),
      rsi: +Number(s.rsi).toFixed(1),
      momentum: +Number(s.momentum).toFixed(4),
      score: s.score,
      spreadPips: s.spread,
      atrPips: +(d.atr / s.pip).toFixed(1),
      sessions: SESSIONS.filter((x) => sessionOpen(x, hour)).map((x) => x.name),
      hourUtc: hour,
      newsBias: Number.isFinite(bias) ? +bias.toFixed(2) : null,
      socialBias: Number.isFinite(chatter) ? +chatter.toFixed(2) : null,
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
    t.closedAt = this.now();
    const suspect = this.exitSuspect(t, exit);
    if (suspect) t.context = { ...t.context, suspect };
    const { pips, pnl } = this.pnlAt(t, exit);
    // Overnight financing for every rollover the trade was held over, as the
    // backtest charges it (costs.js); nothing for instruments it does not model.
    const settings = loadSettings();
    const fin = Number(t.openedAt) > 0
      ? swapCost(this.defs.get(t.symbol), t.side, t.entry, Number(t.openedAt) / 1000, t.closedAt / 1000,
        { rates: settings.policyRates, markup: settings.swapMarkupPct })
      : null; // no open time (an old archived row): no basis for a charge
    const swapUsd = fin ? (fin / this.pipFor(t.symbol)) * (Number(t.lots) || 0) * this.pipValueUsd(t.symbol) : 0;
    // Also in R (over the first stop's distance), so the forward test reads the
    // same cost-inclusive R the backtest does (tradeR adds it).
    const riskPx = Math.abs(Number(t.entry) - Number(t.context?.initialSl ?? t.sl));
    if (swapUsd) t.context = { ...t.context, swapUsd: +swapUsd.toFixed(2), ...(riskPx > 0 ? { swapR: +(fin / riskPx).toFixed(3) } : {}) };
    t.pips = +pips.toFixed(1);
    t.pnl = +(pnl + swapUsd).toFixed(2);
    t.exitReason = reason;
    this.tradesVersion += 1;
    // A signal's trade alerts as the signal (signalEngine sends signal_closed).
    if (t.source !== 'Trade Signal') this.onTradeEvent?.('trade_closed', t);
    if (t.source === 'Strategy' && t.strategyId) this.forwardCheck(t.strategyId);
    if (t.source === 'AI Signal') this.autoTradeCheck(t.symbol);
  }

  // A close the market cannot explain (the 83 phantom trades of Nov-Dec 2026):
  // an exit more than 3 stop distances, and over 1%, from the last price the
  // feed sent. Such a trade is booked but kept out of the account and the
  // statistics (settings.inAccount, tradeStats.statR) until someone looks.
  exitSuspect(t, exit) {
    const ref = this.lastLivePrice(this.states.get(t.symbol));
    // A flat close (at entry) moves no money, whatever the price.
    if (ref == null || !Number.isFinite(Number(exit)) || Number(exit) === Number(t.entry)) return null;
    const risk = Math.abs(Number(t.entry) - Number(t.context?.initialSl ?? t.sl)) || 0;
    const off = Math.abs(Number(exit) - ref);
    return off > Math.max(3 * risk, ref * 0.01) ? `exit ${exit} was ${(off / ref * 100).toFixed(1)}% from the market (${ref})` : null;
  }

  // Switches auto-trade off on an instrument where it clearly loses: judged in R
  // (a lot-size mistake is not the signal's fault), over the account's trades
  // since it was last switched on there, like a strategy's forward test.
  autoTradeCheck(symbol) {
    const settings = loadSettings();
    if (!settings.autoTrade.includes(symbol)) return;
    const since = Number(settings.autoTradeSince[symbol]) || 0;
    const rs = this.accountTrades(settings)
      // No context: booked before entries were recorded, under the old sizing.
      .filter((t) => t.source === 'AI Signal' && t.symbol === symbol && t.context && (Number(t.openedAt) || 0) >= since)
      .map(statR).filter((r) => r != null);
    const v = verdictOf(rs);
    if (v.verdict !== 'losing') return;
    this.setAutoTrade(symbol, false);
    this.onOrderEvent?.(`Auto-trade switched off on ${symbol}: ${v.n} trades average ${v.avgR.toFixed(2)}R. Switch it on again on the Strategies page to start a new record.`);
  }

  // Records the book's forward test on it, and disarms it when live results
  // fall well short of its backtest or its live drawdown crosses the kill line
  // (forwardVerdict). Saved to the library;
  // the Strategies page reloads on 'fxorbit-strategies'.
  forwardCheck(strategyId) {
    const st = this.strategies.find((x) => x.id === strategyId);
    if (!st?.backtest) return;
    const since = Number(st.backtest.at) || 0;
    const rs = this.trades
      // Only the book's own trades: a Signals-page outcome carries the active
      // strategy's id too, and must not disarm (or keep armed) this book.
      .filter((t) => t.source === 'Strategy' && t.strategyId === strategyId && t.status === 'closed' && (Number(t.openedAt) || 0) >= since)
      .sort((a, b) => (Number(a.openedAt) || 0) - (Number(b.openedAt) || 0)) // oldest first: the drawdown is read in order
      .map(statR).filter((r) => r != null);
    const verdict = forwardVerdict(st.backtest, rs);
    const disarm = st.armed && (verdict.status === 'below' || verdict.status === 'killed');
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

  // The trader's own review of a trade (tags, mistakes, emotion, rule check,
  // notes). Marked dirty so the next sync sends it even for an old trade
  // outside the newest rows (persistence.syncTrades).
  setJournal(t, journal) {
    if (!t) return null;
    t.journal = normalizeJournal(journal);
    t.syncDirty = true;
    this.tradesVersion += 1;
    this.emit();
    return t;
  }

  // Closed trades from a MetaTrader statement (utils/mtImport.js): pips in the
  // catalog's pip, the stop as the first stop for R, sent to the archive on
  // the next sync. They never count toward the account (EXTERNAL_SOURCES).
  importTrades(list) {
    const rows = (list ?? []).map((t) => {
      const pip = this.pipFor(t.symbol);
      const dir = t.side === 'SELL' ? -1 : 1;
      return {
        ...t,
        pips: +(((t.exit - t.entry) * dir) / pip).toFixed(1),
        context: { ...(t.context ?? {}), ...(t.sl > 0 ? { initialSl: t.sl } : {}), origin: 'import' },
      };
    });
    const n = this.loadTrades(rows);
    for (const t of this.trades) if (rows.some((r) => r.id === t.id)) t.syncDirty = true;
    return n;
  }

  closeTradeManually(t) {
    if (!t || t.status !== 'open' || !this.manages(t)) return null;
    const price = this.lastLivePrice(this.states.get(t.symbol));
    if (price == null) return null;
    this.closeTrade(t, price, 'Manual Close');
    this.emit();
    return t;
  }

  // A saved signal is a paper trade from its first second (signalEngine.saveSignal
  // checked the limits and priced it on the live market). The engine manages its
  // exits like any trade's (TP, SL, weekend, missed minutes) and the signal
  // follows it. Returns the trade, or null.
  openSignalTrade(sig) {
    if (!sig?.id || !this.states.get(sig.symbol) || this.trades.some((t) => t.id === sig.id)) return null;
    const trade = {
      id: sig.id,
      symbol: sig.symbol,
      side: sig.side === 'SHORT' ? 'SELL' : 'BUY',
      lots: Number(sig.lots) || 0,
      entry: sig.entry,
      sl: sig.sl,
      tp: sig.tp,
      openedAt: Number(sig.createdAt) || this.now(),
      openTick: this.tickCount,
      source: 'Trade Signal',
      strategyId: sig.strategyRules?.id ?? null,
      status: 'open',
      note: sig.summary || null,
      maxHoldMs: null, // a signal is held until TP, SL, the weekend or a manual close
      context: { ...sig.context, holdWeekend: !!sig.strategyRules?.holdWeekend, initialSl: sig.sl, ...this.ownerStamp() },
    };
    this.trades.unshift(trade);
    this.tradesVersion += 1;
    this.emit();
    return trade;
  }

  // Closed signal outcomes kept in the browser from before signals opened their
  // own trade: booked once, if the book does not hold them (syncSignalOutcomes).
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
    // Only when it closed just now: an outcome booked later is far from today's price.
    const suspect = this.now() - trade.closedAt < 60e3 ? this.exitSuspect(trade, trade.exit) : null;
    if (suspect) trade.context = { ...trade.context, suspect };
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
      if (t.status !== 'open' || t.symbol !== s.symbol || !this.manages(t)) continue;
      const wick = bar && bar.time * 1000 >= (Number(t.openedAt) || 0);
      const hi = wick ? Math.max(bar.high, price) : price;
      const lo = wick ? Math.min(bar.low, price) : price;
      const hasSl = t.sl > 0;
      const hasTp = t.tp > 0;
      this.trackExcursion(t, hi, lo);
      // A trade restored from the archive, or one not checked for a while
      // (laptop asleep, feed down), gets its next price after a gap the app did
      // not watch: a broker would have filled its stop near the level back then,
      // so that check fills at the level, not at today's price. Without this an
      // 8-hour sleep booked a BTC stop 14R past its level.
      if (this.at != null && (Number(t.openedAt) || 0) > this.at) continue; // replayed: not open yet
      const now = this.now();
      // Not so for a trade held through the weekend: nobody could fill while
      // the market was shut, so a stop it gapped past fills at the open.
      const overWeekend = !!t.context?.holdWeekend && t.checkedAt > 0 && symbolMarketClosed(t.symbol, new Date(t.checkedAt + UNWATCHED_MS)).closed;
      const unwatched = !overWeekend && (t.restored || (t.checkedAt > 0 && now - t.checkedAt > UNWATCHED_MS));
      t.restored = false;
      t.checkedAt = now;
      // A stop is a market order and slips; a target is a limit and does not.
      const slip = this.slippagePrice(t.symbol);
      if (t.side === 'BUY') {
        if (hasSl && lo <= t.sl) this.closeTrade(t, (unwatched ? t.sl : Math.min(price, t.sl)) - slip, 'SL Hit');
        else if (hasTp && hi >= t.tp) this.closeTrade(t, t.tp, 'TP Hit');
      } else if (hasSl && hi >= t.sl) this.closeTrade(t, (unwatched ? t.sl : Math.max(price, t.sl)) + slip, 'SL Hit');
      else if (hasTp && lo <= t.tp) this.closeTrade(t, t.tp, 'TP Hit');
      // The book's time stop ("exit after 6 hours", the news horizon): out at
      // the market once the hold is used up, as the backtest does.
      if (t.status === 'open' && Number(t.maxHoldMs) > 0 && this.now() - (Number(t.openedAt) || 0) >= Number(t.maxHoldMs)) {
        this.closeTrade(t, price, 'Time Stop');
      }
      if (t.status === 'open' && this.ruleExitDue(t)) this.closeTrade(t, price, 'Rule Exit');
    }
  }

  // A setup with its own exit (rules.setupExit): true once a bar of the trade's
  // timeframe that closed after the entry meets it. The backtest leaves at that
  // bar's close; here the trade is closed at the market when the bar is seen,
  // so a close the app was not running for still takes the trade out, late.
  ruleExitDue(t) {
    const tf = t.context?.tf;
    const exit = tf ? setupExit({ setup: t.context.setup }) : null;
    if (!exit) return false;
    const bars = (this.liveCandles(t.symbol, tf) ?? []).slice(0, -1); // the newest bar is still forming
    const last = bars[bars.length - 1];
    if (!last || t.ruleSeenAt === last.time) return false; // once per closed bar
    t.ruleSeenAt = last.time;
    const stepSec = (TF_MINUTES[tf] ?? 15) * 60;
    for (let j = bars.length - 1; j > 0 && (bars[j].time + stepSec) * 1000 > (Number(t.openedAt) || 0); j--) {
      if (exit(bars, j)) return true;
    }
    return false;
  }

  maybeAutoTrade(s) {
    const settings = loadSettings();
    if (!settings.autoTrade.includes(s.symbol)) return;
    if (this.autoOpen.has(s.symbol)) {
      const t = this.trades.find((x) => x.id === this.autoOpen.get(s.symbol));
      if (!t || t.status !== 'open') this.autoOpen.delete(s.symbol);
      else return;
    }
    // Only what the 2026-12-23 study supports (rules.PLAYBOOK): the playbook's
    // rule on the last closed daily bar, looked at once per bar. Anything else
    // has no tested edge, and an entry nobody looked at needs one. It used to
    // fire on a score of the 1-minute RSI and a 10-minute price change.
    const play = playbookFor(s.symbol, AUTO_TF);
    if (!play) return;
    const all = this.liveCandles(s.symbol, AUTO_TF);
    if (!all) { this.requestHistory(s.symbol, AUTO_TF); return; }
    const bars = all.slice(0, -1);
    const last = bars.length - 1;
    const at = bars[last]?.time;
    this.autoSeen ??= new Map();
    if (at == null || this.autoSeen.get(s.symbol) === at) return;
    this.autoSeen.set(s.symbol, at);
    const e = trendEntry(play.book, bars, last, entrySeries(play.book, bars));
    if (!e || !(play.book.directions ?? []).includes(e.side === 'BUY' ? 'bull' : 'bear')) return;
    // After a reload: this bar's signal was traded already.
    if (this.trades.some((t) => t.symbol === s.symbol && t.source === 'AI Signal' && t.context?.bar === at)) return;
    const { side } = e;
    const stop = Math.max(e.risk, this.minStopPips(s) * s.pip);
    // The backtest enters at the bar's close: not once price has left it behind.
    if (Math.abs(s.mid - bars[last].close) > 0.5 * stop) return;
    if ((this.spreadPrice(s) + 2 * this.slippagePrice(s.symbol)) / stop > READ.maxCostShare) return;
    // Leak guard: no auto-trade in a group that clearly loses against the rest.
    // shortcut: skipped trades add no new record, so a leak only clears once the
    // guard is off; a timed re-test would need a sample of trades let through.
    const leak = this.leakFor(s.symbol, side, 'AI Signal', settings);
    if (leak) {
      const key = `${s.symbol}|${side}|${leak.dim}|${leak.key}`;
      this.leakSkipped ??= new Set();
      if (!this.leakSkipped.has(key)) {
        this.leakSkipped.add(key);
        this.onOrderEvent?.(`Auto-trade skipped ${side} ${s.symbol}: it falls in a solid leak (${leakLine(leak)}). Turn the leak guard off on the History page to trade it anyway.`);
      }
      return;
    }
    const t = this.openTrade({
      symbol: s.symbol, side, source: 'AI Signal',
      slPips: stop / s.pip, tpPips: (stop / s.pip) * (play.book.rr ?? STRATEGY_DEFAULT_RR),
      context: { setup: play.book.setup, tf: AUTO_TF, bar: at },
    });
    if (t) this.autoOpen.set(s.symbol, t.id);
  }

  setAutoTrade(symbol, on) {
    const settings = loadSettings();
    const set = new Set(settings.autoTrade);
    if (on) set.add(symbol); else set.delete(symbol);
    if (on && !playbookFor(symbol, AUTO_TF)) {
      this.onOrderEvent?.(`Auto-trade is on for ${symbol}, but no tested rule covers it, so it will not open trades. It acts on ${PLAYBOOK.flatMap((p) => p.symbols).join(', ')} (daily bars).`);
    }
    saveSettings({ autoTrade: [...set], ...(on ? { autoTradeSince: { ...settings.autoTradeSince, [symbol]: Date.now() } } : {}) });
  }

  // ── Custom strategy execution ──────────────────────────────────────────────
  syncStrategies(list) {
    this.strategies = list;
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
      if (bookSetup(st) === 'friday') loadVolCurve(); // keeps VIX over VIX3M fresh (a no-op within 15 minutes)
      // One trade per book and symbol at a time, read from the book itself so it
      // also holds for a trade restored after a reload, and lifts once it closes.
      if (this.trades.some((x) => x.status === 'open' && x.strategyId === st.id && x.symbol === s.symbol)) continue;

      const dirs = st.directions ?? [];
      const wantLong = !dirs.length || dirs.includes('bull');
      const wantShort = !dirs.length || dirs.includes('bear');
      const d = this.getDetail(s);
      let side = null;
      let slPips = Math.max(d.slPips, 3);
      let signalRr = null; // a setup that names its own target (rules.trendEntry rr)
      let flatAt = null; // a day trade's flat-by time, unix seconds (rules.trendEntry flatAt)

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
        if (e.rr) signalRr = (e.rr * e.risk) / (slPips * s.pip); // the target stays where the rule put it
        flatAt = e.flatAt ?? null;
      }
      if (!side) continue;
      if (!inSessions(st, Date.now() / 1000)) continue; // the book trades only in the sessions it names

      // The book's own R:R ("TP at 1:4.5") sizes the target; 2.5 is only the
      // default for a book that names none.
      const rr = signalRr ?? strategyRewardRisk(st) ?? STRATEGY_DEFAULT_RR;
      this.openTrade({
        symbol: s.symbol, side, source: 'Strategy', strategyId: st.id,
        slPips, tpPips: st.chandelier || setupExit(st) ? null : slPips * rr,
        maxHoldMs: flatAt ? Math.max(60_000, flatAt * 1000 - this.now()) : strategyMaxHoldMs(st),
        context: {
          setup: bookSetup(st),
          adxFilter: !!st.adxFilter,
          trail: st.chandelier ? 'chandelier' : null,
          holdWeekend: !!st.holdWeekend,
          tf: st.timeframes?.[0] ?? '15m',
          rr,
          backtestAvgR: st.backtest?.avgR ?? null,
        },
      });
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
      // Skip only bars that closed before the trade opened: the bar the trade
      // opened in trails it once it closes, as the backtest's first bar does.
      const stepSec = (TF_MINUTES[t.context.tf ?? '15m'] ?? 15) * 60;
      if (!last || t.trailedAt === last.time || (last.time + stepSec) * 1000 <= (Number(t.openedAt) || 0)) continue;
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

// The rules and the backtest live in their own modules; re-exported here so
// existing imports from marketEngine keep working.
export * from './rules';
export * from './backtest';
