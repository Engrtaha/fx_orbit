// ── Candle patterns ──────────────────────────────────────────────────────────
// Classic reversal patterns from the `candlestick` library (MIT), on CLOSED
// bars only: the last bar is still forming and could stop matching. Single
// candles that print all the time (doji, spinning top, marubozu, harami) are
// left out, and a reversal only counts after a move to reverse: the 10 bars
// before it went the other way by at least TREND_RANGES average bar ranges.
// Without that a 300-bar 15m chart showed over 100 marks. A pattern is a
// description of past bars, not a signal.

import { allPatterns, patternChain } from 'candlestick';

// name → [label, direction]. Direction is the move the pattern is said to point to.
export const PATTERNS = {
  bullishEngulfing: ['Bullish engulfing', 1],
  bearishEngulfing: ['Bearish engulfing', -1],
  hammer: ['Hammer', 1],
  invertedHammer: ['Inverted hammer', 1],
  hangingMan: ['Hanging man', -1],
  shootingStar: ['Shooting star', -1],
  piercingLine: ['Piercing line', 1],
  darkCloudCover: ['Dark cloud cover', -1],
  morningStar: ['Morning star', 1],
  eveningStar: ['Evening star', -1],
  threeWhiteSoldiers: ['Three white soldiers', 1],
  threeBlackCrows: ['Three black crows', -1],
  bullishKicker: ['Bullish kicker', 1],
  bearishKicker: ['Bearish kicker', -1],
  tweezersBottom: ['Tweezer bottom', 1],
  tweezersTop: ['Tweezer top', -1],
};
const PICKED = allPatterns.filter((p) => PATTERNS[p.name]);
const TREND_BARS = 10;
export const TREND_RANGES = 2;
const LABELLED = 5; // only the latest marks carry their name; the rest are arrows

// bars: [{time, open, high, low, close}] oldest first → [{time, index, name,
// label, up}] at the bar each pattern completes on, oldest first. Where two
// patterns finish on one bar, the longer one (more bars) wins.
export function candlePatterns(bars) {
  const closed = (bars ?? []).slice(0, -1);
  if (closed.length < 3) return [];
  const avgRange = closed.reduce((a, b) => a + b.high - b.low, 0) / closed.length;
  const byBar = new Map();
  for (const m of patternChain(closed, PICKED)) {
    const len = Array.isArray(m.match) ? m.match.length : 1;
    const index = m.index + len - 1;
    const prev = byBar.get(index);
    if (prev && prev.len >= len) continue;
    const [label, dir] = PATTERNS[m.pattern];
    const before = m.index - 1;
    if (before < 3) continue; // too few bars to see the move before it
    const move = closed[before].close - closed[Math.max(0, before - TREND_BARS)].close;
    if (move * dir > -TREND_RANGES * avgRange) continue;
    byBar.set(index, { time: closed[index].time, index, name: m.pattern, label, up: dir > 0, len });
  }
  return [...byBar.values()].sort((a, b) => a.index - b.index).map(({ len: _len, ...p }) => p);
}

// The pattern the last closed bar completed, or null: stored with a trade so
// History can group trades by the pattern they were opened on.
export function patternAtEntry(bars) {
  const lastClosed = (bars ?? []).length - 2; // the very last bar is still forming
  const hit = candlePatterns(bars).at(-1);
  return hit && hit.index === lastClosed ? hit.label : null;
}

// Chart markers: an arrow under a bullish pattern, over a bearish one.
export const patternMarkers = (pats) => pats.map((p, i) => ({
  time: p.time, position: p.up ? 'belowBar' : 'aboveBar', shape: p.up ? 'arrowUp' : 'arrowDown',
  color: p.up ? '#7dd3fc' : '#f9a8d4', text: i >= pats.length - LABELLED ? p.label : '',
}));
