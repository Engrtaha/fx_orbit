// ── The owner's course, as levels on a chart ────────────────────────────────
// The ICT lectures and the SNR notes the owner took (hermes/skills/
// fxorbit-trading-concepts/references/owner-course.md) name prices and clock
// times: the true day open, the New York opens, Asia's range, premium and
// discount, the optimal trade entry, fair value gaps and their inversion, order
// blocks, A / V / G levels. These functions find them on closed bars so the desk
// can read a chart in the course's words. They are descriptions: measured on
// these markets (the twenty-third and twenty-fifth studies in rules.js) none of
// them, traded by its rule alone, made money after costs.

import { atr, swingPoints } from './chartRead.js';

// Minutes after New York midnight of a UTC second. The same clock as nyMinute in
// data/rules.js, kept here because the MCP server runs this file in plain Node,
// which cannot load rules.js (its imports have no extensions).
const NY_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit' });
const nyOffsets = new Map(); // UTC day → minutes to add: one Intl call a day
function nyMinute(sec) {
  const day = Math.floor(sec / 86400);
  let off = nyOffsets.get(day);
  if (off == null) { off = (Number(NY_HOUR.format(new Date((day * 86400 + 43200) * 1000))) - 12) * 60; nyOffsets.set(day, off); }
  return ((((sec % 86400) / 60 + off) % 1440) + 1440) % 1440;
}

const last = (a) => a[a.length - 1];
const nyDay = (t) => Math.floor((t / 60 - nyMinute(t)) / 1440); // the New York calendar day of a UTC second

// The course's clock, New York minutes from midnight: [from, to, name, what the notes say].
export const COURSE_WINDOWS = [
  [1200, 1440, 'Asia', 'range, builds liquidity; the Asian model enters at 20:00 and is out by 22:20'],
  [180, 240, 'London silver bullet', 'trade from 03:00, close at 04:00 whatever happens'],
  [300, 420, 'London lunch', 'no new trade; a running trade is left running'],
  [420, 510, 'New York pre-open', '07:00 open; on FOMC days the manipulation is watched here and at 08:30'],
  [510, 570, 'New York start', '08:30 open'],
  [570, 600, 'Equity open', 'the equity open model: in at 09:30, out at 10:00'],
  [600, 660, 'New York silver bullet', '10:00 to 11:00'],
  [660, 720, 'New York morning', 'close by 12:00 whether or not the target was hit'],
  [720, 990, 'New York afternoon', 'no trade from 12:00 to 16:30 (Thursday and Friday: longer holds after 10:45)'],
];
const MACROS = [[530, 550, 'M1'], [590, 610, 'M2'], [650, 670, 'M3'], [710, 730, 'M4']];

