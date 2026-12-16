// ── Chart overlays ───────────────────────────────────────────────────────────
// Pure maths for the price chart's overlay layer (components/chartOverlays.js):
// session and kill-zone boxes, previous day/week levels, fair value gaps, your
// own trades, news times, and the footprint's stacked imbalances and delta
// divergences. Bar times are unix seconds (UTC); trade times are milliseconds.

import { KILL_ZONES, SESSIONS, SESSION_INFO, killZoneUtc } from '../data/rules';

const DAY = 86400;
// Short kill-zone names for the chart, where boxes overlap (Silver Bullet sits inside NY AM).
const KZ_SHORT = { 'London Open Kill Zone': 'LO KZ', 'NY AM Session': 'NY AM', 'NY Silver Bullet': 'SB', 'NY PM Session': 'NY PM' };
const WEEK = 7 * DAY;

// Where chart labels go so that none covers another. labels: [{x, y, w, dir}] in
// order of importance (pixels, y the middle, 14 px tall); `dir` 1 moves a label
// down to find room, -1 up, 0 tries both. Returns each one's y, or null for a
// label with no room within `reach` px: its line stays, only the name goes.
// Nothing is put above `top` (the chart's own caption) or below `bottom`.
export function placeLabels(labels, { top = 0, bottom = Infinity, height = 15, reach = 90 } = {}) {
  const taken = [];
  const free = (x, y, w) => y - height / 2 >= top && y + height / 2 <= bottom
    && taken.every((t) => x >= t.x + t.w || x + w <= t.x || Math.abs(y - t.y) >= height);
  return labels.map(({ x, y, w, dir = 0 }) => {
    for (let d = 0; d <= reach; d += 3) {
      for (const at of dir ? [y + dir * d] : [y + d, y - d]) {
        if (free(x, at, w)) { taken.push({ x, y: at, w }); return at; }
      }
    }
    return null;
  });
}

// The last bar opened at or before t, or null before the first.
export function barAt(bars, t) {
  if (!bars.length || t < bars[0].time) return null;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (bars[m].time <= t) lo = m; else hi = m - 1;
  }
  return bars[lo];
}

