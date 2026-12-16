// ── Order book depth: the maths (pure) ───────────────────────────────────────
// Used by the bridge (server/orderBook.js) and by the Liquidity page. A
// "column" is one moment of the heatmap: the size waiting on each price row,
// buyers (bids) below the price and sellers (asks) above it.
//   { t, blo, b: [size…], alo, a: [size…], bid, ask, tr: [bought, at, sold, at] | null }
// b[k] is the size on row blo + k, whose prices run from (blo + k) * step.

import { niceStep } from './drawings.js';

export const DEPTH_ROWS = 100; // rows kept on each side of the price

// A size in three figures: enough for a colour, and it keeps the replies small.
export const size3 = (v) => (v > 0 ? +v.toPrecision(3) : 0);
const rowOf = (price, step) => Math.floor(price / step + 1e-6);

// The row height for a price: about 0.01% of it, never finer than the tick.
export const bookStep = (mid, tick = 0, fraction = 1e-4) => Math.max(niceStep(mid * fraction) ?? 0, tick);

// The smallest price step in a list of price strings ('0.04367' → 0.00001).
export function tickOf(prices) {
  let d = 0;
  for (const p of prices) d = Math.max(d, (String(p).replace(/0+$/, '').split('.')[1] ?? '').length);
  return 10 ** -d;
}

export function bestOf(bids, asks) {
  let bid = -Infinity;
  let ask = Infinity;
  for (const p of bids.keys()) if (p > bid) bid = p;
  for (const p of asks.keys()) if (p < ask) ask = p;
  return Number.isFinite(bid) && Number.isFinite(ask) && bid < ask ? { bid, ask } : null;
}

// One column from a book (Map price → size on each side), or null while the
// book is empty or crossed.
export function bookColumn(bids, asks, step, t, tr = null) {
  const best = bestOf(bids, asks);
  if (!best) return null;
  const top = rowOf(best.bid, step);
  const alo = rowOf(best.ask, step);
  const blo = Math.max(0, top - DEPTH_ROWS + 1);
  const b = new Array(top - blo + 1).fill(0);
  const a = new Array(DEPTH_ROWS).fill(0);
  for (const [p, q] of bids) { const r = rowOf(p, step); if (r >= blo) b[r - blo] += q; }
  for (const [p, q] of asks) { const r = rowOf(p, step) - alo; if (r < DEPTH_ROWS) a[r] += q; }
  return { t, blo, b: b.map(size3), alo, a: a.map(size3), bid: best.bid, ask: best.ask, tr };
}

// The biggest orders waiting within `reach` of the price, up to `max` a side:
// rows of the book holding at least three times the typical row, each at its
// single biggest price.
export function restingWalls(bids, asks, { reach = 0.03, max = 3, fraction = 5e-4 } = {}) {
  const best = bestOf(bids, asks);
  if (!best) return [];
  const mid = (best.bid + best.ask) / 2;
  const step = niceStep(mid * fraction);
  const side = (book, name) => {
    const rows = new Map();
    for (const [p, q] of book) {
      if (Math.abs(p - mid) > mid * reach) continue;
      const k = rowOf(p, step);
      const r = rows.get(k) ?? { size: 0, price: p, most: 0 };
      r.size += q;
      if (q > r.most) { r.most = q; r.price = p; }
      rows.set(k, r);
    }
    const sizes = [...rows.values()].map((r) => r.size).sort((x, y) => x - y);
    const typical = sizes[Math.floor(sizes.length / 2)] ?? 0;
    return [...rows.values()].filter((r) => r.size >= 3 * typical)
      .sort((x, y) => y.size - x.size).slice(0, max)
      .map((r) => ({ side: name, price: r.price, size: size3(r.size) }));
  };
  return [...side(bids, 'buy'), ...side(asks, 'sell')];
}

// Several columns as one: the average size on each row, the trades added up.
export function columnMean(columns) {
  const sum = depthTotal(columns);
  const n = columns.length;
  const tr = [0, 0, 0, 0];
  for (const c of columns) {
    if (!c.tr) continue;
    for (const i of [0, 2]) { tr[i] += c.tr[i]; tr[i + 1] += c.tr[i] * c.tr[i + 1]; }
  }
  const last = columns[n - 1];
  return {
    t: columns[0].t, blo: sum.blo, b: sum.b.map((v) => size3(v / n)), alo: sum.alo, a: sum.a.map((v) => size3(v / n)), bid: last.bid, ask: last.ask,
    tr: tr[0] + tr[2] > 0 ? [size3(tr[0]), tr[0] ? tr[1] / tr[0] : 0, size3(tr[2]), tr[2] ? tr[3] / tr[2] : 0] : null,
  };
}

