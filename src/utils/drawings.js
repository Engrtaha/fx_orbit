// ── Chart drawing tools: the math (pure) ─────────────────────────────────────
// Drawings are anchored to {time, price}, so they stay on the same bars and
// prices across zoom, scroll and timeframe changes. The chart draws in
// "logical" bar indexes; these helpers convert between the two over the bars
// the series holds (weekend gaps included).

import { nyCloseOn } from '../data/costs.js';

// points: clicks to place it. key: its keyboard shortcut. alert: a price
// crossing it can raise an alert.
export const TOOLS = {
  trendline: { label: 'Trendline', points: 2, key: 't', alert: true },
  ray: { label: 'Ray', points: 2, key: 'y', alert: true },
  hline: { label: 'Horizontal line', points: 1, key: 'h', alert: true },
  rectangle: { label: 'Rectangle', points: 2, key: 'r' },
  fib: { label: 'Fib retracement', points: 2, key: 'g' },
  fibCircle: { label: 'Fib circle', points: 2, key: 'c' },
  volumeProfile: { label: 'Volume profile', points: 2, key: 'v' },
  text: { label: 'Text note', points: 1, key: 'n' },
  long: { label: 'Long position', points: 2, key: 'l' },
  short: { label: 'Short position', points: 2, key: 's' },
  avwap: { label: 'Anchored VWAP', points: 1, key: 'w' },
};

// A drawing's own look: colour (#rrggbb), line width 1–4 and line style; none
// set means the tool's colour in the chart theme, 1.5 px, solid.
export const LINE_STYLES = ['solid', 'dashed', 'dotted'];

// What a template keeps of a drawing: its look and the tool's own settings
// (Fib levels, a position's R:R, a profile's marked levels), never where it sits or what it says.
const TEMPLATE_FIELDS = ['color', 'width', 'dash', 'levels', 'rr', 'vp'];
export const templateOf = (d) => Object.fromEntries(TEMPLATE_FIELDS.filter((k) => d[k] != null).map((k) => [k, d[k]]));

// The position tools' reward-to-risk when first placed; dragging the target changes it.
export const POSITION_RR = 2;
export const MAX_TEXT = 280;

// What a volume profile marks: the value area's high and low, its high volume
// nodes, and the share of the volume the value area holds (%).
export const VP_DEFAULTS = { vah: true, val: true, hvn: false, va: 70 };
export function cleanVp(vp) {
  const out = { ...VP_DEFAULTS };
  for (const k of ['vah', 'val', 'hvn']) if (typeof vp?.[k] === 'boolean') out[k] = vp[k];
  const va = Number(vp?.va);
  if (va >= 10 && va <= 99) out.va = Math.round(va);
  return out;
}

const finite = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// A drawing as stored and shared: checked field by field, so a hand-edited
// localStorage record or a bad row from the bridge can never break the chart.
// Returns null for anything that is not a drawing.
export function cleanDrawing(d, symbol = null) {
  const tool = TOOLS[d?.type];
  if (!tool || !Array.isArray(d.points) || d.points.length !== tool.points) return null;
  if (!d.points.every((p) => Number.isFinite(p?.time) && Number.isFinite(p?.price))) return null;
  const id = String(d.id ?? '');
  const sym = String(d.symbol ?? symbol ?? '').slice(0, 24);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !sym) return null;
  const out = {
    id, symbol: sym, type: d.type,
    points: d.points.map((p) => ({ time: Number(p.time), price: Number(p.price) })),
    createdAt: finite(d.createdAt), updatedAt: finite(d.updatedAt),
  };
  if (/^#[0-9a-f]{6}$/i.test(String(d.color ?? ''))) out.color = String(d.color).toLowerCase();
  if ([1, 2, 3, 4].includes(Number(d.width))) out.width = Number(d.width);
  if (LINE_STYLES.includes(d.dash)) out.dash = d.dash;
  if (d.type === 'text') out.text = String(d.text ?? '').slice(0, MAX_TEXT);
  if (FIB_DEFAULTS[d.type]) out.levels = cleanLevels(d.levels) ?? FIB_DEFAULTS[d.type];
  if (d.type === 'volumeProfile') out.vp = cleanVp(d.vp);
  if (d.type === 'long' || d.type === 'short') {
    const rr = Number(d.rr);
    out.rr = Number.isFinite(rr) && rr >= 0.1 && rr <= 50 ? rr : POSITION_RR;
  }
  if (tool.alert && d.alert && typeof d.alert === 'object') {
    out.alert = { armed: !!d.alert.armed };
    if (Number.isFinite(d.alert.firedAt)) out.alert.firedAt = d.alert.firedAt;
    if (Number.isFinite(d.alert.firedPrice)) out.alert.firedPrice = d.alert.firedPrice;
  }
  // Hidden: kept, and its alert still armed, but not drawn. Locked: cannot be dragged.
  if (d.hidden) out.hidden = true;
  if (d.locked) out.locked = true;
  if (d.deleted) out.deleted = true;
  return out;
}

