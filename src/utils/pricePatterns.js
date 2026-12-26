// ── Price patterns of a momentum day trader's chart course ───────────────────
// The three continuation patterns a YouTube chart-reading course teaches
// (ul34Jfh-LOk, 2026), as rules over closed bars. The course trades them long on
// small stocks; here each is mirrored for the short side, since a currency pair
// has no "up". sig[i] = { side, risk, level, ... } from bars 0..i only.
//   flag     a fast run (the pole), then one to three small bars against it that
//            give back no more than half of it; in on the first close beyond the
//            bar before; stop behind the pullback. Four bars against it, or a
//            deeper pullback, is not a flag. Only the first two of a run.
//   flagtop  the same course's longer telling (BUCPPCXOHbs): up to five bars of
//            pullback, and the target is the top of the run, not a ratio.
//   flattop  three or more highs at one level with rising lows between them; in on
//            the first close above the level; stop under the last low.
//   abcd     a rise (A to B), a pullback (C, above A), a second high that fails at
//            the first (D), a second pullback that holds above C; in on the first
//            close above B and D; stop under the second pullback.
// The course names no target for them: a book's own reward ratio applies.
// Pure functions: the chart reader (chartRead.js) and the rules (rules.js) share them.

import { swingPoints } from './chartRead.js';

const POLE_ATR = 2; // the pole (and an ABCD's first leg) is at least this many ATR
const LEVEL_ATR = 0.2; // highs this close to each other are "the same level"
const MAX_RISK_ATR = 3; // a stop further away than this is not the pattern's stop

// atr[i]: the mean true range of the 14 bars ending at i (as rules.atrAt).
function atrs(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  let sum = 0;
  for (let i = 1; i < bars.length; i++) {
    const tr = (k) => Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close));
    sum += tr(i);
    if (i > n) sum -= tr(i - n);
    if (i >= n) out[i] = sum / n;
  }
  return out;
}

// The long rule run on the bars as they are, then on the bars upside down: the short side.
const flipped = (bars) => bars.map((b) => ({ ...b, open: -b.open, high: -b.low, low: -b.high, close: -b.close }));
function bothWays(bars, longRule) {
  const sig = new Array(bars.length).fill(null);
  for (const [b, side, sign] of [[bars, 'BUY', 1], [flipped(bars), 'SELL', -1]]) {
    longRule(b, atrs(b), (i, s) => { sig[i] ??= { side, ...s, level: sign * s.level }; });
  }
  return sig;
}
const stopRisk = (close, low, atr) => Math.max(close - low + 0.1 * atr, 0.5 * atr);

const flagRule = (maxPull, toTop) => (b, atr, emit) => {
  const green = (c) => c.close > c.open;
  const red = (c) => c.close < c.open;
  const taken = []; // bars a flag fired on: only the first two of a run count
  for (let i = 20; i < b.length; i++) {
    const a = atr[i];
    if (!(a > 0) || !green(b[i]) || !(b[i].close > b[i - 1].high)) continue;
    let p = 0;
    while (p <= maxPull && red(b[i - 1 - p])) p++;
    if (p < 1 || p > maxPull) continue; // no pullback, or too many bars of it: momentum gone
    const t = i - p - 1; // the pole's last bar
    let s = t;
    while (s > 1 && t - s < 7 && green(b[s - 1])) s--;
    if (!green(b[t]) || t - s < 1) continue;
    let top = -Infinity;
    for (let k = s; k < i; k++) top = Math.max(top, b[k].high);
    let low = Infinity;
    for (let k = t + 1; k < i; k++) low = Math.min(low, b[k].low);
    const pole = top - b[s].low;
    if (!(pole >= POLE_ATR * a) || top - low > 0.5 * pole) continue;
    const nth = taken.filter((x) => i - x <= 40).length + 1;
    taken.push(i);
    if (nth > 2) continue;
    const vol = (from, to) => { let v = 0; for (let k = from; k <= to; k++) v += Number(b[k].volume) || 0; return v / (to - from + 1); };
    const [poleVol, pullVol] = [vol(s, t), vol(t + 1, i - 1)];
    const risk = stopRisk(b[i].close, low, a);
    const rr = toTop ? (top - b[i].close) / risk : null;
    if (toTop && !(rr >= 1)) continue; // the top is nearer than the stop
    emit(i, { risk, ...(toTop ? { rr: Math.min(rr, 20) } : {}), level: top, nth, quietPullback: poleVol > 0 ? pullVol < poleVol : null });
  }
};
export const flagSignals = (bars) => bothWays(bars, flagRule(3, false));
export const flagTopSignals = (bars) => bothWays(bars, flagRule(5, true));