// Watches a book for orders of at least `min` within `reach` of the price. Call
// it once per sample; it returns what is worth telling:
//   placed:  that much has waited at one price for REST_MS (a flicker has not)
//   reached: the price got to it
//   pulled:  it went away before the price got there
// One price is announced once in COOL_MS, and at most MAX_PER_HOUR events in all.
const REST_MS = 20_000;
const COOL_MS = 15 * 60_000;
const MAX_PER_HOUR = 12;
export function createWallWatch({ reach = 0.02, fraction = 5e-4 } = {}) {
  const seen = new Map(); // 'buy:row' -> { since, size, price, side, told }
  const quiet = new Map(); // 'buy:row' -> until
  let sent = [];
  let step = null;
  return (bids, asks, min, now = Date.now()) => {
    const best = bestOf(bids, asks);
    if (!best) return [];
    const mid = (best.bid + best.ask) / 2;
    step ??= niceStep(mid * fraction);
    const rows = new Map();
    for (const [book, side] of [[bids, 'buy'], [asks, 'sell']]) {
      for (const [p, q] of book) {
        if (Math.abs(p - mid) > mid * reach) continue;
        const k = `${side}:${rowOf(p, step)}`;
        const r = rows.get(k) ?? { side, size: 0, price: p, most: 0 };
        r.size += q;
        if (q > r.most) { r.most = q; r.price = p; }
        rows.set(k, r);
      }
    }
    const out = [];
    const tell = (event) => {
      sent = sent.filter((t) => now - t < 3600e3);
      if (sent.length >= MAX_PER_HOUR) return false;
      sent.push(now);
      out.push({ ...event, size: size3(event.size), mid });
      return true;
    };
    for (const [k, r] of rows) {
      if (r.size < min) continue;
      const s = seen.get(k);
      if (!s) { seen.set(k, { since: now, size: r.size, price: r.price, side: r.side, told: false }); continue; }
      s.size = Math.max(s.size, r.size);
      if (!s.told && now - s.since >= REST_MS && now >= (quiet.get(k) ?? 0)) {
        s.told = tell({ kind: 'placed', side: r.side, price: r.price, size: r.size });
        quiet.set(k, now + COOL_MS);
      }
    }
    for (const [k, s] of seen) {
      if ((rows.get(k)?.size ?? 0) >= 0.4 * min) continue;
      seen.delete(k);
      if (!s.told) continue;
      const reached = s.side === 'buy' ? best.bid <= s.price + step : best.ask >= s.price - step;
      // Out of range because the price moved away: nothing happened to it.
      if (!reached && Math.abs(s.price - mid) > mid * (reach - fraction)) continue;
      tell({ kind: reached ? 'reached' : 'pulled', side: s.side, price: s.price, size: s.size });
    }
    return out;
  };
}

// "New big 175 BTC buy order near 43,000 on BTC/USD, 1.66% below the price"
export function wallText(symbol, { kind, side, price, size, mid }) {
  const what = `${sizeText(size)} ${sizeUnit(symbol.split('/')[0])} ${side} order near ${price.toLocaleString('en-US', { maximumSignificantDigits: 7 })} on ${symbol}`;
  if (kind === 'reached') return `The price reached the ${what}`;
  if (kind === 'pulled') return `Gone before the price got there: the ${what}`;
  return `New big ${what}, ${Math.abs((price / mid - 1) * 100).toFixed(2)}% ${side === 'buy' ? 'below' : 'above'} the price`;
}

