// ── Backtesting ──────────────────────────────────────────────────────────────
// Replays a book's rule (rules.js) over past bars with live trading's costs and
// filters, the pass gate, the Monte Carlo drawdown and the forward-test verdict.

import { bookSetup, isReversalBook, strategyRewardRisk } from '../utils/riskReward';
import {
  EMA_SLOW, REVERSAL_LOOKBACK, STRATEGY_DEFAULT_RR, atrAt, chandelierSeries, entrySeries, inSessions, reversalAt, sessionKey, setupExit, trendEntry,
} from './rules';

// Pass thresholds. Common practice, not a standard: at least ~30 trades before
// a result means anything, and a profit factor comfortably above 1 (a PF of
// 1.01 is noise). Both are settings (backtestMinTrades, backtestMinProfitFactor).
export const MIN_BACKTEST_TRADES = 30;
export const MIN_BACKTEST_PF = 1.2;
// Share of the history held back: the rule must also make money on the most
// recent 30% of bars, not just on the history as a whole.
export const OUT_OF_SAMPLE = 0.3;
// Rolling-window consistency: the history is cut into WALK_WINDOWS consecutive
// periods and the rule must make money in at least MIN_POSITIVE_WINDOWS of them
// (a setting). The rules have no fitted parameters, so this is a stability
// check across market regimes, not walk-forward optimisation.
export const WALK_WINDOWS = 5;
export const MIN_POSITIVE_WINDOWS = 3;
// Bumped when the gate gets stricter: a pass recorded by an older gate no
// longer arms a book, which then shows "Needs backtest" until it is re-run.
// 2 = rolling windows (and long history where the bridge has it);
// 3 = swap, real spreads and the news pause (and sdR for the forward test).
// 4: slippage, gap entries, weekend-only closes, swap to the exit bar's close.
export const BACKTEST_VERSION = 4;
// Forward test: once an armed book has FORWARD_MIN_TRADES live paper trades,
// their average R is compared with what its backtest promised. More than
// FORWARD_Z standard errors below it, and the book is disarmed — the live
// market is not paying what the history did.
export const FORWARD_MIN_TRADES = 20;
export const FORWARD_Z = -2;
// Kill line (a system-building course, YouTube gJLKVsIqiTE): a book whose live
// drawdown is deeper than KILL_DD times the worst its backtest saw is out,
// however few trades it has. "Worst" is the larger of the backtest's own
// drawdown and the 95th-percentile drawdown of its trades reshuffled, so a
// history that happened to come in a kind order does not set the line too tight.
// Half-way to the line the book is on watch.
export const KILL_DD = 2;

// rs: the book's live results in R since its backtest, oldest first. Pure, for the page too.
export function forwardVerdict(backtest, rs) {
  const n = rs.length;
  const avgR = n ? rs.reduce((a, r) => a + r, 0) / n : 0;
  let total = 0;
  let peak = 0;
  let drawdownR = 0;
  for (const r of rs) {
    total += r;
    peak = Math.max(peak, total);
    drawdownR = Math.max(drawdownR, peak - total);
  }
  const killR = KILL_DD * Math.max(Number(backtest?.maxDrawdownR) || 0, Number(backtest?.monteCarlo?.p95DrawdownR) || 0);
  const base = {
    n, avgR: +avgR.toFixed(3), expectedR: backtest?.avgR ?? null,
    drawdownR: +drawdownR.toFixed(2), killR: killR > 0 ? +killR.toFixed(2) : null, watch: killR > 0 && drawdownR > killR / 2,
  };
  if (killR > 0 && drawdownR > killR) return { ...base, status: 'killed', z: null };
  if (n < FORWARD_MIN_TRADES || !(backtest?.sdR > 0) || backtest?.avgR == null) return { ...base, status: 'collecting', z: null };
  // Two-sample error: the backtest average is itself an estimate from its
  // `count` trades. Treating it as exact made z = -2 fire about 6% of the time
  // on a book that was fine. Older stored backtests without count keep the
  // one-sample form.
  const btShare = Number(backtest.count) > 1 ? 1 / Number(backtest.count) : 0;
  const z = (avgR - backtest.avgR) / (backtest.sdR * Math.sqrt(1 / n + btShare));
  return { ...base, z: +z.toFixed(2), status: z < FORWARD_Z ? 'below' : 'in-line' };
}