// ── Position tool ───────────────────────────────────────────────────────────
// The first click is the entry, the second sets the stop distance; the stop
// always sits on the losing side, so a long's stop is below the entry however
// it was clicked. The target is rr times the risk on the other side.
export function positionLevels(d) {
  const entry = d.points[0].price;
  const risk = Math.abs(entry - d.points[1].price);
  const dir = d.type === 'short' ? -1 : 1;
  const rr = d.rr ?? POSITION_RR;
  return { entry, stop: entry - dir * risk, target: entry + dir * risk * rr, risk, rr, dir };
}

// The reward-to-risk a dragged target price makes (never below 0.1).
export function rrForTarget(d, price) {
  const { entry, risk, dir } = positionLevels(d);
  if (!(risk > 0)) return d.rr ?? POSITION_RR;
  return Math.min(50, Math.max(0.1, +(((price - entry) * dir) / risk).toFixed(2)));
}

// A drawing dragged from `from` to `to` ({logical, price}: the pointer at
// press and now) by one of its parts: 'body' moves it whole, 'p0'/'p1' move
// that point, 'target' sets a position's reward-to-risk. A position's entry
// handle moves the whole box, and a horizontal line only moves up and down.
export function dragDrawing(d, part, from, to, bars) {
  const dl = to.logical - from.logical;
  const dp = to.price - from.price;
  const shift = (p) => ({
    time: d.type === 'hline' ? p.time : logicalToTime(bars, timeToLogical(bars, p.time) + dl) ?? p.time,
    price: p.price + dp,
  });
  if (part === 'target') return { ...d, rr: rrForTarget(d, to.price) };
  const whole = part === 'body' || (part === 'p0' && (d.type === 'long' || d.type === 'short'));
  if (whole) return { ...d, points: d.points.map(shift) };
  const k = part === 'p1' ? 1 : 0;
  if (!d.points[k]) return d;
  const time = d.type === 'hline' ? d.points[k].time : logicalToTime(bars, to.logical) ?? d.points[k].time;
  return { ...d, points: d.points.map((p, i) => (i === k ? { time, price: to.price } : p)) };
}

// ── Hit testing (screen pixels) ─────────────────────────────────────────────
// The renderer records each drawing's shape as plain geometry; a click is
// tested against it here. Handles (the points you drag) win over the body.
export function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// geom: { handles: [{x, y, part}], segments: [[a, b]], circles: [{x, y, r}],
// boxes: [{x1, y1, x2, y2}], hlines: [y] }. Returns the part hit or null.
export function hitTest(geom, p, tol = 6) {
  if (!geom) return null;
  for (const h of geom.handles ?? []) if (Math.hypot(p.x - h.x, p.y - h.y) <= tol + 1) return h.part;
  for (const [a, b] of geom.segments ?? []) if (distToSegment(p, a, b) <= tol) return 'body';
  for (const c of geom.circles ?? []) if (Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - c.r) <= tol) return 'body';
  for (const y of geom.hlines ?? []) if (Math.abs(p.y - y) <= tol) return 'body';
  for (const bx of geom.boxes ?? []) {
    if (p.x >= Math.min(bx.x1, bx.x2) - tol && p.x <= Math.max(bx.x1, bx.x2) + tol
      && p.y >= Math.min(bx.y1, bx.y2) - tol && p.y <= Math.max(bx.y1, bx.y2) + tol) return 'body';
  }
  return null;
}