const WINDOW = 20;
export const flatTopSignals = (bars) => bothWays(bars, (b, atr, emit) => {
  for (let i = WINDOW + 1; i < b.length; i++) {
    const a = atr[i];
    if (!(a > 0)) continue;
    let level = -Infinity;
    for (let k = i - WINDOW; k < i; k++) level = Math.max(level, b[k].high);
    if (!(b[i].close > level) || b[i - 1].close > level) continue;
    const touches = [];
    for (let k = i - WINDOW; k < i; k++) {
      if (b[k].high < level - LEVEL_ATR * a) continue;
      if (touches.length && k - touches[touches.length - 1] <= 2) touches[touches.length - 1] = k; // one visit to the level
      else touches.push(k);
    }
    if (touches.length < 3) continue;
    const dips = [];
    for (let n = 1; n < touches.length; n++) {
      let low = Infinity;
      for (let k = touches[n - 1] + 1; k < touches[n]; k++) low = Math.min(low, b[k].low);
      dips.push(low);
    }
    if (!dips.every((d, n) => n === 0 || d > dips[n - 1])) continue; // the lows must rise
    const risk = stopRisk(b[i].close, dips[dips.length - 1], a);
    if (risk <= MAX_RISK_ATR * a) emit(i, { risk, level, touches: touches.length });
  }
});

const SWING = 2;
export const abcdSignals = (bars) => bothWays(bars, (b, atr, emit) => {
  const pts = swingPoints(b, SWING);
  let known = 0; // swings confirmed by bar i: nothing after it is read
  for (let i = 20; i < b.length; i++) {
    while (known < pts.length && pts[known].i + SWING <= i) known++;
    const a = atr[i];
    if (!(a > 0)) continue;
    const before = (kind, from) => { for (let k = from - 1; k >= 0; k--) if (pts[k].kind === kind) return k; return -1; };
    const d = before('high', known);
    const c = d < 0 ? -1 : before('low', d);
    const bb = c < 0 ? -1 : before('high', c);
    const aa = bb < 0 ? -1 : before('low', bb);
    if (aa < 0 || pts[d].i >= i - 1) continue;
    const [A, B, C, D] = [pts[aa], pts[bb], pts[c], pts[d]];
    if (!(C.price > A.price) || !(B.price - A.price >= POLE_ATR * a)) continue;
    if (D.price > B.price + 0.1 * a || D.price < B.price - 0.5 * a) continue; // the second high fails at the first
    let low = Infinity;
    for (let k = D.i + 1; k < i; k++) low = Math.min(low, b[k].low);
    const level = Math.max(B.price, D.price);
    if (!(low > C.price) || !(b[i].close > level) || b[i - 1].close > level) continue;
    const risk = stopRisk(b[i].close, low, a);
    if (risk <= MAX_RISK_ATR * a) emit(i, { risk, level });
  }
});

export const PRICE_PATTERNS = {
  flag: ['Flag', flagSignals],
  flattop: ['Flat-top breakout', flatTopSignals],
  abcd: ['ABCD breakout', abcdSignals],
};

