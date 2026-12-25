#!/usr/bin/env node
// What the radar score (server/team.js radarScore) has been worth on the saved
// 1H history: the move over the next 24 hours in the radar's direction, in ATR,
// by score band. One reading a day per instrument, so the 24-hour windows do
// not overlap. No costs: this asks whether the score sorts hours at all, not
// whether trading it pays.   node scripts/radar-check.mjs [SYMBOL ...]

import { openCandleStore } from '../server/candleStore.js';
import { RADAR_MIN, radarScore } from '../server/team.js';

const AHEAD = 24;
const store = openCandleStore(undefined, { readOnly: true });
const want = process.argv.slice(2).map((s) => s.toUpperCase());
const series = store.coverage().filter((r) => r.tf === '1H' && (!want.length || want.includes(r.symbol)))
  .sort((a, b) => b.bars - a.bars).filter((r, i, all) => all.findIndex((x) => x.symbol === r.symbol) === i);

const bands = { [`score ${RADAR_MIN}+`]: [], [`score 40-${RADAR_MIN - 1}`]: [], 'score under 40': [], disqualified: [] };
const atr14 = (bars) => bars.slice(-14).reduce((s, c, i, a) => s + (i ? Math.max(c.high - c.low, Math.abs(c.high - a[i - 1].close), Math.abs(c.low - a[i - 1].close)) : c.high - c.low), 0) / 14;

for (const { symbol, source } of series) {
  const bars = store.read(symbol, '1H', source);
  for (let i = 400; i + AHEAD < bars.length; i += AHEAD) {
    const seen = bars.slice(i - 400, i + 1);
    const r = radarScore(seen);
    if (!r.side) continue;
    const move = ((bars[i + AHEAD].close - bars[i].close) * (r.side === 'LONG' ? 1 : -1)) / atr14(seen);
    const band = r.out ? 'disqualified' : r.score >= RADAR_MIN ? `score ${RADAR_MIN}+` : r.score >= 40 ? `score 40-${RADAR_MIN - 1}` : 'score under 40';
    bands[band].push(move);
  }
}
store.close?.();

console.log(`${series.length} instruments: ${series.map((s) => s.symbol).join(', ')}`);
console.log('band              readings  mean move (ATR)  t      share up');
for (const [name, xs] of Object.entries(bands)) {
  const n = xs.length;
  const mean = xs.reduce((s, x) => s + x, 0) / (n || 1);
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1));
  const t = n > 1 && sd > 0 ? mean / (sd / Math.sqrt(n)) : 0;
  console.log(`${name.padEnd(17)} ${String(n).padStart(8)}  ${mean.toFixed(3).padStart(15)}  ${t.toFixed(2).padStart(5)}  ${n ? ((100 * xs.filter((x) => x > 0).length) / n).toFixed(1) : '-'}%`);
}