// ── Alerts on lines ─────────────────────────────────────────────────────────
// The chart draws a line straight in bar steps, and bars skip the weekend, so
// the alert measures time the same way: a clock that stands still from Friday
// 22:00 to Sunday 22:00 UTC (FX, metals, indices). Crypto runs every hour.
const WEEK = 7 * 86400;
const TRADING_WEEK = 5 * 86400;
const SUNDAY_2200 = 3 * 86400 + 22 * 3600; // 1970-01-04 22:00 UTC, a Sunday

export function tradingClock(t, skipWeekends = true) {
  if (!skipWeekends) return t;
  const since = t - SUNDAY_2200;
  const weeks = Math.floor(since / WEEK);
  return weeks * TRADING_WEEK + Math.min(since - weeks * WEEK, TRADING_WEEK);
}

// The price a line sits at, at time t (unix seconds), or null where it does
// not reach: a trendline is taken as extended both ways, a ray only forward.
export function linePriceAt(d, t, skipWeekends = true) {
  if (d.type === 'hline') return d.points[0].price;
  if (d.type !== 'trendline' && d.type !== 'ray') return null;
  const [a, b] = d.points;
  const c0 = tradingClock(a.time, skipWeekends);
  const c1 = tradingClock(b.time, skipWeekends);
  const ct = tradingClock(t, skipWeekends);
  if (c1 === c0) return null;
  if (d.type === 'ray' && (ct - c0) * (c1 - c0) < 0) return null; // behind the ray's start
  return a.price + ((b.price - a.price) * (ct - c0)) / (c1 - c0);
}

// Which side of a level a price is on: 1 above, -1 below, 0 on it.
export const sideOf = (price, level) => Math.sign(price - level);

// The ratios a Fib circle draws, as multiples of the first-to-second-point radius.
export const FIB_CIRCLE_LEVELS = [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618];
// Fib retracement: 1 at the first point, 0 at the second (TradingView's way:
// drawn low to high, 0 sits at the high and 0.618 is the 61.8% pullback).
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
export const FIB_DEFAULTS = { fib: FIB_LEVELS, fibCircle: FIB_CIRCLE_LEVELS };
const MAX_LEVELS = 24;

// A list of levels as stored: finite numbers from -10 to 10, no repeats,
// ascending, at most 24. Null when none are usable.
export function cleanLevels(levels) {
  if (!Array.isArray(levels)) return null;
  const out = [...new Set(levels.map(Number).filter((v) => Number.isFinite(v) && v >= -10 && v <= 10)
    .map((v) => +v.toFixed(4)))].sort((a, b) => a - b).slice(0, MAX_LEVELS);
  return out.length ? out : null;
}

// Levels typed by the trader: "0, 0.236, 0.5" (commas, spaces or semicolons;
// "61.8%" counts as 0.618). Null when nothing usable was typed.
export function parseLevels(text) {
  return cleanLevels(String(text ?? '').split(/[\s,;]+/).filter(Boolean)
    .map((t) => (t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t))));
}

// The price of a retracement level between the two points.
export const fibPrice = (d, level) => d.points[1].price + (d.points[0].price - d.points[1].price) * level;

// The bar spacing in seconds: the smallest gap among the last bars.
function stepOf(bars) {
  let step = Infinity;
  for (let k = Math.max(1, bars.length - 20); k < bars.length; k++) step = Math.min(step, bars[k].time - bars[k - 1].time);
  return Number.isFinite(step) && step > 0 ? step : 60;
}

// A time (unix seconds) as a fractional bar index; extrapolated past either end.
export function timeToLogical(bars, time) {
  const n = bars.length;
  if (!n) return null;
  const step = stepOf(bars);
  if (time <= bars[0].time) return (time - bars[0].time) / step;
  if (time >= bars[n - 1].time) return n - 1 + (time - bars[n - 1].time) / step;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bars[m].time <= time) lo = m; else hi = m; }
  return lo + (time - bars[lo].time) / (bars[hi].time - bars[lo].time);
}

// The inverse: a fractional bar index as a time.
export function logicalToTime(bars, logical) {
  const n = bars.length;
  if (!n || !Number.isFinite(logical)) return null;
  const step = stepOf(bars);
  if (logical <= 0) return Math.round(bars[0].time + logical * step);
  if (logical >= n - 1) return Math.round(bars[n - 1].time + (logical - (n - 1)) * step);
  const i = Math.floor(logical);
  return Math.round(bars[i].time + (logical - i) * (bars[i + 1].time - bars[i].time));
}

