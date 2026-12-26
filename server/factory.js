#!/usr/bin/env node
// ── Strategy factory ─────────────────────────────────────────────────────────
// Every setup the app has, on every instrument and timeframe with saved bars,
// each way: backtested once with the app's own backtest and costs, judged by a
// fixed "court", and kept in a pipeline on this machine. A cell that passes is a
// candidate, not a strategy: so many cells are tried that some pass by luck, so
// what counts is its forward record, the trades after the day it was tested,
// recomputed on each run from the bars saved since. No model is asked anything.
//
//   node server/factory.js [--minutes 10] [--quiet]     (npm run factory)
//
// The idea is the "quant floor" people build on agent frameworks (research,
// engineer, backtest court, forward test, edge decay); here the grinding is
// code and an agent only reads the result (hermes/skills/fxorbit-factory).

import path from 'node:path';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CACHE_DIR } from './history.js';
import { openCandleStore } from './candleStore.js';
import { SETUPS } from '../src/utils/riskReward.js';
import { savedVolCurve } from './vol.js';

export const FACTORY_FILE = path.join(process.env.FXORBIT_LOCAL_DIR || path.dirname(CACHE_DIR), 'factory.json');
export const TFS = ['1H', '4H', '1D'];
export const DIRECTIONS = ['both', 'long', 'short'];
export const MIN_BARS = 1500;
// The court's bar, the one the studies in rules.js use for "supported".
export const COURT = { minTrades: 60, minT: 2.5, minWindows: 4 };
// Forward trades before a candidate's forward record says anything.
export const FORWARD_MIN = 10;
// The share of no-edge cells that reach t >= 2.5 by luck (one-sided normal tail).
const LUCK = 0.0062;

