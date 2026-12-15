// ── Line alerts: when a price crosses an armed line ─────────────────────────
// Pure, so the browser (data/drawingAlerts.js) and the bridge (server/alerts.js)
// fire on exactly the same rule.

import { TOOLS, linePriceAt, sideOf } from './drawings.js';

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