// How one bar's volume splits into buying and selling: by where it closed in
// its range (a close at the high is all buying, at the low all selling). An
// estimate: bars carry no record of who hit the bid or lifted the offer.
export function splitVolume(bar) {
  const vol = Number(bar.volume) || 0;
  const range = bar.high - bar.low;
  const buyShare = range > 0 ? (bar.close - bar.low) / range : bar.close >= bar.open ? 1 : 0;
  return { buy: vol * buyShare, sell: vol * (1 - buyShare) };
}

// Spread a bar's buy/sell volume evenly over the rows its high-low range covers.
function addToRows(rows, lo, size, bar) {
  const { buy, sell } = splitVolume(bar);
  const a = Math.max(0, Math.floor((bar.low - lo) / size));
  const b = Math.min(rows.length - 1, Math.floor((bar.high - lo) / size));
  if (b < a) return;
  const n = b - a + 1;
  for (let r = a; r <= b; r++) { rows[r].buy += buy / n; rows[r].sell += sell / n; }
}

// Fixed range volume profile over the bars from `from` to `to` (unix seconds,
// either order): volume per price row, the point of control (the busiest row)
// and the value area (the rows around it holding `share` of the volume).
export function volumeProfile(bars, from, to, rowCount = 24, share = 0.7) {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const inRange = bars.filter((x) => x.time >= a && x.time <= b && x.high >= x.low);
  if (!inRange.length) return null;
  const lo = Math.min(...inRange.map((x) => x.low));
  const hi = Math.max(...inRange.map((x) => x.high));
  const size = (hi - lo) / rowCount || hi * 1e-6 || 1e-6;
  const rows = Array.from({ length: rowCount }, (_, k) => ({ lo: lo + k * size, hi: lo + (k + 1) * size, buy: 0, sell: 0 }));
  for (const bar of inRange) addToRows(rows, lo, size, bar);
  const total = rows.reduce((s, r) => s + r.buy + r.sell, 0);
  let poc = 0;
  rows.forEach((r, k) => { if (r.buy + r.sell > rows[poc].buy + rows[poc].sell) poc = k; });
  // Grow the value area from the POC, taking the busier neighbour each time.
  let up = poc;
  let down = poc;
  let held = rows[poc].buy + rows[poc].sell;
  while (held < total * share && (up < rowCount - 1 || down > 0)) {
    const above = up < rowCount - 1 ? rows[up + 1].buy + rows[up + 1].sell : -1;
    const below = down > 0 ? rows[down - 1].buy + rows[down - 1].sell : -1;
    if (above >= below) { up += 1; held += above; } else { down -= 1; held += below; }
  }
  return { rows, poc, vah: rows[up].hi, val: rows[down].lo, total, bars: inRange.length };
}

// High volume nodes: the price areas where volume piled up, as peaks of a fine
// profile over the bars. The rows are smoothed, and a peak counts only when it
// stands clear of the dips beside it (NODE_MIN of the busiest row), so the
// ripples of spreading each bar over its range are not levels. Busiest first.
const NODE_ROWS = 60;
const NODE_MIN = 0.12;
export function highVolumeNodes(bars, from = -Infinity, to = Infinity, max = 5) {
  const vp = volumeProfile(bars, from, to, NODE_ROWS);
  if (!vp || !(vp.total > 0)) return [];
  const v = vp.rows.map((r) => r.buy + r.sell);
  const at = (k) => v[Math.min(v.length - 1, Math.max(0, k))];
  const s = v.map((_, k) => (at(k - 2) + 2 * at(k - 1) + 3 * at(k) + 2 * at(k + 1) + at(k + 2)) / 9);
  const top = Math.max(...s);
  // The lowest dip on one side before the profile rises above this peak.
  const dip = (k, dir) => {
    let low = s[k];
    for (let i = k + dir; i >= 0 && i < s.length && s[i] <= s[k]; i += dir) low = Math.min(low, s[i]);
    return low;
  };
  const out = [];
  for (let k = 0; k < s.length; k++) {
    if ((k > 0 && s[k - 1] >= s[k]) || (k < s.length - 1 && s[k + 1] > s[k])) continue;
    if (s[k] < top && s[k] - Math.max(dip(k, -1), dip(k, 1)) < NODE_MIN * top) continue;
    const r = vp.rows[k];
    out.push({ price: (r.lo + r.hi) / 2, lo: r.lo, hi: r.hi, volume: v[k], share: v[k] / vp.total });
  }
  return out.sort((a, b) => b.volume - a.volume).slice(0, max);
}