// bars: closed 15-minute bars, oldest first, at least a day and a half of them.
// → the course's session levels for the New York day of the last bar, or null.
export function sessionLevels(bars) {
  if (!Array.isArray(bars) || bars.length < 100) return null;
  const end = last(bars);
  const step = bars[1].time - bars[0].time;
  if (step > 1800) return null; // needs intraday bars
  const day = nyDay(end.time);
  const now = (nyMinute(end.time) + step / 60) % 1440; // the minute the last bar closed at
  const span = (d, from, to) => {
    let hi = -Infinity; let lo = Infinity; let n = 0;
    for (const b of bars) {
      if (nyDay(b.time) !== d) continue;
      const m = nyMinute(b.time);
      if (m >= from && m < to) { hi = Math.max(hi, b.high); lo = Math.min(lo, b.low); n++; }
    }
    return n ? { high: hi, low: lo } : null;
  };
  const openAt = (m) => bars.find((b) => nyDay(b.time) === day && nyMinute(b.time) === m)?.open ?? null;
  // The previous New York day that has bars (Monday looks back to Friday).
  let prev = null;
  for (let d = day - 1; d >= day - 4 && !prev; d--) prev = span(d, 0, 1440) && d;
  const opens = { trueDayOpen: openAt(0), '07:00': openAt(420), '08:30': openAt(510), '09:30': openAt(570) };
  const known = Object.values(opens).filter((v) => v != null);
  const price = end.close;
  const asia = prev != null ? span(prev, 1200, 1440) : null;
  const london = span(day, 120, 300);
  const out = {
    newYorkTime: `${String(Math.floor(now / 60)).padStart(2, '0')}:${String(now % 60).padStart(2, '0')}`,
    weekday: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(day * 86400000).getUTCDay()],
    price, opens,
    // The notes: above every open sell, below every open buy; in between, no side.
    side: !known.length ? null : known.every((v) => price > v) ? 'above every open (the course sells)' : known.every((v) => price < v) ? 'below every open (the course buys)' : 'between the opens',
    asiaRange: asia, londonRange: london,
    previousDay: prev != null ? span(prev, 0, 1440) : null,
    window: COURSE_WINDOWS.filter(([a, b]) => now >= a && now < b).map(([, , name, note]) => `${name}: ${note}`),
    macro: MACROS.find(([a, b]) => now >= a && now < b)?.[2] ?? null,
  };
  if (asia && london) out.londonTook = london.low < asia.low && london.high > asia.high ? 'both sides of Asia' : london.low < asia.low ? "Asia's low (the course expects Asia's high next)" : london.high > asia.high ? "Asia's high (the course expects Asia's low next)" : 'neither side of Asia';
  return out;
}

const body = (b) => Math.abs(b.close - b.open);
const near = (list, price, n) => list.sort((x, y) => Math.abs(x.at - price) - Math.abs(y.at - price)).slice(0, n).map(({ at: _at, ...v }) => v);