// Forex and metals have no shared book. This is the nearest real thing: the
// size quoted at the best bid and ask (Dukascopy ticks), averaged per price row
// over each `sec`-long column.
export function quoteColumns(ticks, sec, step) {
  const out = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    const rows = (m) => {
      const keys = [...m.keys()];
      const lo = Math.min(...keys);
      const list = new Array(Math.max(...keys) - lo + 1).fill(0);
      for (const [k, [sum, n]] of m) list[k - lo] = size3(sum / n);
      return [lo, list];
    };
    const [blo, b] = rows(cur.b);
    const [alo, a] = rows(cur.a);
    out.push({ t: cur.t, blo, b, alo, a, bid: cur.bid, ask: cur.ask, tr: null });
  };
  const add = (m, price, q) => {
    const k = rowOf(price, step);
    const r = m.get(k);
    if (r) { r[0] += q; r[1] += 1; } else m.set(k, [q, 1]);
  };
  for (const x of ticks) {
    if (!(x.bid > 0 && x.ask > 0)) continue;
    const sec0 = Math.floor(x.t / 1000);
    const t = sec0 - (sec0 % sec);
    if (cur?.t !== t) { close(); cur = { t, b: new Map(), a: new Map(), bid: 0, ask: 0 }; }
    add(cur.b, x.bid, x.bv || 0);
    add(cur.a, x.ask, x.av || 0);
    cur.bid = x.bid;
    cur.ask = x.ask;
  }
  close();
  return out;
}

// The biggest sizes quoted over the window, up to `max` a side: buyers below
// the price now, sellers above it, each with the moment it was quoted. Seen
// quotes, not orders still waiting. Rows next to each other are one level.
export function quotedWalls(columns, step, max = 3) {
  const last = columns.at(-1);
  if (!last) return [];
  const side = (from, list, name, beyond) => {
    const rows = new Map();
    for (const c of columns) {
      c[list].forEach((size, k) => {
        const row = c[from] + k;
        if (size > (rows.get(row)?.size ?? 0)) rows.set(row, { row, size, t: c.t });
      });
    }
    const out = [];
    for (const r of [...rows.values()].filter((x) => beyond(x.row)).sort((a, b) => b.size - a.size)) {
      if (out.length === max) break;
      if (out.every((o) => Math.abs(o.row - r.row) > 2)) out.push(r);
    }
    return out.map((r) => ({ side: name, price: +((r.row + 0.5) * step).toPrecision(8), size: r.size, t: r.t }));
  };
  return [
    ...side('blo', 'b', 'buy', (row) => (row + 1) * step <= last.bid),
    ...side('alo', 'a', 'sell', (row) => row * step >= last.ask),
  ];
}

// All columns added up per price row: where most size was quoted over the window.
export function depthTotal(columns) {
  const sum = (from, list) => {
    const lo = Math.min(...columns.map((c) => c[from]));
    const hi = Math.max(...columns.map((c) => c[from] + c[list].length - 1));
    const out = new Array(hi - lo + 1).fill(0);
    for (const c of columns) c[list].forEach((v, k) => { out[c[from] - lo + k] += v; });
    return [lo, out];
  };
  if (!columns.length) return null;
  const [blo, b] = sum('blo', 'b');
  const [alo, a] = sum('alo', 'a');
  return { blo, b, alo, a };
}

// What a colour means: sizes from `lo` (faint) to `hi` (full), on a log scale
// because a few orders are hundreds of times the rest. `hide` (0–95) drops that
// percent of the smaller ones.
export function heatScale(columns, hide = 50) {
  const all = [];
  const every = Math.ceil(columns.length / 150); // a sample is enough, and an hour of columns is 360,000 sizes
  for (const c of columns.filter((_, i) => i % every === 0)) for (const list of [c.b, c.a]) for (const v of list) if (v > 0) all.push(v);
  if (!all.length) return null;
  all.sort((x, y) => x - y);
  const q = (p) => all[Math.min(all.length - 1, Math.floor(p * all.length))];
  const lo = q(Math.min(95, Math.max(0, hide)) / 100);
  return { lo, hi: Math.max(q(0.995), lo * 1.5) };
}

export const heatOf = (v, scale) => (!(v > 0) || v < scale.lo ? 0
  : Math.min(1, 0.08 + (0.92 * Math.log(v / scale.lo)) / Math.log(scale.hi / scale.lo)));

// What a size counts: ounces for gold and silver, else the instrument's base.
export const sizeUnit = (base) => (base === 'XAU' || base === 'XAG' ? 'oz' : base);

// "1.8M", "12.4k", "0.053"
export const sizeText = (v) => (v >= 1e6 ? `${+(v / 1e6).toPrecision(3)}M` : v >= 1e4 ? `${+(v / 1e3).toPrecision(3)}k`
  : v >= 100 ? Math.round(v).toLocaleString('en-US') : String(+v.toPrecision(3)));