// Footprint of one candle from the lower-timeframe bars inside it: buy and sell
// volume per price row, and the delta (buy minus sell). Positive delta: buyers
// were the more aggressive side over the candle; negative: sellers.
// step (price units): rows sit on multiples of it, so they line up across
// candles the way an exchange footprint's tick rows do; without it the candle
// is cut into rowCount equal rows. Also returns poc (the busiest row's index)
// and the highest and lowest the running delta reached inside the candle.
const MAX_ROWS = 60;
// Which lower timeframe a chart's footprint is built from: the finest whose
// `cap` bars (one bridge request) reach back over all `candles` on screen.
// 5,000 one-minute bars are about 3.5 trading days: enough for 300 5m or 15m
// candles, but only 85 hourly ones. A 1D chart falls back to hourly bars,
// which cover about 200 days. 1m charts use ticks instead (null).
const SOURCE_MINUTES = { '1m': 1, '2m': 2, '3m': 3, '5m': 5, '10m': 10, '15m': 15, '30m': 30, '1H': 60, '4H': 240, '1D': 1440, '1W': 10080 };
export function footprintSource(tf, candles = 300, cap = 5000) {
  if (tf === '1W') return '1D'; // hourly bars reach back only about 40 weeks
  const want = (SOURCE_MINUTES[tf] ?? 0) * candles;
  const lower = ['1m', '5m', '15m', '1H'].filter((s) => SOURCE_MINUTES[s] < (SOURCE_MINUTES[tf] ?? 0));
  return lower.find((s) => SOURCE_MINUTES[s] * cap >= want) ?? lower.at(-1) ?? null;
}

// Bars from another feed (Dukascopy's 1-minute history) with their volume put
// on the scale of `ref` (TradingView's bars, `refSec` long each): the ratio of
// the two feeds' volume over the time both cover. Without it a footprint mixing
// the feeds read 0.4 on one candle and 10k on the next. Unchanged when they
// share no time.
export function scaleVolumes(bars, ref, refSec) {
  if (!bars.length || !ref.length) return bars;
  let sumRef = 0;
  let sumBars = 0;
  let j = 0;
  for (const r of ref) {
    while (j < bars.length && bars[j].time < r.time) j++;
    let inside = 0;
    for (let k = j; k < bars.length && bars[k].time < r.time + refSec; k++) inside += bars[k].volume || 0;
    if (inside > 0 && r.volume > 0) { sumRef += r.volume; sumBars += inside; }
  }
  if (!(sumBars > 0)) return bars;
  const f = sumRef / sumBars;
  return bars.map((b) => ({ ...b, volume: (b.volume || 0) * f }));
}

export function footprintCandle(candle, periodSec, minuteBars, rowCount = 8, step = null) {
  const end = candle.time + periodSec;
  // first minute bar at or after the candle open
  let i = 0;
  let j = minuteBars.length;
  while (i < j) { const m = (i + j) >> 1; if (minuteBars[m].time < candle.time) i = m + 1; else j = m; }
  const inside = [];
  for (let k = i; k < minuteBars.length && minuteBars[k].time < end; k++) inside.push(minuteBars[k]);
  if (!inside.length) return null;
  let lo = Math.min(candle.low, ...inside.map((x) => x.low));
  const hi = Math.max(candle.high, ...inside.map((x) => x.high));
  let size;
  let n = rowCount;
  if (step > 0 && (hi - Math.floor(lo / step) * step) / step <= MAX_ROWS) {
    lo = Math.floor(lo / step) * step;
    size = step;
    n = Math.max(1, Math.floor((hi - lo) / step + 1e-9) + 1); // the top row holds the high
  } else {
    size = (hi - lo) / rowCount || hi * 1e-6 || 1e-6;
  }
  const rows = Array.from({ length: n }, (_, k) => ({ lo: lo + k * size, hi: lo + (k + 1) * size, buy: 0, sell: 0 }));
  let run = 0;
  let maxDelta = 0;
  let minDelta = 0;
  for (const bar of inside) {
    addToRows(rows, lo, size, bar);
    const { buy, sell } = splitVolume(bar);
    run += buy - sell;
    maxDelta = Math.max(maxDelta, run);
    minDelta = Math.min(minDelta, run);
  }
  markImbalances(rows);
  let poc = 0;
  rows.forEach((r, k) => { if (r.buy + r.sell > rows[poc].buy + rows[poc].sell) poc = k; });
  const buy = rows.reduce((s, r) => s + r.buy, 0);
  const sell = rows.reduce((s, r) => s + r.sell, 0);
  return { time: candle.time, rows, poc, buy, sell, delta: buy - sell, maxDelta, minDelta, volume: buy + sell, bars: inside.length };
}

