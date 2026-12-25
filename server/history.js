// ── Deep history for backtests (Dukascopy) ───────────────────────────────────
// TradingView serves an anonymous client about 5000 bars (15m reaches back
// ~2.5 months), too few for a backtest to mean much. Dukascopy publishes years
// of FX and metal bars for free; dukascopy-node reads them. Used only for
// backtests, only for FX/metals (crypto, indices and stocks come from other
// venues on the chart), for 1m–4H (4H folded from 1H, see foldFourHours).
// The bars are bid prices; on 15m/1H/4H they match TradingView's FX feed to a
// median 0.1 pip (EUR/USD) and ~1–1.5 pips (XAU/USD).
//
// wafMode 'off': when Dukascopy's firewall refuses a request, fail and let the
// caller fall back to TradingView. The library's 'auto' mode would launch a
// headless browser to get past that check; this app does not do that.

import os from 'node:os';
import path from 'node:path';
import { hasOwn } from './security.js';
import { toTvSymbol, vol4 } from './feed.js';

const DEEP_TF = { '1m': 'm1', '5m': 'm5', '15m': 'm15', '1H': 'h1', '4H': 'h1' };
// Dukascopy has no such bars: folded from finer ones (feed.js foldBars).
export const DEEP_BUILT = {
  '2m': { from: '1m', sec: 120 }, '3m': { from: '1m', sec: 180 }, '10m': { from: '5m', sec: 600 }, '30m': { from: '15m', sec: 1800 },
};
// How far back each timeframe goes (≈ 50k bars at most). The first fetch of
// 2 years of 15m takes ~3 minutes (built from per-day minute files); later
// fetches read the disk cache and only download the new days.
export const DEEP_YEARS = { '1m': 0.1, '5m': 0.5, '15m': 2, '1H': 5, '4H': 8 };
export const DEEP_MAX_CANDLES = 60_000;
// Per-user cache outside the repo: tens of MB per pair, and the repo may sit in
// a synced folder (OneDrive, iCloud) that would upload every file.
export const CACHE_DIR = process.env.FXORBIT_HISTORY_CACHE || path.join(os.homedir(), '.cache', 'fxorbit', 'dukascopy');

let lib = null;
const load = async () => (lib ??= await import('dukascopy-node'));

// 'EUR/USD' → 'eurusd' when the chart reads it from TradingView's FX feed and
// Dukascopy lists it; null otherwise (the caller uses TradingView).
export async function deepInstrument(symbol, tf) {
  if (!hasOwn(DEEP_TF, tf) || !toTvSymbol(symbol).startsWith('FX:')) return null;
  const id = String(symbol).replace('/', '').toLowerCase();
  const { instrumentMetaData } = await load();
  return hasOwn(instrumentMetaData, id) ? id : null;
}

export function toCandles(rows) {
  const out = [];
  for (const r of rows) {
    const c = {
      time: Math.floor(r.timestamp / 1000),
      open: +r.open, high: +r.high, low: +r.low, close: +r.close,
      volume: vol4(r.volume),
    };
    if (out.length && out[out.length - 1].time >= c.time) continue; // ascending, unique
    out.push(c);
  }
  return out.length > DEEP_MAX_CANDLES ? out.slice(-DEEP_MAX_CANDLES) : out;
}

// Dukascopy's own 4H bars open at 00/04/08… UTC; TradingView's FX 4H bars
// open every 4 hours from the New York session start (17:00 for FX, 18:00 for
// metals), so 1H bars are folded onto those hours instead.
export const sessionStartNy = (symbol) => (/^X(AU|AG|PT|PD)\//.test(symbol) ? 18 : 17);
const NY_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
const offsets = new Map(); // UTC day -> hours NY is behind UTC at 12:00 that day
function nyOffset(sec) {
  const day = Math.floor(sec / 86400);
  let o = offsets.get(day);
  if (o == null) {
    const noon = day * 86400 + 12 * 3600;
    o = (12 - Number(NY_HOUR.format(new Date(noon * 1000))) + 24) % 24;
    offsets.set(day, o);
  }
  return o;
}

export function foldFourHours(hourly, startHour) {
  const out = [];
  for (const c of hourly) {
    const nyHour = (new Date(c.time * 1000).getUTCHours() - nyOffset(c.time) + 24) % 24;
    const start = c.time - (((nyHour - startHour + 24) % 24) % 4) * 3600;
    const last = out[out.length - 1];
    if (last && last.time === start) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume = +(last.volume + c.volume).toFixed(4);
      if (c.spread != null) last.spread = c.spread; else delete last.spread; // the cost at the 4H close
    } else {
      out.push({ ...c, time: start });
    }
  }
  return out;
}

// Each bid bar gets `spread`: ask − bid at its close, the cost of entering at
// that close. Bars without an ask twin keep none (the configured spread applies).
export function withSpread(bid, ask) {
  if (!ask?.length) return bid;
  const askAt = new Map(ask.map((c) => [c.time, c.close]));
  return bid.map((c) => {
    const a = askAt.get(c.time);
    return a > c.close ? { ...c, spread: +(a - c.close).toPrecision(6) } : c;
  });
}

// Two tabs backtesting the same pair share one download. `from` (ms): only the
// bars since then, for a saved series that has the rest (historySync.js).
const inflight = new Map();
export function deepCandles(symbol, tf, instrument, { now = Date.now(), from = null } = {}) {
  const key = `${instrument}:${tf}:${from ?? ''}`;
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const { getHistoricalRates } = await load();
    const fetchSide = (priceType) => getHistoricalRates({
      instrument,
      dates: { from: new Date(from ?? now - DEEP_YEARS[tf] * 365.25 * 86400e3), to: new Date(now) },
      timeframe: DEEP_TF[tf],
      priceType,
      format: 'json',
      volumes: true,
      ignoreFlats: true,
      useCache: true,
      cacheFolderPath: CACHE_DIR,
      wafMode: 'off',
    });
    const [bid, ask] = await Promise.all([fetchSide('bid'), fetchSide('ask').catch(() => null)]);
    const bars = withSpread(toCandles(bid), ask ? toCandles(ask) : null);
    return tf === '4H' ? foldFourHours(bars, sessionStartNy(symbol)) : bars;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
