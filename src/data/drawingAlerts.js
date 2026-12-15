// ── Alerts on chart lines ────────────────────────────────────────────────────
// A horizontal line, trendline or ray can be armed (select it on the chart →
// Alert). When the live price crosses it the alert fires once and disarms:
// a note in the app, Telegram when it is set up, and the webhook when one is
// set. Runs in the tab that holds the engine lock (App.jsx), on live prices
// only: a crossing of the simulated walk is not a market event.

import { engine, fmt } from './marketEngine';
import { allDrawings, updateDrawing } from './drawingsStore';
import { loadSettings } from './settings';
import { sendTelegram, telegramReady } from './telegram';
import { sendAlert } from './alerts';
import { fetchJson } from '../utils/http';
import { TOOLS } from '../utils/drawings';
import { alertClock, crossings } from '../utils/lineAlerts';

export const DRAWING_ALERT_EVENT = 'fxorbit-drawing-alert';

// The rule itself lives in utils/lineAlerts.js, shared with the bridge.
export { alertClock, crossings };

export function alertText({ drawing, price, level, direction }) {
  const dec = engine.defs.get(drawing.symbol)?.decimals ?? 5;
  const name = TOOLS[drawing.type].label.toLowerCase();
  return `${drawing.symbol} crossed ${direction} the ${name} at ${fmt(level, dec)} (price ${fmt(price, dec)})`;
}

// Whether the bridge sends line alerts itself (Telegram set in its .env): then
// this tab only shows them, so one crossing is never sent twice.
let bridgeSends = false;
async function readBridge() {
  try {
    const base = (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
    const body = await fetchJson(`${base}/api/status`, { timeoutMs: 5_000 });
    bridgeSends = body?.drawingAlerts === true;
  } catch { bridgeSends = false; }
}
export const bridgeSendsAlerts = () => bridgeSends;

export function startDrawingAlerts() {
  const lastSide = new Map();
  void readBridge();
  const poll = setInterval(() => { void readBridge(); }, 60_000);
  const priceOf = (sym) => {
    const s = engine.getState(sym);
    return s?.tv ? engine.lastLivePrice(s) : null;
  };
  const clockOf = (sym) => alertClock(engine.defs.get(sym)?.group);
  const check = () => {
    const armed = allDrawings().filter((d) => d.alert?.armed);
    if (!armed.length) { lastSide.clear(); return; }
    for (const hit of crossings(armed, priceOf, clockOf, Date.now() / 1000, lastSide)) {
      const { drawing, price } = hit;
      updateDrawing(drawing.symbol, drawing.id, { alert: { armed: false, firedAt: Date.now(), firedPrice: price } }, { history: false });
      const text = alertText(hit);
      window.dispatchEvent(new CustomEvent(DRAWING_ALERT_EVENT, { detail: { text, symbol: drawing.symbol } }));
      if (bridgeSends) continue; // the bridge sends Telegram for this one
      const settings = loadSettings();
      if (telegramReady(settings)) sendTelegram(settings, `FX Orbit · Drawing alert: ${text}`).catch(() => { /* Telegram down */ });
      void sendAlert('drawing_alert', { symbol: drawing.symbol, text, price, level: hit.level, direction: hit.direction }, settings);
    }
  };
  const unsub = engine.subscribe(check);
  return () => { unsub(); clearInterval(poll); };
}