const median = (xs) => {
  const s = xs.filter((v) => v > 0).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// The high and low of the bars opened inside [from, to), or null if none.
function rangeIn(bars, from, to) {
  let high = -Infinity;
  let low = Infinity;
  for (const b of bars) {
    if (b.time < from) continue;
    if (b.time >= to) break;
    if (b.high > high) high = b.high;
    if (b.low < low) low = b.low;
  }
  return Number.isFinite(high) ? { high, low } : null;
}

// Tokyo, London and New York session boxes (Sydney overlaps Tokyo and is left
// out), and the kill zones, for every UTC day the bars cover. Each box spans
// its window in time and the bars' range inside it in price. Intraday bars
// only: callers skip this on 4H and daily charts.
export function sessionBoxes(bars, { killZones = false, sessions = true } = {}) {
  if (bars.length < 2) return [];
  const out = [];
  const first = Math.floor(bars[0].time / DAY) * DAY;
  const last = bars[bars.length - 1].time;
  for (let day = first; day <= last; day += DAY) {
    if (sessions) {
      for (const s of SESSIONS) {
        if (s.name === 'Sydney') continue;
        const [a, b] = s.utc;
        const from = day + a * 3600;
        const to = day + b * 3600;
        const r = rangeIn(bars, from, to);
        if (r) out.push({ kind: 'session', name: s.name, color: SESSION_INFO[s.name].color, from, to, ...r });
      }
    }
    if (killZones) {
      for (const kz of KILL_ZONES) {
        // Each day's own UTC hours: they move with US daylight time.
        const [a, b] = killZoneUtc(kz, new Date(day * 1000));
        const from = day + a * 3600;
        const to = day + (b > a ? b : b + 24) * 3600;
        const r = rangeIn(bars, from, to);
        if (r) out.push({ kind: 'killzone', name: KZ_SHORT[kz.name] ?? kz.name, row: kz.name === 'NY Silver Bullet' ? 1 : 0, color: '#f472b6', from, to, ...r });
      }
    }
  }
  return out;
}

// Weeks split at Saturday 00:00 UTC: a daily bar that opens Sunday evening
// (17:00 New York) belongs to the week it trades in.
const weekOf = (t) => Math.floor((t - 2 * DAY) / WEEK);

// Previous day high/low/close and previous week high/low, from daily bars.
// The day still trading (its bar opened under a day ago) is not "previous".
export function keyLevels(daily, now = Date.now() / 1000) {
  if (!daily?.length) return [];
  const done = daily.filter((b) => b.time + DAY <= now);
  const out = [];
  const pd = done[done.length - 1];
  if (pd) {
    out.push({ label: 'PDH', price: pd.high }, { label: 'PDL', price: pd.low }, { label: 'PDC', price: pd.close });
  }
  const thisWeek = weekOf(now);
  const prev = daily.filter((b) => weekOf(b.time) < thisWeek);
  if (prev.length) {
    const wk = weekOf(prev[prev.length - 1].time);
    const bars = prev.filter((b) => weekOf(b.time) === wk);
    out.push(
      { label: 'PWH', price: Math.max(...bars.map((b) => b.high)) },
      { label: 'PWL', price: Math.min(...bars.map((b) => b.low)) },
    );
  }
  return out;
}

// Fair value gaps: three bars where the first and third do not overlap, the
// gap between them at least `minFrac` of a typical bar's range. A gap is
// filled once price trades all the way through it. Only gaps whose third bar
// has closed count (the last bar is still forming). Newest `max` kept.
export function fairValueGaps(bars, { minFrac = 0.3, max = 40 } = {}) {
  const n = bars.length;
  if (n < 4) return [];
  const minSize = median(bars.slice(-200).map((b) => b.high - b.low)) * minFrac;
  const out = [];
  for (let i = 1; i + 1 <= n - 2; i++) {
    const a = bars[i - 1];
    const c = bars[i + 1];
    let gap = null;
    if (c.low > a.high && c.low - a.high >= minSize) gap = { side: 'bull', lo: a.high, hi: c.low };
    else if (c.high < a.low && a.low - c.high >= minSize) gap = { side: 'bear', lo: c.high, hi: a.low };
    if (!gap) continue;
    let filledAt = null;
    for (let j = i + 2; j < n; j++) {
      if (gap.side === 'bull' ? bars[j].low <= gap.lo : bars[j].high >= gap.hi) { filledAt = bars[j].time; break; }
    }
    out.push({ ...gap, from: a.time, filledAt });
  }
  return out.slice(-max);
}

// Your trades on this instrument that overlap the bars on screen: opened in
// them, closed in them, or still open (a trade opened before the first bar
// keeps its stop and target; its entry arrow is off-screen). Times in
// seconds; `to` is null while the trade is open.
export function tradeSpans(trades, symbol, bars) {
  if (!bars.length) return [];
  const first = bars[0].time;
  return (trades ?? [])
    // Replay trades are practice on old bars, booked at today's clock: left out.
    .filter((t) => t.symbol === symbol && t.source !== 'Replay' && Number.isFinite(Number(t.entry))
      && (t.status === 'open' || Number(t.openedAt) / 1000 >= first || Number(t.closedAt) / 1000 >= first))
    .map((t) => ({
      id: t.id,
      side: t.side,
      entry: Number(t.entry),
      sl: Number(t.context?.initialSl ?? t.sl) || null,
      tp: Number(t.tp) || null,
      exit: t.status === 'closed' ? Number(t.exit) : null,
      from: Number(t.openedAt) / 1000,
      to: t.status === 'closed' ? Number(t.closedAt) / 1000 : null,
      pnl: Number(t.pnl) || 0,
      open: t.status === 'open',
    }));
}

// Series markers for those trades, one per bar and kind however many trades
// share it: an arrow at the entry bar ("3 BUY"), a dot at the exit bar with the
// summed P&L ("+$12.50 (2)").
export function tradeMarkers(spans, bars) {
  const at = new Map(); // bar time -> {buy, sell, out, pnl}
  const slot = (t) => {
    if (!at.has(t)) at.set(t, { buy: 0, sell: 0, out: 0, pnl: 0 });
    return at.get(t);
  };
  for (const s of spans) {
    const inBar = barAt(bars, s.from);
    if (inBar) slot(inBar.time)[s.side === 'BUY' ? 'buy' : 'sell'] += 1;
    const outBar = s.to != null ? barAt(bars, s.to) : null;
    if (outBar) { const o = slot(outBar.time); o.out += 1; o.pnl += s.pnl; }
  }
  const out = [];
  const count = (n, label) => (n > 1 ? `${n} ${label}` : label);
  for (const [time, m] of [...at].sort((a, b) => a[0] - b[0])) {
    if (m.buy) out.push({ time, position: 'belowBar', shape: 'arrowUp', color: '#38bdf8', text: count(m.buy, 'BUY') });
    if (m.sell) out.push({ time, position: 'aboveBar', shape: 'arrowDown', color: '#38bdf8', text: count(m.sell, 'SELL') });
    if (m.out) {
      out.push({
        time, position: 'aboveBar', shape: 'circle', color: m.pnl > 0 ? '#2dd4a7' : '#fb4b6a',
        text: `${m.pnl >= 0 ? '+' : '-'}$${Math.abs(m.pnl).toFixed(2)}${m.out > 1 ? ` (${m.out})` : ''}`,
      });
    }
  }
  return out;
}

// High-impact calendar releases for the pair's currencies inside [from, to].
export function newsMarks(calendar, ccys, from, to) {
  const want = new Set(ccys.map((c) => String(c).toUpperCase()));
  return (calendar ?? [])
    .filter((i) => i.impact === 'high' && want.has(String(i.currency ?? '').toUpperCase()) && i.time >= from && i.time <= to)
    .map((i) => ({ time: i.time, label: `${String(i.currency).toUpperCase()} ${i.title ?? i.event ?? ''}`.trim().slice(0, 40) }))
    .sort((a, b) => a.time - b.time);
}

// Stacked imbalances: `minRows` or more neighbouring rows of one candle's
// footprint where the same side traded 3x the other. The zone holds until a
// later candle trades back into it. footprints: time order.
export function stackedImbalances(footprints, bars, minRows = 3) {
  const out = [];
  for (const fp of footprints) {
    let run = [];
    const flush = () => {
      if (run.length >= minRows) out.push({ side: run[0].imb, lo: run[0].lo, hi: run[run.length - 1].hi, from: fp.time });
      run = [];
    };
    for (const r of fp.rows) {
      if (r.imb && run.length && r.imb === run[0].imb) run.push(r);
      else { flush(); if (r.imb) run = [r]; }
    }
    flush();
  }
  for (const z of out) {
    const hit = bars.find((b) => b.time > z.from && b.low <= z.hi && b.high >= z.lo);
    z.until = hit ? hit.time : null;
  }
  return out;
}

// Delta divergence: a closed candle that makes a new high over the last
// `lookback` candles while sellers won it (negative delta), or a new low while
// buyers won it. A footprint read, not a signal.
export function deltaDivergences(bars, fpMap, lookback = 5) {
  const out = [];
  for (let i = lookback; i < bars.length - 1; i++) {
    const fp = fpMap.get(bars[i].time);
    if (!fp) continue;
    const prior = bars.slice(i - lookback, i);
    if (bars[i].high > Math.max(...prior.map((b) => b.high)) && fp.delta < 0) {
      out.push({ time: bars[i].time, side: 'bear', price: bars[i].high });
    } else if (bars[i].low < Math.min(...prior.map((b) => b.low)) && fp.delta > 0) {
      out.push({ time: bars[i].time, side: 'bull', price: bars[i].low });
    }
  }
  return out;
}