// Deterministic RNG (mulberry32), so a reshuffle gives the same answer twice.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The backtest's max drawdown is one ordering of its trades. Reshuffling them
// shows how deep it could have gone by bad luck alone: the 95th-percentile
// drawdown across `runs` orderings. Fewer than ~200 trades make the tail
// unreliable, which `reliable` says.
export function monteCarloDrawdown(trades, { runs = 1000, seed = 7 } = {}) {
  const rs = trades.map((t) => t.R);
  if (rs.length < 2) return { p95DrawdownR: 0, runs: 0, reliable: false };
  const rand = seededRandom(seed);
  const dds = [];
  for (let n = 0; n < runs; n++) {
    const order = rs.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    let total = 0;
    let peak = 0;
    let dd = 0;
    for (const r of order) { total += r; peak = Math.max(peak, total); dd = Math.max(dd, peak - total); }
    dds.push(dd);
  }
  dds.sort((a, b) => a - b);
  return { p95DrawdownR: +dds[Math.floor(0.95 * (dds.length - 1))].toFixed(2), runs, reliable: rs.length >= 200 };
}

// The book's stored backtest passed for the rule it trades now. Not so for a
// legacy book whose setup was re-read from its text, or a filter toggled
// without a rerun: such a book stays armed but must not trade.
export const backtestCovers = (book) => !!book?.backtest?.passed
  && (book.backtest.version ?? 1) >= BACKTEST_VERSION
  && (!book.backtest.setup || book.backtest.setup === bookSetup(book))
  && !!book.backtest.adxFilter === !!book.adxFilter
  && !!book.backtest.chandelier === !!book.chandelier
  && !!book.backtest.holdWeekend === !!book.holdWeekend
  && (book.backtest.sessions ?? '') === sessionKey(book);

