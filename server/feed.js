// ── Feed mapping and serialization ───────────────────────────────────────────
// FxOrbit symbol → TradingView symbol, and TradingView payload → the engine's
// candle/quote serialization. Pure functions only, so both the bridge and its
// tests read the same rules without starting a server.

import { hasOwn } from './security.js';

export const HISTORY_COUNT = 300;
export const MAX_CANDLES = 320;
// A strategy backtest asks REST for more history than the live chart keeps.
export const BACKTEST_MAX_CANDLES = 5000;

// FxOrbit timeframe → TradingView timeframe
export const TF_TO_TV = {
  '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30', '1H': '60', '4H': '240', '1D': 'D', '1W': 'W',
};
// TradingView refuses these to a free client ("custom_resolution"), so the
// bridge builds each bar from two finer ones.
export const BUILT_TF = { '2m': { from: '1m', sec: 120 }, '10m': { from: '5m', sec: 600 } };

// Bars (ascending) folded into `sec`-long ones on the clock's own grid. The
// first is dropped when the history starts inside it: its open would be wrong.
export function foldBars(bars, sec) {
  const out = [];
  for (const b of bars) {
    const time = b.time - (b.time % sec);
    const last = out[out.length - 1];
    if (last?.time === time) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume = vol4(last.volume + b.volume);
      if (b.spread != null) last.spread = b.spread; else delete last.spread; // the cost at the close
    } else out.push({ ...b, time });
  }
  return bars.length && bars[0].time % sec ? out.slice(1) : out;
}

const TV_INDICES = {
  US100: 'CAPITALCOM:US100', US500: 'CAPITALCOM:US500', US30: 'CAPITALCOM:US30',
  GER40: 'CAPITALCOM:GER40', UK100: 'CAPITALCOM:UK100', FR40: 'CAPITALCOM:FR40',
  JP225: 'FPMARKETS:JP225', HK50: 'CAPITALCOM:HK50',
};
// Each stock with its listing exchange, as TradingView names it.
const TV_STOCKS = {
  AAPL: 'NASDAQ:AAPL', NVDA: 'NASDAQ:NVDA', TSLA: 'NASDAQ:TSLA', MSFT: 'NASDAQ:MSFT', AMZN: 'NASDAQ:AMZN',
  META: 'NASDAQ:META', AVGO: 'NASDAQ:AVGO', CSCO: 'NASDAQ:CSCO', MU: 'NASDAQ:MU', LLY: 'NYSE:LLY', XOM: 'NYSE:XOM',
};
// Crypto trades against USD on Coinbase; TV's flagship BINANCE pairs quote USDT.
const TV_CRYPTO = {
  'BTC/USD': 'COINBASE:BTCUSD', 'ETH/USD': 'COINBASE:ETHUSD', 'SOL/USD': 'COINBASE:SOLUSD',
  'BNB/USD': 'COINBASE:BNBUSD', 'XRP/USD': 'COINBASE:XRPUSD', 'DOGE/USD': 'COINBASE:DOGEUSD',
  'ADA/USD': 'COINBASE:ADAUSD',
};

// hasOwn, not truthiness: an object literal inherits from Object.prototype, so
// MAP['__proto__'] and MAP['toString'] are truthy and would hand a non-string
// symbol to TradingView for anything a client can name.
export function toTvSymbol(sym) {
  if (hasOwn(TV_CRYPTO, sym)) return TV_CRYPTO[sym];
  if (hasOwn(TV_INDICES, sym)) return TV_INDICES[sym];
  if (hasOwn(TV_STOCKS, sym)) return TV_STOCKS[sym];
  return `FX:${String(sym).replace('/', '')}`;
}

// Normalize a TradingView candle into the FxOrbit serialization standard:
// unix-second time, plain floats, volume to 4 decimals, ascending unique order.
// Volume was rounded to an integer, which turned crypto volume (fractions of a
// coin per minute) into 0 and made built 15m/1H bars disagree with the feed's.
export const vol4 = (v) => (Number.isFinite(Number(v)) ? +Number(v).toFixed(4) : 0);

export function normCandle(c) {
  return {
    time: Math.floor(c.time),
    open: +c.open,
    high: +c.high,
    low: +c.low,
    close: +c.close,
    volume: vol4(c.volume),
  };
}

export function normHistory(candles, cap = MAX_CANDLES) {
  const sorted = [...candles].map(normCandle).sort((a, b) => a.time - b.time);
  const out = [];
  for (const c of sorted) {
    if (out.length && out[out.length - 1].time === c.time) out[out.length - 1] = c;
    else out.push(c);
  }
  return out.length > cap ? out.slice(-cap) : out;
}

export function normQuote(q) {
  return {
    price: q.lp ?? null,
    bid: q.bid ?? null,
    ask: q.ask ?? null,
    change: q.ch ?? null,
    changePct: q.chp ?? null,
    volume: q.volume != null ? Math.round(q.volume) : null,
    time: q.lp_time ?? null,
  };
}

// Re-subscribes a socket's feed after TradingView drops it (laptop sleep, Wi-Fi
// change). The watcher library stops itself on an upstream close and reports it
// once; without this the socket stayed open on a dead feed until a page reload.
// Backs off from `min` to `max` while TradingView stays unreachable; `ok()`
// resets the delay once a subscribe works again.
export function createResubscriber(run, { min = 2000, max = 60000, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let timer = null;
  let delay = min;
  return {
    lost() {
      if (timer) return;
      timer = setTimer(() => { timer = null; run(); }, delay);
      delay = Math.min(delay * 2, max);
    },
    ok() { delay = min; },
    cancel() { if (timer) clearTimer(timer); timer = null; },
    get pending() { return timer != null; },
  };
}
