// TradingAgents' own evaluation (tradingagents/backtest.py), on FX Orbit's desk: the team is run over a
// grid of (instrument, date) cells with only what was known at that session's close, each decision is
// settled five sessions on (its return, its benchmark's, the difference), and the cells are scored by
// rating. It evaluates decisions; it is not a portfolio simulator. Cells are independent of each other.
//
// What a past date can be given: prices. FX Orbit keeps no archive of headlines, posts, the calendar or
// positioning as they stood on a past date, so only the technical and the quant analyst are asked, and
// the result says what the desk does with prices alone. Dates should lie after the models' training
// ends, or a model may simply remember what the market did next.
//
//   node scripts/team-replay.mjs --from 2026-09-01 --to 2026-12-15 --every 3 --symbols XAU/USD,US100 --depth full --max 12
//   node scripts/team-replay.mjs --summary          score what is saved, ask nothing
// Resumable: a cell already saved is not asked again. Results: ~/.cache/fxorbit/team-replay.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openCandleStore } from '../server/candleStore.js';
import { askClaudeCode } from '../server/claudeCode.js';
import { ANALYSTS, createTeam, decisionRating, priceFacts, quantFacts } from '../server/team.js';
import { benchmarkOf, DIRECTION, OBSERVATION_SESSIONS, RATINGS, scoreboard, sessionDate, settle } from '../server/quant.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const FILE = arg('file', path.join(process.env.FXORBIT_LOCAL_DIR || path.join(os.homedir(), '.cache', 'fxorbit'), 'team-replay.json'));
const SYMBOLS = arg('symbols', 'XAU/USD,US100').split(',');
const DEPTH = arg('depth', 'full');
const EVERY = Math.max(1, Number(arg('every', 3)));
const MAX = Number(arg('max', 12));
const FROM = arg('from', '2026-09-01');
const TO = arg('to', '2026-12-15');
const DAY = 86400;

const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { cells: [] };
const write = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(saved)); };

const store = openCandleStore(undefined, { readOnly: true });
const daily = new Map();
const barsOf = (symbol) => {
  if (!daily.has(symbol)) {
    const kept = store.coverage().filter((r) => r.symbol === symbol && r.tf === '1D').sort((a, b) => b.bars - a.bars)[0];
    daily.set(symbol, kept ? store.read(symbol, '1D', kept.source) : null);
  }
  return daily.get(symbol);
};

// Rules that need no model, on the same cells: what the desk has to beat.
const sma = (b, i, n) => { let t = 0; for (let k = i - n + 1; k <= i; k++) t += b[k].close; return t / n; };
const emaAt = (b, i, n) => { let e = b[Math.max(0, i - 5 * n)].close; for (let k = Math.max(0, i - 5 * n) + 1; k <= i; k++) e += (b[k].close - e) * (2 / (n + 1)); return e; };
const BASELINES = {
  'Always buy': () => 1,
  'Close above its 50-day average': (b, i) => (b[i].close > sma(b, i, 50) ? 1 : -1),
  'MACD above zero (12, 26)': (b, i) => (emaAt(b, i, 12) > emaAt(b, i, 26) ? 1 : -1),
  'Up over the last 20 sessions': (b, i) => (b[i].close > b[i - 20].close ? 1 : -1),
  'Against the last 5 sessions': (b, i) => (b[i].close > b[i - 5].close ? -1 : 1),
};

if (!process.argv.includes('--summary')) {
  let asked = 0;
  outer: for (const symbol of SYMBOLS) {
    const bars = barsOf(symbol);
    if (!bars) { console.log(`no saved daily bars for ${symbol}`); continue; }
    const bench = benchmarkOf(symbol);
    const benchBars = bench ? barsOf(bench) : null;
    const dates = bars.map((b) => sessionDate(b.time));
    const grid = [];
    for (let i = 0; i < bars.length; i++) if (dates[i] >= FROM && dates[i] <= TO) grid.push(i);
    for (const i of grid.filter((_, k) => k % EVERY === 0)) {
      const id = `${symbol}|${dates[i]}|${DEPTH}`;
      if (saved.cells.some((c) => c.id === id)) continue;
      if (asked >= MAX) break outer;
      const asOf = bars[i].time + DAY; // the session's close: the decision is made then, on bars 0..i
      const known = bars.slice(0, i + 1);
      const knownBench = benchBars ? benchBars.filter((b) => b.time + DAY <= asOf) : null;
      const none = 'No archive for a past date: not given in this replay.';
      // The model is told the date it stands on: its own clock says today, and it would call the facts stale.
      const today = `Today is ${dates[i]}, just after the session's close: the facts below are current as of now.\n`;
      const price = priceFacts(symbol, '1D', known.slice(-220), null, asOf);
      const facts = async () => ({
        price: { ...price, text: today + price.text },
        quant: quantFacts(symbol, known.slice(-400), bench, knownBench?.slice(-400)),
        macro: none, calendar: none, headlines: none, social: none,
        record: 'A replay of a past date: the desk\'s record is not shown.',
      });
      const team = createTeam({ ask: askClaudeCode, facts, now: () => asOf * 1000, analysts: ANALYSTS.filter((a) => a.id === 'technical' || a.id === 'quant') });
      const t0 = Date.now();
      try {
        const d = await team({ symbol, tf: '1D', depth: DEPTH });
        saved.cells.push({ id, symbol, date: dates[i], depth: DEPTH, at: asOf, i, action: d.action, why: d.why, rating: decisionRating(d), plan: d.plan, research: d.research, thesis: d.thesis, rationale: d.rationale, reports: d.reports, cases: d.cases, failed: d.reports.some((r) => r.failed), ms: Date.now() - t0 });
        write();
        asked += 1;
        console.log(`${id}: ${decisionRating(d)} / ${d.action}${d.why ? ` (${d.why.slice(0, 90)})` : ''}  ${Math.round((Date.now() - t0) / 1000)}s`);
      } catch (err) {
        console.log(`${id}: failed: ${String(err?.message ?? err).slice(0, 200)}`);
        if (/limit|quota|rate/i.test(String(err?.message ?? err))) break outer; // the plan said stop: do not hammer it
      }
    }
  }
}