// Footprints from ticks (1m charts, where a candle holds a single 1-minute
// bar). ticks: [{t: ms, p: mid price}] in time order. Each tick counts as one
// unit of volume, signed by the tick rule: a tick above the last price is a
// buy, below a sell, unchanged repeats the last direction (the usual way to
// guess the aggressor from FX ticks). Rows sit on multiples of `step`.
export function footprintFromTicks(ticks, periodSec, step) {
  const out = [];
  if (!(step > 0) || !(periodSec > 0)) return out;
  let cur = null;
  let prev = null;
  let dir = 0;
  const finish = () => {
    if (!cur) return;
    const keys = [...cur.cells.keys()].sort((a, b) => a - b);
    const lo = keys[0];
    const rows = [];
    for (let k = lo; k <= keys[keys.length - 1]; k++) {
      const c = cur.cells.get(k) ?? { buy: 0, sell: 0 };
      rows.push({ lo: k * step, hi: (k + 1) * step, buy: c.buy, sell: c.sell });
    }
    markImbalances(rows);
    let poc = 0;
    rows.forEach((r, k) => { if (r.buy + r.sell > rows[poc].buy + rows[poc].sell) poc = k; });
    const buy = rows.reduce((a, r) => a + r.buy, 0);
    const sell = rows.reduce((a, r) => a + r.sell, 0);
    out.push({
      time: cur.time, rows, poc, buy, sell, delta: buy - sell, maxDelta: cur.max, minDelta: cur.min,
      volume: buy + sell, bars: cur.n, high: cur.high, low: cur.low,
    });
  };
  for (const { t, p } of ticks) {
    if (!Number.isFinite(p)) continue;
    const time = Math.floor(t / 1000 / periodSec) * periodSec;
    if (!cur || cur.time !== time) {
      finish();
      cur = { time, cells: new Map(), run: 0, max: 0, min: 0, n: 0, high: p, low: p };
    }
    if (prev != null && p !== prev) dir = p > prev ? 1 : -1;
    prev = p;
    const k = Math.floor(p / step + 1e-9);
    const c = cur.cells.get(k) ?? { buy: 0, sell: 0 };
    // Before the first price change the side is unknown: half each.
    const b = dir > 0 ? 1 : dir < 0 ? 0 : 0.5;
    c.buy += b;
    c.sell += 1 - b;
    cur.cells.set(k, c);
    cur.run += 2 * b - 1;
    cur.max = Math.max(cur.max, cur.run);
    cur.min = Math.min(cur.min, cur.run);
    cur.n += 1;
    cur.high = Math.max(cur.high, p);
    cur.low = Math.min(cur.low, p);
  }
  finish();
  return out;
}

// Ticks come from another feed than the chart's candles (a few cents apart on
// gold): shift a tick footprint by whole rows so its middle sits on the
// candle's middle.
export function alignFootprint(fp, candle, step) {
  const shift = Math.round(((candle.high + candle.low) / 2 - (fp.high + fp.low) / 2) / step) * step;
  if (!shift) return fp;
  return { ...fp, rows: fp.rows.map((r) => ({ ...r, lo: r.lo + shift, hi: r.hi + shift })) };
}