// The app's own backtest and instrument list. Those modules import each other
// without the .js extension (Vite resolves that, node does not), so they load
// through a resolve hook, once, when first needed.
let appModules = null;
export function loadApp() {
  appModules ??= (async () => {
    const { registerHooks } = await import('node:module');
    registerHooks?.({
      resolve(specifier, context, next) {
        try { return next(specifier, context); } catch (err) {
          if (err.code === 'ERR_MODULE_NOT_FOUND' && /^\.{1,2}\//.test(specifier)) return next(`${specifier}.js`, context);
          throw err;
        }
      },
    });
    const [bt, costs, settings, rules] = await Promise.all([import('../src/data/backtest.js'), import('../src/data/costs.js'), import('../src/data/settings.js'), import('../src/data/rules.js')]);
    (await import('../src/data/volCurve.js')).setVolCurve(savedVolCurve()); // the Friday trade's VIX figures, as the bridge last saved them
    return { backtestStrategy: bt.backtestStrategy, swapCost: costs.swapCost, swapKnown: costs.swapKnown, defs: settings.UNIVERSE, measuredMoveRead: rules.measuredMoveRead };
  })();
  return appModules;
}

// One book on one series, with the instrument's costs as the Strategies page charges them.
export function runCell({ backtestStrategy, swapCost }, def, bars, { symbol, tf, setup, rr = null, direction = 'both', trail = false, adxFilter = false, holdWeekend = false }) {
  const book = {
    id: 'cell', title: `${symbol} ${tf} ${setup}`, pair: symbol, timeframes: [tf], setup, rr: Number(rr) || null,
    directions: direction === 'long' ? ['bull'] : direction === 'short' ? ['bear'] : [], chandelier: !!trail, adxFilter: !!adxFilter, holdWeekend: !!holdWeekend,
  };
  const { trades, ...stats } = backtestStrategy(book, bars, appCosts({ swapCost }, def));
  return { book, trades, stats };
}

// An instrument's costs as the Strategies page charges them.
export function appCosts({ swapCost }, def) {
  const spread = def.spread * def.pip;
  return {
    spread, minRisk: Math.max(3, 2 * def.spread) * def.pip, slippage: spread / 2, closesWeekend: !def.alwaysOpen,
    swap: (side, price, from, to) => swapCost(def, side, price, from, to),
  };
}

export const tStat = (s) => (s?.sdR > 0 && s.count > 1 ? (s.avgR / s.sdR) * Math.sqrt(s.count) : 0);

// → { verdict: 'candidate' | 'rejected', why, t }
export function court(s) {
  const t = +tStat(s).toFixed(2);
  const no = (why) => ({ verdict: 'rejected', why, t });
  if (!(s?.count >= COURT.minTrades)) return no(`${s?.count ?? 0} trades (${COURT.minTrades} needed)`);
  if (!(s.avgR > 0)) return no('loses after costs');
  if (t < COURT.minT) return no(`t ${t} (${COURT.minT} needed)`);
  if (!(s.inSample?.avgR > 0) || !(s.outOfSample?.avgR > 0)) return no('not positive in both the older and the newer part');
  const up = (s.windows ?? []).filter((w) => w.avgR > 0).length;
  if (up < COURT.minWindows) return no(`positive in ${up} of ${(s.windows ?? []).length} periods (${COURT.minWindows} needed)`);
  if (!s.passed) return no(s.reason || 'fails the app\'s gate');
  return { verdict: 'candidate', why: null, t };
}

// No cell on an instrument whose overnight financing the app cannot price is a
// candidate: its result leaves the carry out (costs.swapKnown).
const NO_SWAP = 'overnight financing not modelled for this instrument';
const unpriced = (fns, def) => fns.swapKnown?.(def) === false;

// A candidate's state from its trades since it was tested: 'forward' (too few
// to say), then alive, soft (under half the backtest's R a trade), decaying
// (losing), dead (lost more than the backtest's worst drawdown).
export function decay(backtest, fwd) {
  if (!fwd || fwd.n < FORWARD_MIN) return 'forward';
  if (fwd.sumR <= -Math.abs(backtest.dd || Infinity)) return 'dead';
  if (fwd.avgR <= 0) return 'decaying';
  return fwd.avgR < backtest.avgR / 2 ? 'soft' : 'alive';
}

// Every cell there are saved bars for, the app's instruments in their own order.
export function cellList(coverage, defs) {
  const out = [];
  for (const def of defs) {
    for (const tf of TFS) {
      const kept = coverage.filter((r) => r.symbol === def.symbol && r.tf === tf).sort((a, b) => b.bars - a.bars)[0];
      if (!kept || kept.bars < MIN_BARS) continue;
      for (const setup of SETUPS) for (const direction of DIRECTIONS) out.push({ id: `${def.symbol}|${tf}|${setup}|${direction}`, symbol: def.symbol, tf, setup, direction, source: kept.source });
    }
  }
  return out;
}

export function loadFactory(file = FACTORY_FILE) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { cells: {} }; }
}

// What the page, the MCP tool and the agent read.
export function summary(state, total = null) {
  const all = Object.entries(state.cells ?? {}).map(([id, c]) => ({ id, ...c }));
  // A setup that trades one way gives "both" the result of that way: one try, not two.
  const same = (a, b) => b && a.n > 0 && a.n === b.n && a.avgR === b.avgR;
  const once = all.filter((c) => !(c.id.endsWith('|both') && ['long', 'short'].some((d) => same(c, state.cells[c.id.replace(/both$/, d)]))));
  const judged = once.filter((c) => c.n >= COURT.minTrades && c.why !== NO_SWAP).length;
  return {
    updatedAt: state.updatedAt ?? null, cells: total ?? state.total ?? null, tested: all.length,
    rejected: all.filter((c) => c.verdict === 'rejected').length,
    court: `${COURT.minTrades}+ trades, t ${COURT.minT}+, positive in both halves and in ${COURT.minWindows} of 5 periods, after costs`,
    byLuck: +(judged * LUCK).toFixed(1),
    candidates: once.filter((c) => c.verdict === 'candidate').sort((a, b) => b.t - a.t),
  };
}

