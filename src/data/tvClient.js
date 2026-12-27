// ── FxOrbit TradingView feed client ──────────────────────────────────────────
// Talks to the local TV bridge (server/index.js) over WebSocket: 1-minute
// candles + quotes stream into the market engine, replacing the simulated
// random walk for subscribed symbols. Higher timeframes are backfilled on
// demand via the REST endpoint (see PriceChart).

import { engine, symbolMarketClosed } from './marketEngine';
import { loadSettings } from './settings';
import { fetchJson } from '../utils/http';
import { desktopAlert } from './alerts';

let ws = null;
let retryTimer = null;
let attempts = 0;
let currentKey = '';
let status = { state: 'idle' }; // idle | connecting | open | closed | error
const listeners = new Set();

function setStatus(patch) {
  status = { ...status, ...patch };
  listeners.forEach((fn) => fn(status));
}

export function getTvStatus() {
  return status;
}

export function subscribeTvStatus(fn) {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

export async function testTvConnection(baseUrl) {
  const target = `${(baseUrl || '').replace(/\/$/, '')}/api/status`;
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(target, { signal: ctrl.signal });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && body.ok !== false, ms: Math.round(performance.now() - t0) };
  } catch (err) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: String(err) };
  } finally {
    clearTimeout(timer);
  }
}

// Fetch + ingest full history for one symbol/timeframe (chart backfill).
export async function fetchTvHistory(baseUrl, symbol, tf) {
  const target = `${(baseUrl || '').replace(/\/$/, '')}/api/candles?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&count=300`;
  const body = await fetchJson(target);
  if (!body.ok) throw new Error(body.error || 'The bridge returned no candles');
  if (!Array.isArray(body.candles)) throw new Error('Malformed candle response');
  engine.applyTvHistory(symbol, tf, body.candles);
  return body.candles.length;
}

// Long history for a strategy backtest — not ingested into the engine, which
// keeps only the recent window the live chart needs.
// { candles, source: 'dukascopy' | 'tradingview', warning }. deep asks the
// bridge for years of history; the first download of a pair can take minutes.
export async function fetchBacktestBars(baseUrl, symbol, tf, { count = 5000, deep = true } = {}) {
  const target = `${(baseUrl || '').replace(/\/$/, '')}/api/candles?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&count=${count}&backtest=1${deep ? '&deep=1' : ''}`;
  const body = await fetchJson(target, { timeoutMs: deep ? 8 * 60_000 : 60_000 });
  if (!body.ok || !Array.isArray(body.candles)) throw new Error(body.error || 'The bridge returned no candles');
  return { candles: body.candles, source: body.source ?? 'tradingview', warning: body.warning ?? null };
}

// An alert on orders of at least `min` in an instrument's book (0: off).
export async function setDepthAlert(symbol, min) {
  return fetchJson(bridge(loadSettings().tvBackendUrl || 'http://localhost:5178', '/api/depth/alert'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol, min }),
  });
}

export const OLD_BRIDGE = 'The data bridge is still the old version. Close every FX Orbit terminal window, then run npm run dev again.';

// What is waiting in the market (the bridge's /api/depth): the crypto order
// book, or the size quoted at the best bid and ask for FX and metals.
export function fetchDepth(symbol, params = {}) {
  const shut = symbolMarketClosed(symbol);
  // A closed market: the six hours before Friday's close.
  const q = new URLSearchParams({ symbol, ...params, ...(shut.closed ? { end: shut.reopensAt.getTime() - 48 * 3600e3 } : {}) });
  return bridgeGet(`/api/depth?${q}`, 60_000);
}

// Market context (server/marketData.js): /api/cot, /api/rates, /api/context, /api/books.
export const fetchContext = (path) => bridgeGet(path, 30_000);

async function bridgeGet(path, timeoutMs) {
  try {
    return await fetchJson(`${(loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '')}${path}`, { timeoutMs });
  } catch (err) {
    // The bridge's answer to a route it does not know: it was started before an update.
    if (err.message === 'not found') throw new Error(OLD_BRIDGE);
    if (err instanceof TypeError) throw new Error('The bridge is not running. Start FX Orbit with npm run dev.');
    throw err;
  }
}

// Keeps the bridge's copy of the waiting orders current, for its Telegram
// message when a price is reached with the browser closed. Returns a stop function.
export function shareOrders() {
  let sent = null;
  const push = async () => {
    const body = JSON.stringify({ orders: engine.orders.map(({ id, symbol, side, kind, price }) => ({ id, symbol, side, kind, price })) });
    if (body === sent) return;
    try {
      await fetchJson(bridge(loadSettings().tvBackendUrl || 'http://localhost:5178', '/api/orders'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      });
      sent = body;
    } catch { /* bridge offline: tried again */ }
  };
  void push();
  const id = setInterval(() => { void push(); }, 5_000);
  return () => clearInterval(id);
}

// High-impact calendar releases the bridge has archived (oldest first), for a
// backtest's news pause. Empty when the bridge or its archive is unavailable.
export async function fetchHighImpactEvents(baseUrl) {
  try {
    const body = await fetchJson(`${(baseUrl || '').replace(/\/$/, '')}/api/news/archive?feed=calendar&impact=high&limit=1000`, { timeoutMs: 15_000 });
    return (body.items ?? []).filter((i) => i.impact === 'high' && i.currency && Number.isFinite(i.time))
      .map((i) => ({ time: i.time, currency: String(i.currency).toUpperCase(), title: i.title }));
  } catch {
    return [];
  }
}

