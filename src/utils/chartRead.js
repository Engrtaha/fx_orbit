// ── Reading a chart for an assistant ─────────────────────────────────────────
// What a trader reads off a chart, as numbers: swing points and the trend they
// make, the last break of structure or change of character, the levels price
// has turned at more than once, and the usual indicators. The MCP server's
// chart_read tool serves it (server/mcp.js), so Claude can analyse FX Orbit's
// own bars the way the TradingView MCP workflow does a TradingView chart.
// Pure functions over closed bars { time, open, high, low, close }, oldest first.

const last = (a) => a[a.length - 1];
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

export const sma = (closes, n) => (closes.length >= n ? mean(closes.slice(-n)) : null);
// The last value of an exponential average seeded with the first close; null under 1.5n bars, where the seed still weighs over 5%.
export function ema(closes, n) {
  if (closes.length < 1.5 * n) return null;
  const k = 2 / (n + 1);
  let e = closes[0];
  for (const c of closes) e += k * (c - e);
  return e;
}

function emaLine(v, n) {
  const k = 2 / (n + 1);
  const out = [v[0]];
  for (let i = 1; i < v.length; i++) out.push(v[i] * k + out[i - 1] * (1 - k));
  return out;
}

// Wilder's RSI of the last close.
export function rsi(closes, n = 14) {
  if (closes.length <= n) return null;
  let g = 0; let l = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const w = Math.min(i, n);
    g = (g * (w - 1) + Math.max(d, 0)) / w;
    l = (l * (w - 1) + Math.max(-d, 0)) / w;
  }
  return g + l ? (100 * g) / (g + l) : 50;
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  if (closes.length < slow + signal) return null;
  const f = emaLine(closes, fast); const s = emaLine(closes, slow);
  const line = f.map((v, i) => v - s[i]);
  const sig = emaLine(line.slice(slow - 1), signal);
  return { macd: last(line), signal: last(sig), hist: last(line) - last(sig) };
}

export function atr(bars, n = 14) {
  if (bars.length <= n) return null;
  let sum = 0;
  for (let i = bars.length - n; i < bars.length; i++) {
    const p = bars[i - 1].close;
    sum += Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - p), Math.abs(bars[i].low - p));
  }
  return sum / n;
}

// A swing high is a bar whose high no bar within `k` bars on either side beats
// (a swing low the mirror); the last `k` bars cannot be one yet.
export function swingPoints(bars, k = 3) {
  const out = [];
  for (let i = k; i < bars.length - k; i++) {
    let hi = true; let lo = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      // Of bars with the same extreme, the first is the swing.
      if (bars[j].high > bars[i].high || (j < i && bars[j].high === bars[i].high)) hi = false;
      if (bars[j].low < bars[i].low || (j < i && bars[j].low === bars[i].low)) lo = false;
    }
    if (hi) out.push({ i, time: bars[i].time, price: bars[i].high, kind: 'high' });
    if (lo) out.push({ i, time: bars[i].time, price: bars[i].low, kind: 'low' });
  }
  return out;
}

// Trend from the last two swing highs and lows; and the last time a close broke
// the latest swing point: with the trend it is a break of structure (BOS),
// against it a change of character (CHOCH).
export function structure(bars, k = 3) {
  const swings = swingPoints(bars, k);
  const highs = swings.filter((s) => s.kind === 'high'); const lows = swings.filter((s) => s.kind === 'low');
  const step = (a) => (a.length < 2 ? 0 : Math.sign(last(a).price - a[a.length - 2].price));
  const h = step(highs); const l = step(lows);
  const trend = h > 0 && l > 0 ? 'up' : h < 0 && l < 0 ? 'down' : 'range';
  let dir = 0; let event = null; let hi = null; let lo = null; let p = 0;
  for (let i = 0; i < bars.length; i++) {
    while (p < swings.length && swings[p].i + k <= i) { // a swing is known k bars after it formed
      if (swings[p].kind === 'high') hi = swings[p]; else lo = swings[p];
      p += 1;
    }
    if (hi && bars[i].close > hi.price) { event = { type: dir < 0 ? 'CHOCH' : 'BOS', side: 'up', time: bars[i].time, level: hi.price }; dir = 1; hi = null; }
    else if (lo && bars[i].close < lo.price) { event = { type: dir > 0 ? 'CHOCH' : 'BOS', side: 'down', time: bars[i].time, level: lo.price }; dir = -1; lo = null; }
  }
  return { trend, lastBreak: event, swings: swings.slice(-8).map(({ time, price, kind }) => ({ time, price, kind })) };
}

