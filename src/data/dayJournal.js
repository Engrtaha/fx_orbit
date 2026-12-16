// ── Day journal (History → Trading day) ─────────────────────────────────────
// One record per local calendar day: the plan before the session, the routine
// checklist, notes after it, and trades seen but not taken ("missed"), which
// never count in any statistic. Kept in localStorage so it works without the
// bridge, and copied to the archive (table day_journal, /api/days) so it travels
// with the database like trades do. Newer updatedAt wins on both sides.

import { fetchJson } from '../utils/http';
import { loadSettings } from './settings';
import { cleanDay, emptyDay } from '../utils/dayRecord.js';

export { DEFAULT_ROUTINE, MAX_MISSED, localDay, emptyDay } from '../utils/dayRecord.js';

const KEY = 'fxorbit-days';
const MAX_DAYS = 1000;
const bridgeUrl = () => (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
function readAll() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function writeAll(all) {
  const keys = Object.keys(all).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete all[k];
  try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; }
}

export const loadDay = (key) => ({ ...emptyDay(), ...(readAll()[key] ?? {}) });
export const allDays = () => readAll();

export function saveDay(key, day) {
  const all = readAll();
  all[key] = cleanDay({ ...day, updatedAt: Date.now() });
  const ok = writeAll(all);
  void pushDays({ [key]: all[key] });
  return ok ? all[key] : null;
}

async function pushDays(days) {
  try {
    const rows = Object.entries(days).map(([day, data]) => ({ day, data }));
    const r = await fetchJson(`${bridgeUrl()}/api/days`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: rows }),
    });
    return !!r?.ok;
  } catch { return false; } // bridge offline: the next pull sends it again
}

// Pull the archive's days, keep the newer copy of each, send back what the
// archive lacks. Returns true when anything local changed.
export async function syncDays() {
  let r;
  try { r = await fetchJson(`${bridgeUrl()}/api/days`); } catch { return false; }
  if (!r?.ok || !Array.isArray(r.days)) return false;
  const all = readAll();
  let changed = false;
  const remote = new Set();
  for (const { day, data } of r.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) continue;
    remote.add(day);
    if ((Number(data?.updatedAt) || 0) > (Number(all[day]?.updatedAt) || 0)) { all[day] = cleanDay(data); changed = true; }
  }
  if (changed) writeAll(all);
  const ahead = Object.fromEntries(Object.entries(all).filter(([day, d]) => !remote.has(day)
    || (Number(d.updatedAt) || 0) > (Number(r.days.find((x) => x.day === day)?.data?.updatedAt) || 0)));
  if (Object.keys(ahead).length) await pushDays(ahead);
  return changed;
}