// ── Score ────────────────────────────────────────────────────────────────────
const pct = (v) => (v == null ? '   n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`);
const stat = (signed) => {
  const n = signed.length; if (!n) return 'none';
  const m = signed.reduce((a, x) => a + x, 0) / n;
  const sd = n > 1 ? Math.sqrt(signed.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : 0;
  return `n ${String(n).padStart(3)}, direction right ${Math.round((100 * signed.filter((x) => x > 0).length) / n)}%, mean ${pct(m)} its way${sd > 0 ? `, t ${((m / sd) * Math.sqrt(n)).toFixed(2)}` : ''}`;
};
for (const depth of [...new Set(saved.cells.map((c) => c.depth))]) {
  const cells = saved.cells.filter((c) => c.depth === depth && !c.failed);
  const rows = cells.map((c) => {
    const bench = benchmarkOf(c.symbol);
    return { ...c, outcome: settle(c.at, barsOf(c.symbol), bench ? barsOf(bench) : null, OBSERVATION_SESSIONS) };
  });
  const s = scoreboard(rows);
  console.log(`\n=== ${depth} desk, prices only: ${cells.length} cells (${[...new Set(cells.map((c) => c.symbol))].join(', ')}; ${cells.map((c) => c.date).sort()[0]} to ${cells.map((c) => c.date).sort().at(-1)}), ${s.settled} settled, ${OBSERVATION_SESSIONS} sessions each ===`);
  for (const r of s.byRating) console.log(`  ${r.rating.padEnd(12)} n ${String(r.n).padStart(3)}${r.hitRate != null ? `, direction right ${Math.round(r.hitRate * 100)}%` : ', no direction claimed'}, mean alpha ${pct(r.meanAlpha)}`);
  const settled = rows.filter((r) => r.outcome.state === 'settled');
  console.log(`  The desk's buy and sell ratings:      ${stat(settled.filter((r) => DIRECTION[r.rating]).map((r) => r.outcome.alpha * DIRECTION[r.rating]))}`);
  // The debate's verdict, before the trader and the risk team: more calls than the final rating, since the trader often waits.
  const verdict = (r) => DIRECTION[RATINGS.find((x) => x.toLowerCase() === String(r.research?.rating ?? '').toLowerCase())] ?? 0;
  console.log(`  The research manager's verdicts:        ${stat(settled.filter(verdict).map((r) => r.outcome.alpha * verdict(r)))}`);
  console.log(`  Plans that passed the gate (traded):  ${stat(settled.filter((r) => r.action !== 'WAIT').map((r) => r.outcome.alpha * (r.action === 'BUY' ? 1 : -1)))}`);
  console.log('  Rules that ask no model, on the same cells:');
  for (const [name, rule] of Object.entries(BASELINES)) console.log(`    ${name.padEnd(34)} ${stat(settled.map((r) => r.outcome.alpha * rule(barsOf(r.symbol), r.i)))}`);
  for (const symbol of new Set(settled.map((r) => r.symbol))) {
    const mine = settled.filter((r) => r.symbol === symbol);
    console.log(`  ${symbol}: desk ${stat(mine.filter((r) => DIRECTION[r.rating]).map((r) => r.outcome.alpha * DIRECTION[r.rating]))}; always buy ${stat(mine.map((r) => r.outcome.alpha))}`);
  }
}
if (!saved.cells.length) console.log('nothing replayed yet');
store.close?.();
process.exit(0);
