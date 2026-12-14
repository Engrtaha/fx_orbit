// ── News parsing helpers (pure) ──────────────────────────────────────────────
// Used by the bridge's news proxy (server/index.js) and its tests.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// A numeric entity outside Unicode (&#99999999;) makes fromCodePoint throw,
// which used to drop the whole RSS feed; it is left as written instead.
const codePoint = (m, n) => {
  try { return String.fromCodePoint(n); } catch { return m; }
};
export const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => codePoint(m, parseInt(h, 16)))
  .replace(/&#(\d+);/g, (m, d) => codePoint(m, Number(d)))
  .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => ENTITIES[e.toLowerCase()]);

// A calendar stamp with no zone ("2026-12-15 13:30:00") is UTC; Date.parse
// would read it in the bridge machine's local time.
export function utcUnix(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.floor(v * (v < 1e11 ? 1000 : 1) / 1000) : null;
  const str = String(v ?? '').trim();
  const zoneless = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(str);
  const n = Date.parse(zoneless ? `${str.replace(' ', 'T')}${str.length > 10 ? '' : 'T00:00:00'}Z` : str);
  return Number.isFinite(n) ? Math.floor(n / 1000) : null;
}

// Recent items first (newest first, at most `cap`), then every scheduled event
// soonest first. Capping the combined list cut Friday's events from Upcoming.
export function orderFeed(items, nowSec, cap = 200) {
  const past = items.filter((i) => i.time <= nowSec).sort((a, b) => b.time - a.time);
  const future = items.filter((i) => i.time > nowSec).sort((a, b) => a.time - b.time);
  return [...past.slice(0, cap), ...future];
}