// Levels price has turned at: swing points within half an ATR of each other are
// one level. Kept: those touched twice or more, the range's high and low, and
// the round number on each side of the price.
export function keyLevels(bars, k = 3) {
  const a = atr(bars);
  const price = last(bars).close;
  if (!a) return [];
  const pts = swingPoints(bars, k).sort((x, y) => x.price - y.price);
  const groups = [];
  for (const s of pts) {
    const g = last(groups);
    if (g && s.price - g.at <= a / 2) { g.list.push(s); g.at = mean(g.list.map((x) => x.price)); } else groups.push({ at: s.price, list: [s] });
  }
  const top = Math.max(...bars.map((b) => b.high)); const bottom = Math.min(...bars.map((b) => b.low));
  const out = groups.filter((g) => g.list.length >= 2)
    .map((g) => ({ price: g.at, touches: g.list.length, lastTouch: Math.max(...g.list.map((x) => x.time)), why: `${g.list.length} swing points` }));
  out.push({ price: top, touches: 1, why: 'high of the range' }, { price: bottom, touches: 1, why: 'low of the range' });
  const round = 10 ** Math.floor(Math.log10(price / 4));
  out.push({ price: Math.floor(price / round) * round, touches: 0, why: 'round number' }, { price: Math.ceil(price / round) * round, touches: 0, why: 'round number' });
  const seen = new Set();
  return out.filter((v) => v.price > 0 && !seen.has(v.price.toPrecision(8)) && seen.add(v.price.toPrecision(8)))
    .map((v) => ({ ...v, kind: v.price > price ? 'resistance' : 'support', atrAway: +(Math.abs(v.price - price) / a).toFixed(1) }))
    .sort((x, y) => y.price - x.price);
}

// The last bar's volume against the 20 bars before it (null where the feed has none).
function relVolume(bars) {
  const vols = bars.slice(-21, -1).map((b) => Number(b.volume) || 0);
  const usual = vols.length === 20 ? mean(vols) : 0;
  return usual > 0 ? +((Number(last(bars).volume) || 0) / usual).toFixed(2) : null;
}

// The last bar's first close through the latest 20/20 pivot (a high with 20 lower
// highs each side, or the mirror), with that bar's volume against the usual. On
// daily bars the break on twice the usual volume went on (+0.30R at 2 ATR and 2R,
// 188 trades over 46 markets, t 2.7; the thirty-first study); on less volume, and
// on 4-hour and hourly bars either way, it did not. null when nothing was broken.
export const PIVOT_BARS = 20;
export const PIVOT_VOLUME = 2;
export function pivotBreak(bars, n = PIVOT_BARS) {
  const i = bars.length - 1;
  for (const [side, v] of [['up', (b) => b.high], ['down', (b) => -b.low]]) {
    for (let s = i - n; s >= n; s--) { // the latest pivot known by now
      let pivot = true;
      for (let j = s - n; j <= s + n && pivot; j++) if (j !== s && v(bars[j]) >= v(bars[s])) pivot = false;
      if (!pivot) continue;
      const through = (b) => (side === 'up' ? b.close > bars[s].high : b.close < bars[s].low);
      if (through(bars[i]) && !bars.slice(s + 1, i).some(through)) {
        const rel = relVolume(bars);
        return { side, level: side === 'up' ? bars[s].high : bars[s].low, relVolume: rel, onVolume: rel != null && rel >= PIVOT_VOLUME };
      }
      break;
    }
  }
  return null;
}

// One timeframe, read whole.
export function readChart(bars, k = 3) {
  if (!Array.isArray(bars) || bars.length < 30) return null;
  const closes = bars.map((b) => b.close);
  const price = last(closes);
  const avg = { ...Object.fromEntries([20, 50, 200].map((n) => [`sma${n}`, sma(closes, n)])), ...Object.fromEntries([9, 20, 200].map((n) => [`ema${n}`, ema(closes, n)])) };
  return {
    bars: bars.length, from: bars[0].time, lastBar: last(bars).time, close: price,
    ...structure(bars, k),
    levels: keyLevels(bars, k),
    indicators: { ...avg, rsi14: rsi(closes), macd: macd(closes), atr14: atr(bars), relVolume: relVolume(bars) },
    pivotBreak: pivotBreak(bars),
    aboveAverages: Object.entries(avg).filter(([, v]) => v != null && price > v).map(([n]) => n),
  };
}

// How much to buy or sell so that the stop costs `riskPct` of the account.
// Units of the instrument (ounces, coins, index points' worth, base currency);
// `contract` units make one lot. The account is taken to be in the quote currency.
export function positionSize({ account, riskPct, entry, stop, contract = null }) {
  const perUnit = Math.abs(Number(entry) - Number(stop));
  if (!(account > 0) || !(riskPct > 0) || !(perUnit > 0)) return null;
  const risk = (account * riskPct) / 100;
  const units = risk / perUnit;
  return {
    riskMoney: risk, riskPerUnit: perUnit, units, lots: contract ? units / contract : null,
    notional: units * entry, accountShare: (units * entry) / account,
    side: entry > stop ? 'long' : 'short',
  };
}
