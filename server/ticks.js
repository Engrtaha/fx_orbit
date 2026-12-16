// ── Recent ticks for 1-minute footprints (Dukascopy) ─────────────────────────
// A 1m candle holds a single 1-minute bar, so its footprint needs the ticks
// inside it. Dukascopy publishes FX and metal ticks within seconds of real
// time. The bridge keeps the last few hours per instrument in memory and only
// downloads what is new on each request (the current hour's file), at most
// once every REFRESH_MS. wafMode 'off', as in history.js.

const KEEP_MS = 6 * 3600e3;
const REFRESH_MS = 8_000;

let lib = null;
const load = async () => (lib ??= await import('dukascopy-node'));

// instrument -> { ticks: [{t, p, bid, ask, bv, av}], from (start of the span fetched), upTo, fetchedAt, job }
const cache = new Map();

// Dukascopy's tick rows, ascending, after `after` (ms): the mid price, and the
// best bid and ask with the size quoted at each (millions, as Dukascopy counts).
export function toTicks(rows, after = -Infinity) {
  const out = [];
  for (const r of rows ?? []) {
    const t = Number(r.timestamp);
    const p = (Number(r.askPrice) + Number(r.bidPrice)) / 2;
    if (t > after && Number.isFinite(p)) {
      out.push({ t, p, bid: Number(r.bidPrice), ask: Number(r.askPrice), bv: Number(r.bidVolume) || 0, av: Number(r.askVolume) || 0 });
    }
  }
  return out;
}

// The last `hours` of ticks. fetchTicks(fromMs, toMs) -> Dukascopy rows (tests
// pass their own).
export async function recentTicks(instrument, hours, { now = Date.now(), fetchTicks = null } = {}) {
  const start = now - Math.min(KEEP_MS, Math.max(0.5, hours) * 3600e3);
  let c = cache.get(instrument);
  if (!c) { c = { ticks: [], from: 0, upTo: 0, fetchedAt: 0, job: null }; cache.set(instrument, c); }
  const back = !c.from || c.from > start; // the cache does not reach back far enough
  if (back || now - c.fetchedAt >= REFRESH_MS) {
    c.job ??= (async () => {
      const get = fetchTicks ?? (async (f, t) => (await load()).getHistoricalRates({
        instrument, dates: { from: new Date(f), to: new Date(t) }, timeframe: 'tick', format: 'json', wafMode: 'off', useCache: false,
      }));
      const from = back ? start : Math.max(c.upTo, start);
      const fresh = toTicks(await get(from, now), back ? -Infinity : c.upTo);
      c.ticks = (back ? fresh : c.ticks.concat(fresh)).filter((x) => x.t >= now - KEEP_MS);
      if (back) c.from = start;
      c.upTo = c.ticks.at(-1)?.t ?? c.upTo;
      c.fetchedAt = now;
    })().finally(() => { c.job = null; });
    await c.job;
  }
  return c.ticks.filter((x) => x.t >= start);
}

// Tests only.
export const resetTickCache = () => cache.clear();