// OANDA practice account through the bridge (server/broker.js).
const bridge = (baseUrl, path) => `${(baseUrl || '').replace(/\/$/, '')}${path}`;
export const fetchBrokerStatus = (baseUrl) => fetchJson(bridge(baseUrl, '/api/broker/status'), { timeoutMs: 15_000 }).catch(() => ({ enabled: false }));
// Comments and screenshots on a trade (server/index.js /api/trades/<id>/…).
export async function fetchReview(baseUrl, tradeId, kind) {
  const body = await fetchJson(bridge(baseUrl, `/api/trades/${encodeURIComponent(tradeId)}/${kind}`));
  return Array.isArray(body.items) ? body.items : [];
}

export async function postReview(baseUrl, tradeId, kind, payload) {
  const body = await fetchJson(bridge(baseUrl, `/api/trades/${encodeURIComponent(tradeId)}/${kind}`), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!body.ok) throw new Error(body.error || 'not saved');
  return body.item;
}

export async function sendBrokerOrder(baseUrl, order) {
  const body = await fetchJson(bridge(baseUrl, '/api/broker/orders'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order), timeoutMs: 20_000,
  });
  if (!body.ok) throw new Error(body.error || 'the order failed');
  return body.fill;
}

// The engine asks for a timeframe's real bars the first time something needs
// them (signal levels, reversal detection, armed strategies); the feed itself
// only streams 1-minute bars.
engine.historyLoader = (symbol, tf) => fetchTvHistory(loadSettings().tvBackendUrl, symbol, tf);
// History for a signal's track record and the research scan (signalEngine): the
// deepest the bridge has, Dukascopy's years where it carries the pair.
engine.backtestLoader = (symbol, tf) => fetchBacktestBars(loadSettings().tvBackendUrl, symbol, tf, { deep: true });

// The bars from `since` to now, the finest that reach back that far, for the
// orders and trades nobody watched meanwhile (engine.upToDate).
engine.catchUpLoader = async (symbol, since, now) => {
  const gap = (now - since) / 1000;
  const [tf, stepSec] = [['1m', 60], ['5m', 300], ['15m', 900], ['1H', 3600]].find(([, sec]) => gap / sec < 4500) ?? ['1H', 3600];
  const { candles } = await fetchBacktestBars(loadSettings().tvBackendUrl, symbol, tf, { deep: false, count: Math.min(5000, Math.ceil(gap / stepSec) + 3) });
  return { bars: candles, stepSec };
};

function teardown() {
  clearTimeout(retryTimer);
  retryTimer = null;
  attempts = 0;
  currentKey = '';
  if (ws) {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try { ws.close(); } catch { /* already closed */ }
    ws = null;
  }
}

function disconnect() {
  teardown();
  engine.markAllTv(false);
  setStatus({ state: 'idle' });
}

function connect(baseUrl, symbols, key) {
  const wsUrl = `${baseUrl.replace(/^http/, 'ws').replace(/\/$/, '')}/ws`;
  setStatus({ state: 'connecting', url: baseUrl });
  let socket;
  try {
    socket = new WebSocket(wsUrl);
  } catch {
    setStatus({ state: 'error', error: 'Invalid bridge URL' });
    return;
  }
  ws = socket;

  socket.onopen = () => {
    attempts = 0;
    setStatus({ state: 'open', url: baseUrl });
    socket.send(JSON.stringify({ type: 'subscribe', symbols, tfs: ['1m'] }));
  };

  socket.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'history') {
      engine.applyTvHistory(msg.symbol, msg.tf, msg.candles);
    } else if (msg.type === 'candle') {
      engine.applyTvCandle(msg.symbol, msg.tf, msg.candle);
    } else if (msg.type === 'tick') {
      engine.applyTvTick(msg.symbol, msg);
    } else if (msg.type === 'notice') { // a big-order alert (Liquidity page)
      window.dispatchEvent(new CustomEvent('fxorbit-drawing-alert', { detail: { text: msg.text } }));
      desktopAlert('big_order', { text: msg.text });
    } else if (msg.type === 'error') {
      if (msg.symbol) engine.setTvLive(msg.symbol, false);
      setStatus({ state: 'open', url: baseUrl, lastError: msg.message });
    }
  };

  socket.onerror = () => {
    setStatus({ state: 'error', url: baseUrl, error: 'Connection failed' });
  };

  socket.onclose = () => {
    if (ws !== socket) return; // superseded by a newer connect/disconnect
    engine.markAllTv(false);
    setStatus({ state: 'closed', url: baseUrl });
    attempts += 1;
    const delay = Math.min(3000, 1000 * 2 ** Math.min(attempts - 1, 4)); // 1 s, 2 s, then every 3 s: the bridge is on this machine
    retryTimer = setTimeout(() => {
      if (currentKey === key) connect(baseUrl, symbols, key);
    }, delay);
  };
}

// Reconcile the feed with current settings + enabled universe. Called on
// startup and on every settings change; cheap to call repeatedly.
export function syncTvFeed() {
  const settings = loadSettings();
  const symbols = engine.getSnapshot().map((s) => s.symbol);
  const enabled = !!settings.tvEnabled && symbols.length > 0;
  const baseUrl = (settings.tvBackendUrl || 'http://localhost:5178').trim();
  const key = `${enabled}|${baseUrl}|${symbols.join(',')}`;

  engine.feedWanted = enabled; // no simulated prices while a live feed is asked for (marketEngine.tick)
  if (!enabled) {
    if (currentKey || ws) disconnect();
    return;
  }
  if (key === currentKey) return;
  teardown();
  currentKey = key;
  connect(baseUrl, symbols, key);
}