// bars: closed bars of one timeframe, oldest first → the course's PD arrays on
// it: the dealing range and which half the price is in, the optimal trade entry
// of the last leg, fair value gaps still open or inverted, unmitigated order
// blocks, and fresh A / V / G levels. `look` bars back at most.
export function pdArrays(bars, { look = 150, k = 3 } = {}) {
  if (!Array.isArray(bars) || bars.length < 40) return null;
  const a = atr(bars);
  if (!a) return null;
  const from = Math.max(2, bars.length - look);
  const price = last(bars).close;
  const out = {};

  // Dealing range: the last confirmed swing high and low. Below the middle is discount (buy), above it premium (sell).
  const swings = swingPoints(bars, k);
  const hi = swings.filter((s) => s.kind === 'high').at(-1); const lo = swings.filter((s) => s.kind === 'low').at(-1);
  if (hi && lo && hi.price > lo.price) {
    const size = hi.price - lo.price; const up = hi.i > lo.i; // the last leg ran low → high
    const level = (p) => (up ? hi.price - p * size : lo.price + p * size);
    out.dealingRange = {
      high: hi.price, low: lo.price, equilibrium: (hi.price + lo.price) / 2,
      zone: price > hi.price ? 'above the range' : price < lo.price ? 'below the range' : price > (hi.price + lo.price) / 2 ? 'premium (the course sells)' : 'discount (the course buys)',
      lastLeg: up ? 'up' : 'down',
      // Retracement of the last leg; 0.705 and 0.79 are the "sniper" entries.
      ote: { 0.62: level(0.62), 0.705: level(0.705), 0.79: level(0.79), for: up ? 'buy' : 'sell' },
    };
  }

  // Fair value gaps: three candles, the third's low above the first's high (or the mirror).
  // Open until a bar closes beyond its far edge; then it is inverted (IFVG) and read the other way.
  const gaps = [];
  for (let i = from; i < bars.length; i++) {
    const up = bars[i].low > bars[i - 2].high; const down = bars[i].high < bars[i - 2].low;
    if (!up && !down) continue;
    const top = up ? bars[i].low : bars[i - 2].low; const bottom = up ? bars[i - 2].high : bars[i].high;
    if (top - bottom < 0.1 * a) continue;
    let state = 'open'; let touched = false;
    for (let j = i + 1; j < bars.length; j++) {
      if (bars[j].low <= top && bars[j].high >= bottom) touched = true;
      if (up ? bars[j].close < bottom : bars[j].close > top) { state = 'inverted'; break; }
    }
    gaps.push({ at: (top + bottom) / 2, kind: state === 'inverted' ? (up ? 'inverted FVG (now resistance)' : 'inverted FVG (now support)') : up ? 'bullish FVG' : 'bearish FVG', top, bottom, middle: (top + bottom) / 2, touched, time: bars[i - 1].time });
  }
  out.fairValueGaps = near(gaps, price, 5);

  // Order block: the last opposite candle before a long body that closes through the 20-bar extreme.
  // Dropped once price has traded back into it (mitigated).
  const blocks = [];
  for (let i = Math.max(from, 21); i < bars.length; i++) {
    const c = bars[i];
    if (body(c) < 1.5 * a) continue;
    let top = -Infinity; let bottom = Infinity;
    for (let j = i - 20; j < i; j++) { top = Math.max(top, bars[j].high); bottom = Math.min(bottom, bars[j].low); }
    const up = c.close > c.open && c.close > top; const down = c.close < c.open && c.close < bottom;
    if (!up && !down) continue;
    for (let j = i - 1; j >= i - 5; j--) {
      if (up ? bars[j].close >= bars[j].open : bars[j].close <= bars[j].open) continue;
      const ob = bars[j];
      let fresh = true;
      for (let q = i + 1; q < bars.length && fresh; q++) if (up ? bars[q].low <= ob.high : bars[q].high >= ob.low) fresh = false;
      if (fresh) blocks.push({ at: (ob.high + ob.low) / 2, kind: up ? 'bullish order block' : 'bearish order block', high: ob.high, low: ob.low, bodyHigh: Math.max(ob.open, ob.close), bodyLow: Math.min(ob.open, ob.close), time: ob.time });
      break;
    }
  }
  out.orderBlocks = near(blocks, price, 3);

  // SNR levels of the notes, fresh ones only (price has not come back to them):
  // A = a green candle then a red one at a peak of bodies; V the mirror at a trough;
  // G = two candles of one colour, the second closing beyond the first: the price between them.
  const levels = [];
  const fresh = (i, at, above) => { for (let q = i + 1; q < bars.length; q++) if (above ? bars[q].high >= at : bars[q].low <= at) return false; return true; };
  for (let i = Math.max(from, 7); i < bars.length; i++) {
    const p = bars[i - 1]; const c = bars[i];
    const green = (b) => b.close > b.open; const red = (b) => b.close < b.open;
    if (green(p) && red(c)) {
      const at = Math.max(p.close, c.open);
      let peak = true; for (let j = i - 6; j <= i - 2; j++) if (Math.max(bars[j].open, bars[j].close) >= at) peak = false;
      if (peak && fresh(i, at, true)) levels.push({ at, kind: 'A level (resistance)', price: at, time: c.time });
    } else if (red(p) && green(c)) {
      const at = Math.min(p.close, c.open);
      let trough = true; for (let j = i - 6; j <= i - 2; j++) if (Math.min(bars[j].open, bars[j].close) <= at) trough = false;
      if (trough && fresh(i, at, false)) levels.push({ at, kind: 'V level (support)', price: at, time: c.time });
    } else if (green(p) && green(c) && c.close > p.high) {
      if (fresh(i, p.close, false)) levels.push({ at: p.close, kind: 'G level (gap, under an up move)', price: p.close, time: c.time });
    } else if (red(p) && red(c) && c.close < p.low) {
      if (fresh(i, p.close, true)) levels.push({ at: p.close, kind: 'G level (gap, over a down move)', price: p.close, time: c.time });
    }
  }
  out.snrLevels = near(levels, price, 6).sort((x, y) => y.price - x.price);
  return out;
}
