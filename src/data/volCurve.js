// VIX over VIX3M by day ('2026-12-24' → 0.93): the bridge's /api/vol, read by
// the gold Friday rule (rules.fridaySignals). Empty until loaded, and the rule
// gives no signal on a day it has no figure for.
import { loadSettings } from './settings';

const ratios = new Map();
export function setVolCurve(rows) {
  for (const [day, ratio] of rows ?? []) ratios.set(day, ratio);
}
export const volRatio = (day) => ratios.get(day) ?? null;

// The browser's copy: fetched once, then again when it is 15 minutes old (a
// failed fetch is tried again after a minute).
let loadedAt = 0;
let loading = null;
export function loadVolCurve() {
  if (Date.now() - loadedAt < 15 * 60_000) return Promise.resolve();
  const base = (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
  loading ??= fetch(`${base}/api/vol`).then((r) => r.json())
    .then((j) => { setVolCurve(j.rows); loadedAt = Date.now(); })
    .catch(() => { loadedAt = Date.now() - 14 * 60_000; })
    .finally(() => { loading = null; });
  return loading;
}