// ── Strategy backtest ────────────────────────────────────────────────────────
// Replays a book's own entry rule over past bars of its timeframe with the stop
// and target math checkStrategies trades live: a reversal book enters on each
// sweep / RSI-exhaustion print with the stop beyond the extreme, a trend book on
// each closed-bar EMA 9/21 cross with a 1.4×ATR stop; the target is the book's
// R:R (2.5 by default). Like the live engine there is no time stop unless
// maxBars is given, so a trade still open when the data ends is left out rather
// than guessed. `spread` (price units) is charged on every trade, `minRisk` is
// the live stop floor (3 pips or two spreads), `slippage` is charged on the
// entry and on exits at market. Whether a book passes is backtestStats':
// enough trades, profit factor, the recent 30% positive, and enough of the
// rolling windows positive.
// `swap(side, price, fromSec, toSec)` returns the overnight financing for a
// holding in price units (signed), or null when it is not modelled; a bar with
// a `spread` (the feed's own ask − bid) is charged that when it is wider than
// the configured `spread`, so rollover and news spikes cost what they did.
// `news`: { events: [{ time, currency }], currencies, minutes } — high-impact
// releases from the archive; no entry within `minutes` of one on the pair's
// currencies, as live trading pauses. Only bars after the first archived event
// are covered; the result says how many trades that was.
export function backtestStrategy(book, candles, {
  spread = 0, minRisk = 0, rr: rrIn = null, maxBars = Infinity, closesWeekend = false, criteria = {}, swap = null, news = null,
  slippage = 0, riskScale = 1, maxCostShare = Infinity, stopOnClose = false,
} = {}) {
  const closed = (candles ?? []).slice(0, -1); // the last bar is still forming
  // The bar spacing, and what counts as the market shutting (a weekend): live
  // trading closes FX/index/stock positions at the Friday close
  // (closeWeekendPositions), so the backtest closes them at the last bar before
  // such a gap instead of carrying them through it.
  let step = Infinity;
  for (let k = 1; k < Math.min(closed.length, 60); k++) step = Math.min(step, closed[k].time - closed[k - 1].time);
  const shutGap = Math.max(1.5 * step, 6 * 3600);
  // A weekend is a shut that wraps the week (Friday into Sunday or Monday), the
  // only closure live trading closes positions for: a stock's overnight gap or
  // a midweek holiday is held through, as it is live.
  const weekendGap = (a, b) => b - a > shutGap
    && (new Date(b * 1000).getUTCDay() < new Date(a * 1000).getUTCDay() || b - a >= 2 * 86400);
  const reversal = isReversalBook(book);
  // A book that holds through the weekend is not closed on Friday: Monday's
  // open is its next price, and a stop it gapped past fills at that open.
  const fridayClose = closesWeekend && !book?.holdWeekend;
  const rr = rrIn ?? strategyRewardRisk(book) ?? STRATEGY_DEFAULT_RR;
  const dirs = book?.directions ?? [];
  const wantLong = !dirs.length || dirs.includes('bull');
  const wantShort = !dirs.length || dirs.includes('bear');
  const series = reversal ? null : entrySeries(book, closed);
  const pause = news?.minutes > 0 && news.events?.length
    ? news.events.filter((e) => (news.currencies ?? []).includes(String(e.currency ?? '').toUpperCase())).map((e) => e.time).sort((a, b) => a - b)
    : null;
  const newsFrom = pause?.length ? Math.min(...news.events.map((e) => e.time)) : null;
  let newsSkipped = 0;
  const nearRelease = (t) => {
    if (!pause?.length) return false;
    const w = news.minutes * 60;
    let lo = 0;
    let hi = pause.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pause[m] < t - w) lo = m + 1; else hi = m; }
    return lo < pause.length && pause[lo] <= t + w;
  };
  const trail = book?.chandelier ? chandelierSeries(closed) : null;
  // A setup with its own exit (rules.SETUP_EXITS) leaves at that bar's close and has no target.
  const ruleExit = reversal ? null : setupExit(book);
  const trades = [];
  let busyUntil = -1;
  for (let i = EMA_SLOW; i < closed.length - 1; i++) {
    if (i <= busyUntil) continue;
    const atr = atrAt(closed, i);
    if (!(atr > 0)) continue;
    // Entry is at this bar's close. When the market shut right after it (the
    // Friday close), live trading only sees the closed bar when the next one
    // opens, and fills at that open, after the gap.
    const shutAfter = closed[i + 1].time - closed[i].time > shutGap;
    const entry = shutAfter ? closed[i + 1].open : closed[i].close;
    let side = null;
    let risk = 0;
    let kind = 'cross';
    let tradeRr = rr; // a signal that names its own target carries its own multiple
    let flatAt = null; // a day trade's flat-by time (unix seconds), from the signal
    if (reversal) {
      const r = reversalAt(closed, i);
      if (!r) continue;
      side = r.side === 'LONG' ? 'BUY' : 'SELL';
      const beyond = r.side === 'SHORT' ? r.extreme - entry : entry - r.extreme;
      risk = Math.max((beyond + 0.25 * atr) * riskScale, 0.5 * atr * riskScale, minRisk);
      kind = r.kind;
    } else {
      const e = trendEntry(book, closed, i, series);
      if (!e) continue;
      side = e.side;
      // riskScale: a parameter sweep's stop-distance multiple (1 = the book's rule).
      risk = Math.max(e.risk * riskScale, minRisk);
      kind = e.kind;
      if (e.rr) tradeRr = (e.rr * e.risk) / risk; // the target stays where the rule put it
      flatAt = e.flatAt ?? null;
    }
    if (!side || (side === 'BUY' && !wantLong) || (side === 'SELL' && !wantShort)) continue;
    // The signal desk's cost limit (rules.READ.maxCostShare): not taken live, so not counted.
    if ((Math.max(spread, Number(closed[i].spread) || 0) + 2 * slippage) / risk > maxCostShare) continue;
    // Entry is at this bar's close, the next bar's open time.
    if (!inSessions(book, closed[i + 1].time)) continue;
    if (nearRelease(closed[i + 1].time)) { newsSkipped += 1; continue; }
    const dir = side === 'BUY' ? 1 : -1;
    let sl = entry - dir * risk;
    // A trailing book has no fixed target: the Chandelier stop takes it out.
    const tp = trail || ruleExit ? dir * Infinity : entry + dir * risk * tradeRr;
    const last = Number.isFinite(maxBars) ? i + maxBars : closed.length - 1;
    let R = null;
    let exit = last;
    let weekend = false;
    let ruled = false;
    let timed = false;
    for (let j = i + 1; j <= Math.min(last, closed.length - 1); j++) {
      const c = closed[j];
      // stopOnClose (a study option, not traded live): the stop counts only when a
      // bar closes beyond it and fills at that close, so a wick through it is
      // survived and a loss can be larger than 1R. The target, a resting order, is first.
      if (stopOnClose) {
        if (dir > 0 ? c.high >= tp : c.low <= tp) { R = tradeRr; exit = j; break; }
        if (dir > 0 ? c.close <= sl : c.close >= sl) { R = ((c.close - entry) * dir) / risk; exit = j; break; }
      }
      // The stop is assumed first when one bar reaches both, as live.
      if (!stopOnClose && (dir > 0 ? c.low <= sl : c.high >= sl)) {
        const fill = dir > 0 ? Math.min(c.open, sl) : Math.max(c.open, sl); // a gap fills past the stop
        R = ((fill - entry) * dir) / risk;
        exit = j;
        break;
      }
      if (dir > 0 ? c.high >= tp : c.low <= tp) { R = tradeRr; exit = j; break; }
      if (ruleExit?.(closed, j)) { R = ((c.close - entry) * dir) / risk; exit = j; ruled = true; break; }
      // Flat-by: out at the close of the last bar that closes by then (or the last one before the market shuts).
      if (flatAt && (c.time + 2 * step > flatAt || (j + 1 < closed.length && closed[j + 1].time > flatAt))) { R = ((c.close - entry) * dir) / risk; exit = j; timed = true; break; }
      if (fridayClose && j + 1 < closed.length && weekendGap(c.time, closed[j + 1].time)) {
        R = ((c.close - entry) * dir) / risk;
        exit = j;
        weekend = true;
        break;
      }
      // Trail after the bar closes, only ever tighter — the next bar sees it.
      const ce = trail?.[j];
      if (ce) sl = dir > 0 ? Math.max(sl, ce.long) : Math.min(sl, ce.short);
    }
    if (R == null) {
      if (!Number.isFinite(maxBars) || last > closed.length - 1) break; // unresolved: unknown, not a loss
      R = ((closed[last].close - entry) * dir) / risk;
    }
    const stopped = exit < last;
    const outcome = weekend ? 'weekend' : ruled ? 'rule' : timed && R < tradeRr ? 'time' : !trail && !ruleExit && R >= tradeRr ? 'tp' : trail && stopped && R >= 0 ? 'trail' : R < 0 && stopped ? 'sl' : 'time';
    // Slippage (price units) on the entry and on any exit at market: a stop,
    // a trailing stop, the weekend close or the time stop. A target is a limit.
    const slipped = slippage * (outcome === 'tp' ? 1 : 2);
    const paid = Math.max(spread, Number(closed[i].spread) || 0) + slipped;
    // Held from the entry (this bar's close, the next bar's open) to the close
    // of the exit bar, as live counts rollovers up to the close time.
    const exitAt = closed[exit].time + (Number.isFinite(step) ? step : 0);
    const fin = swap ? swap(side, entry, closed[i + 1].time, exitAt) : null;
    trades.push({
      time: closed[i].time, exitTime: closed[exit].time, side, kind, outcome, entry, risk,
      R: +(R - paid / risk + (fin ?? 0) / risk).toFixed(3),
      costR: +(paid / risk).toFixed(3),
      swapR: fin == null ? null : +(fin / risk).toFixed(3),
    });
    busyUntil = exit;
  }
  // Held-out check: the trades opened in the last OUT_OF_SAMPLE of the bars.
  const splitTime = closed.length ? closed[Math.floor(closed.length * (1 - OUT_OF_SAMPLE))]?.time ?? Infinity : Infinity;
  const summary = ({ trades: _t, passed: _p, reason: _r, ...rest }) => rest;
  const inSample = backtestStats(trades.filter((t) => t.time < splitTime));
  const outOfSample = backtestStats(trades.filter((t) => t.time >= splitTime));
  const windows = windowStats(trades, closed);
  const all = backtestStats(trades, { ...criteria, outOfSample, windows });
  return {
    version: BACKTEST_VERSION,
    setup: bookSetup(book),
    adxFilter: !reversal && !!book?.adxFilter,
    chandelier: !!book?.chandelier,
    holdWeekend: !!book?.holdWeekend,
    sessions: sessionKey(book),
    swapModelled: trades.some((t) => t.swapR != null),
    newsPause: newsFrom == null ? null : { from: newsFrom, skipped: newsSkipped, covered: trades.filter((t) => t.time >= newsFrom).length },
    avgSwapR: trades.length ? +(trades.reduce((a, t) => a + (t.swapR ?? 0), 0) / trades.length).toFixed(3) : 0,
    avgCostR: trades.length ? +(trades.reduce((a, t) => a + t.costR, 0) / trades.length).toFixed(3) : 0,
    slippage,
    rr,
    bars: closed.length,
    ...all,
    inSample: summary(inSample),
    outOfSample: summary(outOfSample),
    windows,
    monteCarlo: monteCarloDrawdown(trades),
  };
}