// The footprint with every `k` neighbouring rows added together, from the
// bottom: the chart draws coarser rows when zoomed out so each row stays tall
// enough for its numbers (TradingView's automatic row size does the same).
// Imbalances and the busiest row are worked out again on the merged rows.
export function mergeRows(fp, k) {
  if (!(k > 1) || fp.rows.length < 2) return fp;
  const rows = [];
  for (let i = 0; i < fp.rows.length; i += k) {
    const g = fp.rows.slice(i, i + k);
    rows.push({ lo: g[0].lo, hi: g[g.length - 1].hi, buy: g.reduce((s, r) => s + r.buy, 0), sell: g.reduce((s, r) => s + r.sell, 0) });
  }
  markImbalances(rows);
  let poc = 0;
  rows.forEach((r, j) => { if (r.buy + r.sell > rows[poc].buy + rows[poc].sell) poc = j; });
  return { ...fp, rows, poc };
}

// A round row size near `raw` (1, 2, 2.5 or 5 times a power of ten), so
// footprint rows sit on readable prices.
export function niceStep(raw) {
  if (!(raw > 0)) return null;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

// A row where one side traded IMBALANCE_RATIO times the other, among the
// candle's busier rows (a near-empty row at 3:0 says nothing). An estimate
// built on the estimated split above, so read it as a hint.
export const IMBALANCE_RATIO = 3;
const IMBALANCE_MIN_SHARE = 0.25; // of the candle's busiest row

export function markImbalances(rows) {
  const max = Math.max(0, ...rows.map((r) => r.buy + r.sell));
  for (const r of rows) {
    const v = r.buy + r.sell;
    r.imb = null;
    if (!(v > 0) || v < max * IMBALANCE_MIN_SHARE) continue;
    if (r.buy >= IMBALANCE_RATIO * r.sell) r.imb = 'buy';
    else if (r.sell >= IMBALANCE_RATIO * r.buy) r.imb = 'sell';
  }
  return rows;
}

// ── Sessions, cumulative delta and VWAP ─────────────────────────────────────
// The FX trading day starts at 17:00 New York (the rollover); every running
// total below resets there.
export function sessionStart(t) {
  const day = Math.floor(t / 86400) * 86400;
  const close = nyCloseOn(day);
  return t >= close ? close : nyCloseOn(day - 86400);
}

// Running sum of each candle's delta, from the session's first candle.
// footprints: [{time, delta}] in time order.
export function cumulativeDelta(footprints) {
  let session = null;
  let sum = 0;
  return footprints.map((f) => {
    const s = sessionStart(f.time);
    if (s !== session) { session = s; sum = 0; }
    sum += f.delta;
    return { time: f.time, value: sum };
  });
}

// Volume-weighted average of the typical price (high + low + close) / 3, from
// `from` (unix seconds; null resets every session) to each bar, with its
// volume-weighted standard deviation (sd) for the bands, as TradingView's
// VWAP and Anchored VWAP compute them. Bars with no volume carry the line on;
// none before the first volume.
function vwapLine(bars, from) {
  const out = [];
  let session = null;
  let pv = 0;
  let pv2 = 0;
  let vol = 0;
  for (const b of bars) {
    if (from != null && b.time < from) continue;
    if (from == null) {
      const s = sessionStart(b.time);
      if (s !== session) { session = s; pv = 0; pv2 = 0; vol = 0; }
    }
    const v = Number(b.volume) || 0;
    const tp = (b.high + b.low + b.close) / 3;
    pv += tp * v;
    pv2 += tp * tp * v;
    vol += v;
    if (vol > 0) {
      const value = pv / vol;
      out.push({ time: b.time, value, sd: Math.sqrt(Math.max(0, pv2 / vol - value * value)) });
    }
  }
  return out;
}

export const sessionVwap = (bars) => vwapLine(bars, null).map(({ time, value }) => ({ time, value }));
export const anchoredVwap = (bars, from) => vwapLine(bars, from);

// The time of the bar nearest `time`: an anchored VWAP starts on a bar, as on
// TradingView, not between two. Null without bars.
export function snapToBar(bars, time) {
  const l = timeToLogical(bars, time);
  if (l == null) return null;
  return bars[Math.min(bars.length - 1, Math.max(0, Math.round(l)))].time;
}

// 1234 → "1.2k", 0.0042 → "0.004": short enough to sit inside a candle.
export function compactVolume(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  if (a >= 10) return String(Math.round(v));
  if (a >= 1) return Number.isInteger(v) ? String(v) : v.toFixed(1); // tick counts are whole
  return v.toPrecision(2).replace(/\.?0+$/, '');
}