// One run: refresh every candidate's forward record, then test untested cells
// until the minutes are used. Saved as it goes, so a stopped run loses little.
export async function scan({ minutes = 10, file = FACTORY_FILE, now = () => Date.now(), app = loadApp, candles = () => openCandleStore(undefined, { readOnly: true }), log = () => {} } = {}) {
  const started = now();
  const state = loadFactory(file);
  state.cells ??= {};
  const { defs, ...fns } = await app();
  const h = candles();
  const save = () => {
    state.updatedAt = now();
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(state));
    renameSync(`${file}.tmp`, file);
  };
  const news = [];
  try {
    const list = cellList(h.coverage(), defs);
    state.total = list.length;
    let held = null; // one series in memory at a time
    const barsOf = (c) => {
      if (held?.key !== `${c.symbol}|${c.tf}`) held = { key: `${c.symbol}|${c.tf}`, bars: h.read(c.symbol, c.tf, c.source) };
      return held.bars;
    };
    const defOf = (c) => defs.find((d) => d.symbol === c.symbol);
    const run = (c) => runCell(fns, defOf(c), barsOf(c), c);

    // Cells judged before the financing rule existed: marked, so they are not counted as tries.
    for (const c of list) {
      const rec = state.cells[c.id];
      if (!rec || rec.why === NO_SWAP || !unpriced(fns, defOf(c))) continue;
      if (rec.verdict === 'candidate') news.push(`${c.id}: no longer a candidate (${NO_SWAP})`);
      Object.assign(rec, { verdict: 'rejected', why: NO_SWAP, status: undefined, fwd: undefined });
    }

    for (const c of list.filter((x) => state.cells[x.id]?.verdict === 'candidate')) {
      const rec = state.cells[c.id];
      const since = run(c).trades.filter((t) => t.time * 1000 > rec.at);
      const sumR = since.reduce((a, t) => a + t.R, 0);
      rec.fwd = { n: since.length, avgR: since.length ? +(sumR / since.length).toFixed(3) : null, sumR: +sumR.toFixed(2), at: now() };
      const status = decay(rec, rec.fwd);
      if (status !== rec.status) news.push(`${c.id}: ${rec.status ?? 'forward'} -> ${status} (${rec.fwd.n} forward trades, ${rec.fwd.sumR}R)`);
      rec.status = status;
    }

    let done = 0;
    for (const c of list) {
      if (state.cells[c.id]) continue;
      if (now() - started > minutes * 60_000) break;
      let rec;
      try {
        const { stats } = run(c);
        let v = court(stats);
        if (unpriced(fns, defOf(c))) v = { ...v, verdict: 'rejected', why: NO_SWAP };
        rec = { at: now(), n: stats.count ?? 0, avgR: stats.avgR ?? null, t: v.t, pf: stats.profitFactor ?? null, dd: stats.maxDrawdownR ?? null, win: stats.winRate != null ? +stats.winRate.toFixed(3) : null, verdict: v.verdict, why: v.why };
        if (v.verdict === 'candidate') { rec.status = 'forward'; news.push(`new candidate ${c.id}: ${rec.n} trades, ${rec.avgR}R a trade, t ${rec.t}`); }
      } catch (err) {
        rec = { at: now(), n: 0, avgR: null, t: 0, verdict: 'rejected', why: `error: ${String(err?.message ?? err).slice(0, 120)}` };
      }
      state.cells[c.id] = rec;
      if (++done % 20 === 0) { save(); log(`${Object.keys(state.cells).length} of ${list.length} cells`); }
    }
    save();
    return { news, ...summary(state) };
  } finally {
    h.close?.();
  }
}

async function main() {
  const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : dflt; };
  const quiet = process.argv.includes('--quiet');
  const r = await scan({ minutes: arg('--minutes', 10), log: quiet ? () => {} : (m) => console.error(`[factory] ${m}`) });
  // --quiet: only what changed (a scheduled job stays silent otherwise).
  if (quiet) { if (r.news.length) console.log(r.news.join('\n')); return; }
  console.log(`${r.tested} of ${r.cells} cells tested, ${r.candidates.length} candidates (about ${r.byLuck} would pass the t test by luck).`);
  for (const c of r.candidates) console.log(`  ${c.id}  n ${c.n}  ${c.avgR}R  t ${c.t}  PF ${c.pf}  forward ${c.fwd?.n ?? 0} trades ${c.fwd?.sumR ?? 0}R  ${c.status}`);
  for (const n of r.news) console.log(`  * ${n}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main();