// The trades of each of WALK_WINDOWS equal stretches of bars: { from, to,
// count, avgR }. A stretch with no trades made no money.
export function windowStats(trades, bars, k = WALK_WINDOWS) {
  if (!bars.length) return [];
  const edge = (w) => (w >= k ? Infinity : bars[Math.floor((w * bars.length) / k)].time);
  return Array.from({ length: k }, (_, w) => {
    const inWin = trades.filter((t) => t.time >= edge(w) && t.time < edge(w + 1));
    const sum = inWin.reduce((a, t) => a + t.R, 0);
    return { from: edge(w), to: w + 1 < k ? edge(w + 1) : bars[bars.length - 1].time, count: inWin.length, avgR: inWin.length ? +(sum / inWin.length).toFixed(3) : 0 };
  });
}

export function backtestStats(trades, {
  minTrades = MIN_BACKTEST_TRADES, minProfitFactor = MIN_BACKTEST_PF, outOfSample = null,
  windows = null, minPositiveWindows = MIN_POSITIVE_WINDOWS,
} = {}) {
  let totalR = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  let gain = 0;
  let loss = 0;
  for (const t of trades) {
    totalR += t.R;
    peak = Math.max(peak, totalR);
    maxDrawdownR = Math.max(maxDrawdownR, peak - totalR);
    if (t.R > 0) gain += t.R; else loss -= t.R;
  }
  const count = trades.length;
  const wins = trades.filter((t) => t.R > 0).length;
  const avgR = count ? totalR / count : 0;
  const profitFactor = loss > 0 ? +(gain / loss).toFixed(2) : gain > 0 ? 99 : 0;
  // Win rate needed to break even at the R the wins and losses actually made:
  // a 2.5R book breaks even near 29%, so its win rate is judged against that.
  const avgWinR = wins ? gain / wins : 0;
  const avgLossR = count - wins ? loss / (count - wins) : 0;
  const breakevenWinRate = avgWinR + avgLossR > 0 ? avgLossR / (avgWinR + avgLossR) : null;
  let reason = null;
  if (count < minTrades) reason = `only ${count} trade${count === 1 ? '' : 's'} in the history — needs ${minTrades}`;
  else if (avgR <= 0) reason = avgR < -0.005 ? `loses ${Math.abs(avgR).toFixed(2)}R per trade` : 'breaks even at best — no edge after costs';
  else if (profitFactor < minProfitFactor) reason = `profit factor ${profitFactor} is below ${minProfitFactor}`;
  else if (outOfSample && outOfSample.avgR <= 0) {
    reason = `made money on the older bars but ${outOfSample.count ? `lost ${Math.abs(outOfSample.avgR).toFixed(2)}R per trade` : 'took no trades'} on the most recent ${Math.round(OUT_OF_SAMPLE * 100)}%`;
  } else if (windows?.length && windows.filter((w) => w.avgR > 0).length < Math.min(minPositiveWindows, windows.length)) {
    reason = `made money in only ${windows.filter((w) => w.avgR > 0).length} of ${windows.length} periods — needs ${Math.min(minPositiveWindows, windows.length)}`;
  }
  return {
    trades,
    count,
    wins,
    winRate: count ? wins / count : 0,
    breakevenWinRate: breakevenWinRate == null ? null : +breakevenWinRate.toFixed(3),
    avgWinR: +avgWinR.toFixed(2),
    avgLossR: +avgLossR.toFixed(2),
    avgR: +avgR.toFixed(3),
    // Spread of single-trade results: what a forward test compares against.
    sdR: count > 1 ? +Math.sqrt(trades.reduce((a, t) => a + (t.R - avgR) ** 2, 0) / (count - 1)).toFixed(3) : null,
    totalR: +totalR.toFixed(2),
    profitFactor,
    maxDrawdownR: +maxDrawdownR.toFixed(2),
    passed: reason == null,
    reason,
  };
}

