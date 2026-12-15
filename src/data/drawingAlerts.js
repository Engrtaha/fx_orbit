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
import { TOOLS, linePriceAt, sideOf } from '../utils/drawings';

export const DRAWING_ALERT_EVENT = 'fxorbit-drawing-alert';

// How a symbol's line alerts measure time: true skips weekends (FX, metals,
// indices: close to the chart's bar steps), false counts every hour (crypto),
// null means sloped lines cannot alert. Stock bars skip each night, so a sloped
// line's level by the clock would drift far from the line drawn; horizontal
// lines alert everywhere.
export function alertClock(group) {
  if (group === 'Stock') return null;
  return group !== 'Crypto';
}

// The drawings that fire now. lastSide (Map key -> 1 / -1) remembers which side
// of each line the price was on; a line fires when the price is on the other
// side (or on it) after having been on one. The key carries the drawing's
// updatedAt, so a line re-armed or dragged starts afresh instead of firing on
// where the price was before. Pure apart from lastSide.
// priceOf(symbol) -> live price or null; clockOf(symbol) -> alertClock().
export function crossings(drawings, priceOf, clockOf, t, lastSide) {
  const fired = [];
  const live = new Set();
  for (const d of drawings) {
    if (!d.alert?.armed || !TOOLS[d.type]?.alert) continue;
    const key = `${d.id}@${d.updatedAt}`;
    const clock = clockOf(d.symbol);
    const price = priceOf(d.symbol);
    const level = price == null || (clock == null && d.type !== 'hline') ? null : linePriceAt(d, t, clock ?? true);
    if (level == null) continue;
    const side = sideOf(price, level);
    const before = lastSide.get(key);
    if (before && side !== before) {
      fired.push({ drawing: d, price, level, direction: before < 0 ? 'above' : 'below' });
      lastSide.delete(key);
      continue;
    }
    live.add(key);
    if (side) lastSide.set(key, side);
  }
  // Forget lines no longer armed, moved, or without a price.
  for (const k of [...lastSide.keys()]) if (!live.has(k)) lastSide.delete(k);
  return fired;
}

export function alertText({ drawing, price, level, direction }) {
  const dec = engine.defs.get(drawing.symbol)?.decimals ?? 5;
  const name = TOOLS[drawing.type].label.toLowerCase();
  return `${drawing.symbol} crossed ${direction} the ${name} at ${fmt(level, dec)} (price ${fmt(price, dec)})`;
}

export function startDrawingAlerts() {
  const lastSide = new Map();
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
      updateDrawing(drawing.symbol, drawing.id, { alert: { armed: false, firedAt: Date.now(), firedPrice: price } });
      const text = alertText(hit);
      window.dispatchEvent(new CustomEvent(DRAWING_ALERT_EVENT, { detail: { text, symbol: drawing.symbol } }));
      const settings = loadSettings();
      if (telegramReady(settings)) sendTelegram(settings, `FX Orbit · Drawing alert: ${text}`).catch(() => { /* Telegram down */ });
      void sendAlert('drawing_alert', { symbol: drawing.symbol, text, price, level: hit.level, direction: hit.direction }, settings);
    }
  };
  return engine.subscribe(check);
}
