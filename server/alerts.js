// ── Line alerts sent by the bridge ──────────────────────────────────────────
// With a Telegram bot set in the bridge's .env (TELEGRAM_BOT_TOKEN and
// TELEGRAM_CHAT_ID; FXORBIT_BRIDGE_ALERTS=off turns it off), the bridge watches
// the price of every instrument with an armed line alert (the drawings shared
// through the archive) and sends the Telegram message itself, so an alert
// fires with the browser closed. The fired drawing is disarmed in the archive;
// the browser's next sync shows it fired. The browser then sends nothing for
// line alerts (it reads `drawingAlerts: true` from /api/status). Same rule as
// the browser: src/utils/lineAlerts.js.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { envValues } from './env.js';
import { alertClock, crossings } from '../src/utils/lineAlerts.js';
import { TOOLS, cleanDrawing } from '../src/utils/drawings.js';

const REFRESH_MS = 30_000;
const CRYPTO = /^(BTC|ETH|SOL|BNB|XRP|DOGE|ADA)\//;
const STOCKS = new Set(['AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AVGO', 'CSCO', 'MU', 'LLY', 'XOM']);
export const groupOf = (symbol) => (STOCKS.has(symbol) ? 'Stock' : CRYPTO.test(symbol) ? 'Crypto' : 'FX');

export function alertsConfig(env = process.env, envFile = null) {
  const v = envValues(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'FXORBIT_BRIDGE_ALERTS'], env, envFile);
  if (v.FXORBIT_BRIDGE_ALERTS === 'off') return null;
  const token = v.TELEGRAM_BOT_TOKEN;
  const chat = v.TELEGRAM_CHAT_ID;
  return /^\d+:[\w-]{20,}$/.test(token) && /^-?\d+$|^@\w+$/.test(chat) ? { token, chat } : null;
}

const fmtPrice = (v) => String(+Number(v).toPrecision(7));
export const alertMessage = ({ drawing, price, level, direction }) => (drawing.order
  ? `FX Orbit · ${drawing.order} ${drawing.symbol} at ${fmtPrice(level)} was reached (price ${fmtPrice(price)}). The paper trade is booked when FX Orbit is open.`
  :
  `FX Orbit · Drawing alert: ${drawing.symbol} crossed ${direction} the ${TOOLS[drawing.type].label.toLowerCase()} `
  + `at ${fmtPrice(level)} (price ${fmtPrice(price)})`);

// The page's waiting paper orders, for a message when their price is reached
// with the browser closed. Kept in a file of this machine's own, never in the
// shared database: a collaborator's bridge must not announce them too. The page
// books the trade itself (engine.replayMissed); nothing here trades.
export function orderWatch(file) {
  const read = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { orders: [], told: [] }; } };
  const write = (s) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(s)); };
  return {
    set(list) {
      const orders = (Array.isArray(list) ? list : []).slice(0, 50)
        .filter((o) => /^L-[A-Z0-9-]{4,40}$/.test(String(o?.id)) && /^[\w/.]{2,24}$/.test(String(o.symbol)) && Number(o.price) > 0)
        .map((o) => ({ id: o.id, symbol: o.symbol, price: Number(o.price), name: `${o.side === 'SELL' ? 'SELL' : 'BUY'} ${o.kind === 'stop' ? 'STOP' : 'LIMIT'}` }));
      // Already announced at this price: not again until it is moved.
      const told = (read().told ?? []).filter((k) => orders.some((o) => `${o.id}:${o.price}` === k));
      write({ orders, told });
      return orders.length;
    },
    armed() {
      const { orders = [], told = [] } = read();
      return orders.filter((o) => !told.includes(`${o.id}:${o.price}`))
        .map((o) => ({ id: o.id, symbol: o.symbol, type: 'hline', points: [{ time: 0, price: o.price }], alert: { armed: true }, order: o.name }));
    },
    fired(d) { const s = read(); write({ ...s, told: [...(s.told ?? []), `${d.id}:${d.points[0].price}`] }); },
  };
}

export function telegramSender({ token, chat }, fetchImpl = fetch) {
  return async (text) => {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Telegram ${res.status}`);
  };
}

// loadArmed() -> armed line drawings; saveFired(drawing) stores the disarmed
// copy; watch(symbols, onPrice(symbol, price), onLost) -> {stop()} streams
// prices; send(text) delivers. All injected, so tests run with no network.
export function createBridgeAlerts({ loadArmed, saveFired, orders = null, watch, send, now = () => Date.now(), log = () => {} }) {
  const lastSide = new Map();
  const prices = new Map();
  let armed = [];
  let watcher = null;
  let watchedKey = '';
  let timer = null;
  const clockOf = (symbol) => alertClock(groupOf(symbol));

  const onPrice = (symbol, price) => {
    if (!Number.isFinite(price)) return;
    prices.set(symbol, price);
    const fired = crossings(armed, (s) => prices.get(s) ?? null, clockOf, now() / 1000, lastSide);
    for (const hit of fired) {
      armed = armed.filter((d) => d.id !== hit.drawing.id); // once, even before the archive answers
      const at = now();
      if (hit.drawing.order) orders.fired(hit.drawing);
      const disarmed = hit.drawing.order ? null : cleanDrawing({ ...hit.drawing, alert: { armed: false, firedAt: at, firedPrice: hit.price }, updatedAt: at });
      Promise.resolve(disarmed && saveFired(disarmed)).catch((err) => log(`[alerts] could not store the fired alert: ${err.message}`));
      const text = alertMessage(hit);
      log(`[alerts] ${text}`);
      Promise.resolve(send(text)).catch((err) => log(`[alerts] Telegram failed: ${err.message}`));
    }
  };

  const refresh = async () => {
    try {
      armed = [...(await loadArmed()), ...(orders?.armed() ?? [])].filter((d) => d.alert?.armed && TOOLS[d.type]?.alert);
    } catch (err) {
      log(`[alerts] could not read the drawings: ${err.message}`);
      return;
    }
    const symbols = [...new Set(armed.map((d) => d.symbol))].sort();
    const key = symbols.join(',');
    if (key === watchedKey) return;
    try { await watcher?.stop(); } catch { /* already stopped */ }
    watcher = null;
    watchedKey = key;
    if (!symbols.length) return;
    try {
      watcher = await watch(symbols, onPrice, () => { watchedKey = ''; }); // lost: rebuilt on the next refresh
    } catch (err) {
      watchedKey = '';
      log(`[alerts] price feed failed: ${err.message}`);
    }
  };

  return {
    refresh,
    onPrice,
    start() { void refresh(); timer = setInterval(() => { void refresh(); }, REFRESH_MS); },
    async stop() { clearInterval(timer); try { await watcher?.stop(); } catch { /* stopped */ } },
  };
}