// ── Reversal backtest ────────────────────────────────────────────────────────
// Replays every reversal on CLOSED bars the way the engine trades it: entry at
// the reversal bar's close, stop beyond the swept extreme (+0.25 ATR, at least
// 0.5 ATR), target at `rr` times the stop, closed at market after `maxBars`.
// Pessimistic by construction — a bar that touches both levels is a loss — and
// one position at a time, like an armed book. Trades whose window runs past the
// data are left out rather than guessed. The detector's thresholds are NOT
// tuned against this: fitting them to a few hundred bars would fit noise.
export function backtestReversals(candles, { rr = 2.5, maxBars = 16, lookback = REVERSAL_LOOKBACK } = {}) {
  const closed = (candles ?? []).slice(0, -1); // the last bar is still forming
  const trades = [];
  let busyUntil = -1;
  for (let i = 0; i < closed.length - 1; i++) {
    if (i <= busyUntil) continue;
    const r = reversalAt(closed, i, lookback);
    const atr = r ? atrAt(closed, i) : null;
    if (!r || !(atr > 0)) continue;
    const dir = r.side === 'LONG' ? 1 : -1;
    const entry = closed[i].close;
    const beyond = r.side === 'SHORT' ? r.extreme - entry : entry - r.extreme;
    const risk = Math.max(beyond + 0.25 * atr, 0.5 * atr);
    const sl = entry - dir * risk;
    const tp = entry + dir * risk * rr;
    const last = i + maxBars;
    let R = null;
    let exit = last;
    for (let j = i + 1; j <= Math.min(last, closed.length - 1); j++) {
      const c = closed[j];
      if (dir > 0 ? c.low <= sl : c.high >= sl) { R = -1; exit = j; break; }
      if (dir > 0 ? c.high >= tp : c.low <= tp) { R = rr; exit = j; break; }
    }
    if (R == null) {
      if (last > closed.length - 1) break; // window not over yet — unknown, not a loss
      R = ((closed[last].close - entry) * dir) / risk;
    }
    trades.push({ time: r.time, side: r.side, kind: r.kind, R, outcome: R === rr ? 'tp' : R === -1 ? 'sl' : 'time' });
    busyUntil = exit;
  }
  const totalR = trades.reduce((a, t) => a + t.R, 0);
  const wins = trades.filter((t) => t.R > 0).length;
  return {
    trades,
    count: trades.length,
    wins,
    winRate: trades.length ? wins / trades.length : 0,
    avgR: trades.length ? totalR / trades.length : 0,
    totalR,
    rr,
    maxBars,
  };
}

// ── Parameter sweep ──────────────────────────────────────────────────────────
// The book's rule over a grid of reward:risk and stop-distance multiples. A
// plateau of good cells around the book's own setting is evidence; one bright
// cell among dull ones is what overfitting looks like. Every cell is a trial
// (stats.deflatedSharpe). The sweep never changes or arms the book.
export const SWEEP_RR = [1, 1.5, 2, 2.5, 3, 4];
export const SWEEP_STOP = [0.75, 1, 1.25, 1.5, 2];

export function sweepStrategy(book, candles, opts = {}, { rrs = SWEEP_RR, stops = SWEEP_STOP } = {}) {
  const cells = [];
  for (const stop of stops) {
    for (const rr of rrs) {
      const r = backtestStrategy(book, candles, { ...opts, rr, riskScale: stop });
      cells.push({ rr, stop, count: r.count, avgR: r.avgR, profitFactor: r.profitFactor, passed: r.passed });
    }
  }
  return { rrs, stops, cells, trials: cells.length };
}