// ── Candle shapes in their place (the same course, BUCPPCXOHbs) ──────────────
// What a single bar is said to tell, which depends on what came before it: a
// doji or a topping tail only after a move (the 10 bars before went two average
// ranges one way, as candlePatterns.js asks), a small bar after three long ones,
// a second visit to the high or low of the last 60 bars, a tap of a round number.
// Every bar given counts as closed. → [{ index, time, name, label, up }], oldest first.
export const SHAPES = {
  doji: 'Doji after a move', gravestone: 'Gravestone doji', dragonfly: 'Dragonfly doji', star: 'Topping tail',
  stall: 'Small bar after three long bars', doubletop: 'Double top', doublebottom: 'Double bottom',
  roundtop: 'Round number tapped from below', roundbottom: 'Round number tapped from above',
};
export function candleShapes(bars) {
  const out = [];
  let sum = 0; // the ranges of the 20 bars before i
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const range = b.high - b.low;
    const avg = sum / 20;
    sum += range;
    if (i >= 20) sum -= bars[i - 20].high - bars[i - 20].low;
    if (i < 20 || !(avg > 0) || !(range > 0)) continue;
    const add = (name, up) => out.push({ index: i, time: b.time, name, label: SHAPES[name], up });
    const body = Math.abs(b.close - b.open);
    const upper = b.high - Math.max(b.open, b.close);
    const lower = Math.min(b.open, b.close) - b.low;
    const move = (bars[i - 1].close - bars[i - 11].close) / avg;
    const [rise, fall] = [move >= 2, move <= -2];
    if (body <= 0.1 * range && range >= 0.5 * avg) {
      if (rise || fall) add(rise && upper >= 0.6 * range ? 'gravestone' : fall && lower >= 0.6 * range ? 'dragonfly' : 'doji', fall);
    } else if (rise && body <= 0.35 * range && upper >= 0.5 * range && lower <= 0.15 * range) add('star', false);
    const run = [1, 2, 3].map((k) => bars[i - k].close - bars[i - k].open);
    if (body <= 0.3 * avg && run.every((r) => Math.abs(r) >= 0.8 * avg && r * run[0] > 0)) add('stall', run[0] < 0);
    // ponytail: a 60-bar scan a bar; keep running extremes if this ever reads long histories live.
    let [top, bottom, nearTop, nearBottom] = [-Infinity, Infinity, -Infinity, Infinity];
    for (let k = Math.max(0, i - 60); k < i; k++) {
      if (k < i - 5) { top = Math.max(top, bars[k].high); bottom = Math.min(bottom, bars[k].low); } else { nearTop = Math.max(nearTop, bars[k].high); nearBottom = Math.min(nearBottom, bars[k].low); }
    }
    const tol = 0.2 * avg;
    if (Math.abs(b.high - top) <= tol && b.close < top && nearTop < top - tol) add('doubletop', false);
    if (Math.abs(b.low - bottom) <= tol && b.close > bottom && nearBottom > bottom + tol) add('doublebottom', true);
    const step = 10 ** Math.floor(Math.log10(b.close / 4)) / 2; // whole and half "dollars" at this price's scale
    if (step >= 4 * avg) {
      const [above, below] = [Math.round(b.high / step) * step, Math.round(b.low / step) * step];
      if (Math.abs(b.high - above) <= tol && b.close < above && bars[i - 1].close < above) add('roundtop', false);
      if (Math.abs(b.low - below) <= tol && b.close > below && bars[i - 1].close > below) add('roundbottom', true);
    }
  }
  return out;
}

// The price patterns that completed on the last `within` closed bars, newest first:
// [{ pattern, label, side, time, barsAgo, level, stop }]. For the chart reader.
export function recentPricePatterns(bars, within = 10) {
  const out = [];
  for (const [pattern, [label, fn]] of Object.entries(PRICE_PATTERNS)) {
    const sig = fn(bars);
    for (let i = bars.length - 1; i >= Math.max(0, bars.length - within); i--) {
      const s = sig[i];
      if (!s) continue;
      out.push({ pattern, label, side: s.side, time: bars[i].time, barsAgo: bars.length - 1 - i, level: s.level, stop: bars[i].close - (s.side === 'BUY' ? 1 : -1) * s.risk });
    }
  }
  return out.sort((x, y) => x.barsAgo - y.barsAgo);
}
