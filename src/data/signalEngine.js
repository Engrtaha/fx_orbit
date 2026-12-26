// ── FxOrbit signal engine ────────────────────────────────────────────────────
// Turns the closed bars of ONE instrument and timeframe into a signal.
// The rules propose (deskBook): a picked strategy's own setup; else the rule
// the 2026-12-23 study supports for this instrument and timeframe
// (rules.PLAYBOOK); else the desk's read (rules.readAt), which the study found
// no edge in and the page says so. Stops are a multiple of that timeframe's ATR, and a trade whose costs
// are too large a share of its risk is refused. A configured model can only
// veto the proposal; it never picks the side or the levels, so what is traded
// is what the backtest measured (signalRecord). After a close the next read
// waits for a new bar, and two stops in a row end the day for that instrument.
// What this replaced, and what the journal showed: rules.js, at READ.

import {
  engine, tfPeriodMs, latestReversal, reversalLabel, symbolMarketClosed, atrAt, readAt, readSeries, readReasons, READ, backtestStrategy,
} from './marketEngine';
import { loadSettings, isTradingPaused } from './settings';
import { parseJsonLoose, aiReady, aiErrorText, aiChat, isClaude } from '../utils/ai';
import { notifyNewSignal } from './telegram';
import { sendAlert } from './alerts';
import { swapCost } from './costs';
import { STRATEGY_DEFAULT_RR, entrySeries, inSessions, playbookFor, reversalAt, sessionKey, setupExit, studyNote, trendEntry } from './rules';
import { RESEARCHED, normalizeStrategy } from './strategyBook';
import { READ_SETUP, SETUPS, bookSetup, isReversalBook, strategyRewardRisk } from '../utils/riskReward';

// On a live symbol, only real bars: getCandles() hands back the seeded walk
// until a timeframe's history loads, and a read or an ATR off that walk would
// be invented. Simulated symbols have nothing else to read.
const realBars = (s, tf) => (s.tv ? engine.liveCandles(s.symbol, tf) ?? [] : engine.getCandles(s.symbol, tf));

// The target when the strategy names none, the same as a strategy book's.
export const DEFAULT_RR = STRATEGY_DEFAULT_RR;
// Stops in a row on one instrument, in one UTC day, before the desk stops reading it.
export const MAX_STRIKES = 2;

const SIGNAL_SYSTEM = [
  'You are the risk desk of a paper-trading terminal. A rule-based read of CLOSED bars has proposed ONE trade (proposal).',
  'You do not choose the side or the levels. Decide whether to TAKE the proposal or WAIT.',
  'Respond with ONLY a JSON object, no markdown and no prose, shaped:',
  '{"decision":"TAKE|WAIT","reasons":["max 3 short reasons citing the given figures"],"summary":"one sentence"}',
  'WAIT when the strategy rules, if given, do not allow this trade (wrong setup, direction, session or timeframe),',
  'or when the last bars contradict the proposal: for a LONG, closes falling back through earlier lows or long upper wicks at the high; the mirror for a SHORT.',
  'news, when given, is what the terminal read from its feeds: upcoming lists high-impact releases due soon on this instrument\'s currencies, recent lists headlines and printed figures of the last six hours with the direction each reads for THIS instrument.',
  'WAIT when a release in upcoming is due within one bar of this timeframe, or when a high-impact item in recent clearly opposes the proposed side. News that agrees with the proposal is not a reason to TAKE.',
  'news.social, when given, is the same read of X and Reddit posts. It is crowd chatter with no measured edge: never a reason to TAKE or to WAIT on its own.',
  'Otherwise TAKE. A TAKE is not a forecast: record says how the same rule did on past bars of this instrument, costs included.',
  'Never invent figures that are not in the input.',
].join(' ');

// Only a reversal book trades a reversal print. With no book the playbook or
// the desk's read decides; a print against the read stops that trade instead.
export const actsOnReversal = (strategy) => !!strategy && isReversalBook(strategy);

function levels(s, side, slPips, tpPips) {
  const dir = side === 'LONG' ? 1 : -1;
  const entry = s.mid;
  return {
    entry,
    slPips: +slPips.toFixed(1),
    tpPips: +tpPips.toFixed(1),
    sl: entry - dir * slPips * s.pip,
    tp: entry + dir * tpPips * s.pip,
    rr: +(tpPips / slPips).toFixed(2),
  };
}

export const RULE_NAME = {
  read: 'Desk read', reversal: 'Reversal print', trend: 'EMA 9/21 cross', breakout: '20-bar breakout', supertrend: 'SuperTrend flip',
  keltner: 'Keltner breakout', smc: 'Smart-money setup', insidebar: 'Inside-bar breakout', donchian55: '55-bar breakout',
  emapull: 'EMA pullback', macd: 'MACD cross', squeeze: 'Bollinger squeeze breakout', dip: 'Daily dip', sma50: 'Close above the 50-bar average', measured: 'Trendline measured move',
  flag: 'Flag', flattop: 'Flat-top breakout', abcd: 'ABCD breakout', flagtop: 'Flag to the prior high', orb: 'Opening-range breakout', friday: 'Friday trade (VIX band)', noise: 'Noise-area momentum', weakclose: 'Weak-close reversal',
};

// The rule a request trades, and where it came from.
export function deskBook(symbol, tf, strategy = null) {
  if (strategy) return { book: strategy, origin: 'strategy' };
  const play = playbookFor(symbol, tf);
  return play ? { book: play.book, origin: 'playbook' } : { book: { setup: READ_SETUP }, origin: 'read' };
}

const SUMMARY = {
  late: () => 'No trade: the setup triggered on the last closed bar and price has left it behind.',
  bars: (tf) => `The ${tf} bars are still loading. Try again in a few seconds.`,
  feed: () => 'No live price for this instrument yet, so there is nothing to price a trade at.',
  setup: () => 'No trade: the rules see no setup on the last closed bar.',
  reversal: () => 'No trade: a reversal just printed against the trend read.',
  cost: () => 'No trade: this one would cost too much of its own risk.',
};

// What the rules propose on the last closed bar of `tf`. A WAIT says why
// (`why`: feed, bars, setup, late, reversal, cost) and carries no levels.
export function proposeSignal(s, tf, strategy = null) {
  const all = realBars(s, tf);
  const bars = all.slice(0, -1); // the newest bar is still forming
  const last = bars.length - 1;
  const { book, origin } = deskBook(s.symbol, tf, strategy);
  const kind = bookSetup(book);
  const name = RULE_NAME[kind] ?? kind;
  const rule = { setup: kind, name, origin, directions: book.directions ?? [] };
  const rr = strategyRewardRisk(book) ?? DEFAULT_RR;
  const read = last >= 0 ? readAt(bars, last, readSeries(bars)) : null;
  const atr = read?.atr ?? (last >= 0 ? atrAt(bars, last) : null);
  const printed = latestReversal(all, s.mid);
  const reversal = printed ? { side: printed.side, kind: printed.kind, label: reversalLabel(printed) } : null;
  const wait = (why, reasons) => ({
    side: 'WAIT', why, kind, rule, book, entry: s.mid, sl: null, tp: null, rr: null, slPips: null, tpPips: null,
    reasons, summary: SUMMARY[why](tf), reversal,
  });
  // A live symbol with no price yet still shows the catalog's starting price.
  if (s.tv && engine.lastLivePrice(s) == null) return wait('feed', ['The feed has not sent a price for this instrument']);
  if (!(atr > 0) || (kind === READ_SETUP && !read)) return wait('bars', [`Too few closed ${tf} bars loaded for a read (needs ${READ.warm})`]);

  let side;
  let stop; // price units
  let reasons;
  if (kind === 'reversal') {
    if (!printed) return wait('setup', ['No reversal printed on the last 3 closed bars', ...readReasons(read)]);
    side = printed.side;
    const beyond = side === 'SHORT' ? printed.extreme - s.mid : s.mid - printed.extreme;
    stop = Math.max(beyond + 0.25 * atr, 0.5 * atr);
    reasons = [`${reversal.label} at ${printed.level.toFixed(s.decimals)}`, 'Stop beyond the swept extreme', ...readReasons(read)];
  } else if (kind !== READ_SETUP) {
    // A strategy's or the playbook's own setup, the rule its backtest replays.
    const e = trendEntry(book, bars, last, entrySeries(book, bars));
    if (!e) return wait('setup', [`${name}: no trigger on the last closed ${tf} bar`, ...readReasons(read)]);
    side = e.side === 'BUY' ? 'LONG' : 'SHORT';
    const only = rule.directions;
    if (only.length && !only.includes(side === 'LONG' ? 'bull' : 'bear')) {
      return wait('setup', [`${name} triggered ${side}; this rule is traded ${only.includes('bull') ? 'long' : 'short'} only`]);
    }
    if (!inSessions(book, Date.now() / 1000)) return wait('setup', ['Outside the sessions this strategy trades']);
    stop = e.risk;
    // A trigger is a moment: the backtest enters at that bar's close.
    const moved = Math.abs(s.mid - bars[last].close);
    if (moved > 0.5 * stop) return wait('late', [`${name} triggered ${side}, and price has moved ${(moved / atr).toFixed(1)} ATR since that bar closed`]);
    reasons = [`${name} triggered ${side} on the last closed ${tf} bar`, ...readReasons(read)];
    if (setupExit(book)) reasons.push('This rule leaves on its own exit (the first close above the bar before\'s high); the target is only a ceiling');
  } else {
    if (read.side === 'WAIT') return wait('setup', readReasons(read));
    if (printed && printed.side !== read.side) return wait('reversal', [`${reversal.label} on the last bars, against the read`, ...readReasons(read)]);
    side = read.side;
    stop = read.risk;
    reasons = readReasons(read);
  }
  stop = Math.max(stop, engine.minStopPips(s) * s.pip);
  // Spread on the way in, slippage in and out: what a stopped trade pays.
  const cost = engine.spreadPrice(s) + 2 * engine.slippagePrice(s.symbol);
  const costShare = cost / stop;
  if (costShare > READ.maxCostShare) {
    return wait('cost', [
      `Costs are ${Math.round(costShare * 100)}% of the risk on ${tf} (limit ${Math.round(READ.maxCostShare * 100)}%)`,
      `Stop ${(stop / s.pip).toFixed(1)} pips, spread and slippage ${(cost / s.pip).toFixed(1)}`,
      'A higher timeframe has a wider stop, so the same cost is a smaller share',
    ]);
  }
  const slPips = stop / s.pip;
  return {
    side, kind, rule, book, ...levels(s, side, slPips, slPips * rr),
    reasons: [...reasons, `Stop ${(stop / atr).toFixed(1)} ATR of the ${tf} chart; costs ${Math.round(costShare * 100)}% of the risk`],
    summary: '', reversal, costShare: +costShare.toFixed(3), atrPips: +(atr / s.pip).toFixed(1), read,
  };
}

// ── The rule's own record ────────────────────────────────────────────────────
// How the proposing rule did on this instrument and timeframe over the deepest
// history the bridge has (Dukascopy's years for FX and metals up to 4H,
// TradingView's 5,000 bars otherwise), with live trading's spread, slippage,
// stop floor and cost limit. Shown with every signal in place of a confidence
// figure, and a rule that clearly loses somewhere is not traded there.
const RECORD_TTL_MS = 12 * 3600e3;
const records = new Map(); // key -> { at, promise }

export function recordOf(symbol, candles, book, rr) {
  const def = engine.defs.get(symbol);
  const pip = engine.pipFor(symbol);
  const cfg = loadSettings();
  const r = backtestStrategy(book, candles, {
    spread: (Number(def?.spread) || 0) * pip, minRisk: Math.max(3, 2 * (Number(def?.spread) || 0)) * pip, // the live stop floor
    slippage: engine.slippagePrice(symbol), closesWeekend: !def?.alwaysOpen, maxCostShare: READ.maxCostShare, rr,
    // Overnight financing, which a daily rule holding for days pays.
    swap: (side, price, from, to) => swapCost(def, side, price, from, to, { rates: cfg.policyRates, markup: cfg.swapMarkupPct }),
  });
  const t = r.count > 1 && r.sdR > 0 ? r.avgR / (r.sdR / Math.sqrt(r.count)) : 0;
  const days = candles.length > 1 ? Math.round((candles.at(-1).time - candles[0].time) / 86400) : 0;
  const verdict = r.count < 30 ? 'thin' : r.passed ? 'passing' : t <= -2 ? 'losing' : 'unproven';
  return {
    kind: bookSetup(book), rr, count: r.count, winRate: +r.winRate.toFixed(3), breakevenWinRate: r.breakevenWinRate, avgR: r.avgR,
    profitFactor: r.profitFactor, costR: r.avgCostR, t: +t.toFixed(2), days, verdict,
    // The last 30% of the history, which a rule tuned on the rest never saw.
    held: { count: r.outOfSample?.count ?? 0, avgR: r.outOfSample?.avgR ?? 0 },
  };
}

// ── The board: what each researched book is doing on its market now ──────────
// Read off the same closed bars its backtest runs on. Nothing is traded or
// saved: it says whether the rule fired on the last closed bar, when it last
// did, and for a channel breakout the close that would fire it.
const CHANNEL = { donchian55: 55, breakout: 20 };
const BOARD_LOOKBACK = 400;

export function boardRow(book, candles, now = Date.now()) {
  // A bar still forming (a live fetch, not the saved history) is not read.
  // The bar spacing is the smallest recent gap: two neighbours can straddle a weekend.
  let step = Infinity;
  for (let k = Math.max(1, candles.length - 10); k < candles.length; k++) step = Math.min(step, candles[k].time - candles[k - 1].time);
  if (!Number.isFinite(step)) step = 0;
  const bars = candles.length && (candles.at(-1).time + step) * 1000 > now ? candles.slice(0, -1) : candles;
  const last = bars.length - 1;
  if (last < 210) return { state: 'nodata' };
  const dirs = book.directions ?? [];
  const wanted = (side) => !dirs.length || dirs.includes(side === 'BUY' ? 'bull' : 'bear');
  const reversal = isReversalBook(book);
  const series = reversal ? null : entrySeries(book, bars);
  const sideAt = (i) => {
    if (!reversal) return trendEntry(book, bars, i, series)?.side ?? null;
    const p = reversalAt(bars, i);
    return p ? (p.side === 'LONG' ? 'BUY' : 'SELL') : null;
  };
  let hit = -1;
  let side = null;
  for (let i = last; i > last - BOARD_LOOKBACK && i > 30 && hit < 0; i--) {
    const sd = sideAt(i);
    if (sd && wanted(sd)) { hit = i; side = sd; }
  }
  const out = {
    state: hit === last ? 'trigger' : 'waiting', side, asOf: bars[last].time, price: bars[last].close,
    barsAgo: hit < 0 ? null : last - hit, lastAt: hit < 0 ? null : bars[hit].time,
  };
  // The close the next bar needs: beyond the channel of the bars up to now.
  const n = CHANNEL[bookSetup(book)];
  if (n && dirs.length === 1 && out.state === 'waiting') {
    const win = bars.slice(last - n + 1);
    const level = dirs[0] === 'bull' ? Math.max(...win.map((b) => b.high)) : Math.min(...win.map((b) => b.low));
    // Already beyond it: the first close through was the trigger, and it has passed.
    if (dirs[0] === 'bull' ? out.price <= level : out.price >= level) Object.assign(out, { level, away: (level - out.price) / out.price });
  }
  return out;
}

// One row per researched book; a market whose history cannot be read says so.
export async function deskBoard() {
  if (!engine.backtestLoader) return null;
  return Promise.all(RESEARCHED.map(async (r) => {
    const book = normalizeStrategy({ ...r.book, id: r.id });
    const base = { id: r.id, title: book.title, pair: book.pair, tf: book.timeframes[0], grade: r.grade };
    try {
      const got = await engine.backtestLoader(book.pair, base.tf);
      return { ...base, ...boardRow(book, got?.candles ?? got ?? []) };
    } catch (err) {
      return { ...base, state: 'error', error: String(err?.message ?? err).slice(0, 120) };
    }
  }));
}

const bookKey = (book) => [bookSetup(book), (book.directions ?? []).join('+'), book.adxFilter ? 'adx' : '', sessionKey(book)].join('/');

// null when the history is not there (no bridge) or not in time; a slow answer
// (the first download of a pair's 15m years takes a minute or two) is kept for
// the next call.
export async function signalRecord(symbol, tf, book, rr, { timeoutMs = 8000 } = {}) {
  if (!engine.backtestLoader) return null;
  const key = `${symbol}|${tf}|${bookKey(book)}|${rr}`;
  let hit = records.get(key);
  if (!hit || Date.now() - hit.at > RECORD_TTL_MS) {
    hit = {
      at: Date.now(),
      promise: Promise.resolve()
        .then(() => engine.backtestLoader(symbol, tf))
        .then((bars) => recordOf(symbol, bars?.candles ?? bars ?? [], book, rr))
        .catch(() => { records.delete(key); return null; }),
    };
    records.set(key, hit);
  }
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  try { return await Promise.race([hit.promise, late]); } finally { clearTimeout(timer); }
}

const years = (days) => (days >= 730 ? `${(days / 365.25).toFixed(1)} years` : `${days} days`);
const signed = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}R`;

export function recordText(r) {
  if (!r) return 'Track record not ready: the history is still downloading or the bridge is off. Generate again in a minute.';
  const rule = RULE_NAME[r.kind] ?? r.kind;
  if (!r.count) return `${rule} took no trades here in ${years(r.days)} of history.`;
  const head = `${rule} on this market, last ${years(r.days)}: ${r.count} trades, ${Math.round(r.winRate * 100)}% won`
    + `${r.breakevenWinRate == null ? '' : ` (needs ${Math.round(r.breakevenWinRate * 100)}% to break even)`}, `
    + `${signed(r.avgR)} a trade after costs`
    + `${r.held?.count ? `; the most recent 30%: ${r.held.count} trades, ${signed(r.held.avgR)}` : ''}.`;
  const tail = {
    thin: ' Too few trades to judge.',
    passing: ' It made money here, in the recent part too. Past results do not promise future ones.',
    losing: ' It clearly loses here.',
    unproven: r.avgR > 0 ? ' Not enough to call it an edge.' : ' No edge shown: treat it as practice, not as an advantage.',
  }[r.verdict];
  return head + tail;
}

// ── Market research ──────────────────────────────────────────────────────────
// Every rule the desk knows on one instrument, long and short apart, over the
// deepest history of each timeframe: the 2026-12-23 study, rerun on today's
// bars for the instrument in front of you. Rows come back best first.
export const SCAN_TFS = ['1H', '4H', '1D'];
export const SCAN_SETUPS = [READ_SETUP, ...SETUPS];
export async function researchScan(symbol, { onProgress, tfs = SCAN_TFS } = {}) {
  if (!engine.backtestLoader) throw new Error('The data bridge is not connected, so there is no history to test on.');
  const rows = [];
  const total = tfs.length * SCAN_SETUPS.length * 2;
  for (const tf of tfs) {
    let loaded;
    try { loaded = await engine.backtestLoader(symbol, tf); } catch { continue; }
    const candles = loaded?.candles ?? [];
    for (const setup of SCAN_SETUPS) {
      for (const dir of ['bull', 'bear']) {
        const rec = recordOf(symbol, candles, { setup, directions: [dir] }, DEFAULT_RR);
        rows.push({ tf, setup, name: RULE_NAME[setup] ?? setup, side: dir === 'bull' ? 'LONG' : 'SHORT', source: loaded.source ?? 'tradingview', ...rec });
        onProgress?.(rows.length, total);
        await new Promise((resolve) => { setTimeout(resolve); }); // let the page draw
      }
    }
  }
  return rows.sort((a, b) => b.t - a.t);
}
// How many rows a scan tries: with that many, the best t by luck alone is about 2.3.
export const scanNote = (rows) => `${rows.length} results tried. With that many, the best one reaches t 2 to 2.5 by luck alone: trust t 3 or more with a recent 30% that also made money, or the playbook, which pools instruments.`;

// A scan row as a library book: the rule, timeframe and side it was tested on.
// The scan's size is kept as the book's trials, so the deflated Sharpe at
// arming knows this was the pick of that many. The desk read is not a book rule.
export const scanOffers = (rows) => rows.filter((r) => r.verdict === 'passing' && SETUPS.includes(r.setup));
export function scanBook(symbol, r, tried) {
  const long = r.side === 'LONG';
  return {
    title: `${r.name}, ${symbol} ${r.tf} ${long ? 'long' : 'short'}`,
    pair: symbol, timeframes: [r.tf], setup: r.setup, rr: r.rr, origin: 'market', sweepTrials: tried,
    analysis: [recordText(r), `Picked from ${tried} rule, timeframe and side results on ${symbol}. With that many, some pass by luck: its own backtest and forward test decide.`],
    entryRules: [`${long ? 'Long only' : 'Short only'}: ${r.name} on the ${r.tf} chart.`],
    riskRules: [
      'Stop where the rule puts it.',
      setupExit({ setup: r.setup }) ? 'No fixed target: the rule has its own exit.' : `Target 1:${r.rr} risk to reward.`,
      'One position at a time on this market.',
    ],
  };
}

async function callSignalModel(settings, payload, { timeoutMs } = {}) {
  const content = await aiChat(settings, [
    { role: 'system', content: SIGNAL_SYSTEM },
    { role: 'user', content: JSON.stringify(payload) },
  ], { json: true, maxTokens: 384, timeoutMs });
  const parsed = parseJsonLoose(content);
  if (!parsed) throw new Error('Could not parse the model response.');
  return parsed;
}

// The model's answer applied to the rules' proposal: it can turn a trade into a
// WAIT, never the other way and never the other side. An answer that names the
// opposite side, or none, is a WAIT.
export function applyVerdict(proposal, raw) {
  const decision = String(raw?.decision ?? '').toUpperCase();
  const side = String(raw?.side ?? '').toUpperCase();
  const take = decision === 'TAKE' || (!decision && side === proposal.side);
  const said = (Array.isArray(raw?.reasons) ? raw.reasons : []).map((r) => String(r).slice(0, 140)).filter(Boolean).slice(0, 3);
  const summary = String(raw?.summary ?? '').slice(0, 300);
  if (take) return { ...proposal, summary: summary || proposal.summary, modelReasons: said };
  return {
    ...proposal, side: 'WAIT', why: 'model', vetoed: proposal.side, sl: null, tp: null, rr: null, slPips: null, tpPips: null,
    reasons: said.length ? said : ['The model advised against the proposed trade'],
    summary: summary || `No trade: the model turned down the proposed ${proposal.side}.`,
  };
}

export const SIGNAL_FAST_TIMEOUT_MS = 1500;
// Claude always thinks first, so it needs seconds; at 1.5 s it would never answer in time.
const CLAUDE_FAST_TIMEOUT_MS = 20_000;
const BARS_WAIT_MS = 8000;

const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]).finally(() => clearTimeout(timer));
};

export async function generateAiSignal(symbol, tf, strategy, { fast = false } = {}) {
  const s = engine.getState(symbol);
  if (!s || symbolMarketClosed(symbol).closed || isTradingPaused() || activeSignalFor(symbol) || engine.hasOpenTrade(symbol)) return null;
  const settings = loadSettings();
  // With no strategy picked, what the study says about this market goes with the answer.
  const base = { symbol, tf, decimals: s.decimals, simulated: true, ...(strategy ? {} : { note: studyNote(symbol, tf) }) };
  const hold = reentryHold(symbol, tf);
  if (hold) {
    return {
      ...base, side: 'WAIT', why: 'discipline', entry: s.mid, sl: null, tp: null, rr: null, slPips: null, tpPips: null,
      reasons: [hold], summary: 'No trade: the desk is standing aside on this instrument for now.', reversal: null,
    };
  }
  // The read is made of this timeframe's own bars, so they are loaded first.
  if (s.tv && engine.historyLoader && tf !== '1m' && !s.liveTfs?.has(tf)) {
    await withTimeout(Promise.resolve().then(() => engine.historyLoader(symbol, tf)).catch(() => null), BARS_WAIT_MS);
  }
  const proposal = { ...base, ...proposeSignal(s, tf, strategy) };
  if (proposal.side === 'WAIT') return proposal;

  // Releases due within two bars (one to six hours) and the headlines of the
  // last six hours, for the card and the model's review (newsWatch.js).
  const news = engine.newsContextFor?.(symbol, Math.min(6 * 3600, Math.max(3600, 2 * tfPeriodMs(tf) / 1000))) ?? null;
  if (news && (news.upcoming.length || news.recent.length || news.social)) proposal.news = news;
  const record = await signalRecord(symbol, tf, proposal.book, proposal.rr, fast ? {} : { timeoutMs: 180_000 });
  proposal.record = record;
  if (record?.verdict === 'losing') {
    return {
      ...proposal, side: 'WAIT', why: 'record', vetoed: proposal.side, sl: null, tp: null, rr: null, slPips: null, tpPips: null,
      reasons: [`${proposal.rule.name} loses on ${symbol} ${tf}: ${record.avgR.toFixed(2)}R a trade over ${record.count} trades`, ...proposal.reasons],
      summary: 'No trade: the same rule has clearly lost on this instrument and timeframe.',
    };
  }
  proposal.summary = `${proposal.rule.name}: ${proposal.side} on closed ${tf} bars.`;
  if (!aiReady(settings)) return proposal;
  try {
    const { read } = proposal;
    const payload = {
      instrument: { symbol, timeframe: tf, price: +s.mid.toFixed(s.decimals), spreadPips: +s.spread.toFixed(1) },
      proposal: {
        side: proposal.side, rule: proposal.rule.name, longOrShortOnly: proposal.rule.directions, stopPips: proposal.slPips, targetPips: proposal.tpPips,
        rewardRisk: proposal.rr, costShareOfRisk: proposal.costShare, atrPips: proposal.atrPips, facts: proposal.reasons,
      },
      read: read ? { rsi: +read.rsi.toFixed(1), momentumAtr: +read.mom.toFixed(2), adx: read.adx == null ? null : +read.adx.toFixed(1), checks: read.checks } : null,
      reversal: proposal.reversal,
      recentBars: realBars(s, tf).slice(-11, -1).map((c) => ({ o: c.open, h: c.high, l: c.low, c: c.close })),
      record: record ? { trades: record.count, winRate: record.winRate, avgR: record.avgR, verdict: record.verdict } : null,
    };
    if (strategy) payload.strategy = strategy;
    if (proposal.news) payload.news = proposal.news;
    const fastMs = isClaude(settings) ? CLAUDE_FAST_TIMEOUT_MS : SIGNAL_FAST_TIMEOUT_MS;
    const raw = await callSignalModel(settings, payload, fast ? { timeoutMs: fastMs } : {});
    return { ...applyVerdict(proposal, raw), simulated: false };
  } catch (err) {
    return {
      ...proposal,
      ...(fast ? { fastFallback: true } : {}),
      aiError: `${aiErrorText(settings, err)} The rules' own proposal is shown, unreviewed.`,
    };
  }
}

// ── Active signal book ───────────────────────────────────────────────────────
// A generated LONG/SHORT signal stays "active" until live price touches its
// SL or TP, or until its FX/index market closes for the weekend. Active signals
// render on the Signals page and as level lines on the Charts page. TP/SL closes
// are read again when the next bar of the signal's timeframe closes (pending);
// weekend closes wait for the market to reopen.

const SIGNALS_KEY = 'fxorbit-signals';
const MAX_CLOSED = 20;

let book = null;
let ticking = false;
let lastMarkSavedAt = 0;
const listeners = new Set();

function loadBook() {
  try {
    const raw = localStorage.getItem(SIGNALS_KEY);
    if (!raw) return { active: [], closed: [], pending: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { active: [], closed: [], pending: [] };
    const active = [];
    for (const sig of Array.isArray(parsed.active) ? parsed.active : []) {
      if (isLiveSignal(sig) && !active.some((s) => s.symbol === sig.symbol)) active.push(sig);
    }
    const closed = Array.isArray(parsed.closed) ? parsed.closed.filter(isOutcome) : [];
    const pending = (Array.isArray(parsed.pending) ? parsed.pending : [])
      .filter((p) => p && typeof p.symbol === 'string' && typeof p.tf === 'string' && finite(p.closedAt)).slice(0, 40);
    return { active, closed, pending };
  } catch { /* corrupted or unavailable — start fresh */ }
  return { active: [], closed: [], pending: [] };
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function isLiveSignal(s) {
  return !!s && typeof s.id === 'string' && typeof s.symbol === 'string'
    && (s.side === 'LONG' || s.side === 'SHORT')
    && finite(s.entry) && finite(s.sl) && finite(s.tp) && finite(s.decimals);
}

function isOutcome(o) {
  return !!o && typeof o.symbol === 'string'
    && (o.status === 'tp' || o.status === 'sl' || o.status === 'weekend' || o.status === 'expired' || o.status === 'manual')
    && finite(o.pips) && finite(o.closedAt);
}

const state = () => (book ??= loadBook());

function emit() {
  try { localStorage.setItem(SIGNALS_KEY, JSON.stringify(book)); } catch { /* storage full/blocked */ }
  listeners.forEach((fn) => fn());
}

export function subscribeSignals(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function activeSignals() {
  return state().active;
}

export function activeSignalFor(symbol) {
  return state().active.find((s) => s.symbol === symbol) ?? null;
}

// One position per symbol, both ways: saveSignal already refuses while a trade
// is open, and this lets openTrade refuse while a signal is active, so a
// manual, strategy or news trade never doubles a signal's risk. The engine
// cannot import this module (it imports the engine), so the check is handed in.
engine.hasActiveSignal = (symbol) => !!activeSignalFor(symbol);
// Active signals count toward the same-currency limit like open trades do.
// A signal with its own trade (sig.trade) is counted through that trade.
const untraded = () => state().active.filter((s) => !s.trade);
engine.activeSignalSides = () => untraded().map((s) => ({ symbol: s.symbol, side: s.side }));
// Open signals as positions: for the daily loss limit (engine.dailyResult) and
// every page that lists what is open (engine.openPositions). A signal joins the
// trade book only when it closes (engine.bookSignalOutcome).
engine.activeSignalPositions = () => untraded().map((s) => ({
  id: s.id, symbol: s.symbol, side: s.side === 'SHORT' ? 'SELL' : 'BUY', entry: s.entry, sl: s.sl, tp: s.tp, lots: s.lots,
  status: 'open', source: 'Trade Signal', openedAt: s.createdAt, signal: true,
}));

export function discardSignal(id) {
  const st = state();
  const sig = st.active.find((s) => s.id === id);
  if (!sig) return null;
  st.active = st.active.filter((s) => s.id !== id);
  // Its still-open trade goes with it: a discarded signal was never scored, so
  // it leaves no result (and no position blocking the pair).
  if (sig.trade && engine.trades.some((t) => t.id === id && t.status === 'open')) {
    engine.trades = engine.trades.filter((t) => t.id !== id);
    engine.tradesVersion += 1;
  }
  emit();
  return sig;
}

// Instruments waiting for their next bar before the desk reads them again.
export function pendingSignals() {
  return state().pending;
}

// Test seam: an empty book. Active signals go the way discardSignal sends them,
// so none leaves its open trade behind.
export function resetSignalBook() {
  for (const sig of [...state().active]) discardSignal(sig.id);
  book = { active: [], closed: [], pending: [] };
  records.clear();
}

// A bar of `tf` has closed since `ms`: the bar now forming opened after it.
function barClosedSince(symbol, tf, ms) {
  const s = engine.getState(symbol);
  const bars = s ? realBars(s, tf) : [];
  return bars.length > 0 && bars[bars.length - 1].time * 1000 > ms;
}

// Stops in a row on `symbol` today (UTC), newest first; a target ends the run,
// a manual or weekend close neither adds to it nor ends it.
function strikes(symbol, now = Date.now()) {
  const day = Math.floor(now / 86_400_000);
  let n = 0;
  for (const o of state().closed) {
    if (o.symbol !== symbol || Math.floor(o.closedAt / 86_400_000) !== day) continue;
    if (o.status === 'sl') n += 1;
    else if (o.status === 'tp') break;
  }
  return n;
}

// Why the desk will not read `symbol` right now, or null. A read comes from
// closed bars: straight after a close the bars are the ones that produced the
// last trade, so the next read waits for a new one. In the journal, 41 of the
// 48 signals opened within two minutes of a stop were stopped again.
export function reentryHold(symbol, tf) {
  if (strikes(symbol) >= MAX_STRIKES) return `${MAX_STRIKES} stops in a row on ${symbol} today: the desk reads it again after 00:00 UTC`;
  const last = state().closed.find((o) => o.symbol === symbol);
  if (last && (last.status === 'sl' || last.status === 'tp') && !barClosedSince(symbol, tf, last.closedAt)) {
    return `${symbol} closed at its ${last.status === 'sl' ? 'stop' : 'target'} on this ${tf} bar: the next read comes when the bar closes`;
  }
  return null;
}

export function recentOutcomes(limit = 5) {
  return state().closed.slice(0, limit);
}

export function syncSignalOutcomes() {
  let booked = 0;
  for (const outcome of state().closed) {
    if (engine.bookSignalOutcome(outcome)) booked += 1;
  }
  return booked;
}

export function saveSignal(result, mode = 'ai') {
  if (!result || result.side === 'WAIT' || result.sl == null || result.tp == null) return null;
  if (symbolMarketClosed(result.symbol).closed || isTradingPaused() || activeSignalFor(result.symbol) || engine.hasOpenTrade(result.symbol)) return null;
  if (engine.entryBlock?.(result.symbol)) return null; // high-impact news window (newsWatch.js)
  if (engine.riskBlock(result.symbol, result.side)) return null; // daily loss / same-currency limits
  // A signal priced off the simulated walk would be scored against the first
  // live price and booked into the balance as a phantom TP or SL. Its levels
  // are moved onto the live price, keeping their distances.
  const st = engine.getState(result.symbol);
  // With the feed down, lastLivePrice is the last price before it dropped.
  const live = st?.tv ? engine.lastLivePrice(st) : null;
  if (live == null) return null;
  // The entry pays the spread like a trade's (engine.entryFill).
  const shift = engine.entryFill(st, live, result.side) - Number(result.entry);
  if (!Number.isFinite(shift)) return null;
  const pip = engine.pipFor(result.symbol);
  let slPips = Number(result.slPips) || Math.abs(result.sl - result.entry) / pip;
  let tpPips = Number(result.tpPips) || Math.abs(result.tp - result.entry) / pip;
  const entry = Number(result.entry) + shift;
  let sl = result.sl + shift;
  let tp = result.tp + shift;
  // A stop within the spread is hit by the next tick: widen it to the engine's
  // floor and keep the R:R (as engine.openTrade does).
  const floor = engine.minStopPips(st);
  if (slPips > 0 && slPips < floor) {
    tpPips *= floor / slPips;
    slPips = floor;
    const dir = result.side === 'LONG' ? 1 : -1;
    sl = entry - dir * slPips * pip;
    tp = entry + dir * tpPips * pip;
  }
  const sig = {
    id: `SIG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    symbol: result.symbol,
    tf: result.tf,
    side: result.side,
    entry,
    sl,
    tp,
    slPips,
    tpPips,
    lots: engine.riskLots(slPips, result.symbol),
    rr: result.rr,
    record: result.record ?? null,
    summary: result.summary ?? '',
    strategyRules: result.strategyRules ?? null,
    reversal: result.reversal ?? null,
    mode,
    decimals: result.decimals,
    lastPrice: live,
    createdAt: Date.now(),
    // Booked onto the trade when the signal closes (engine.bookSignalOutcome).
    context: {
      ...engine.entryContext(st),
      // 'read' or 'reversal': the rule that proposed it (History groups by it).
      setup: result.kind ?? (result.reversal ? 'reversal' : 'read'),
      reversal: result.reversal?.kind ?? null,
      origin: result.simulated ? 'rules' : 'ai',
      tf: result.tf ?? null,
      ...(result.costShare != null ? { costShare: result.costShare } : {}),
      ...(result.record ? { recordAvgR: result.record.avgR, recordTrades: result.record.count } : {}),
    },
  };
  // The signal's paper trade: the engine manages its exits from here on.
  if (engine.openSignalTrade(sig)) sig.trade = true;
  state().active = [...state().active, sig];
  emit();
  // Every new signal passes through here — the generate button and every
  // regenerated one — so the Telegram alert hangs off this single point.
  void notifyNewSignal(sig);
  void sendAlert('signal_opened', sig);
  return sig;
}

async function regenerate(prev) {
  if (!engine.getState(prev.symbol)) return;
  const next = await generateAiSignal(prev.symbol, prev.tf, prev.strategyRules, { fast: true });
  if (next && next.side !== 'WAIT' && next.sl != null && next.tp != null) {
    saveSignal({ ...next, strategyRules: prev.strategyRules }, prev.mode);
  }
}

// The engine closed a signal's trade (TP, SL, weekend, a manual or desk close):
// the signal takes its result and, after a TP or SL, the next one is generated.
const STATUS_OF = { 'TP Hit': 'tp', 'SL Hit': 'sl', 'Weekend Close': 'weekend', 'Manual Close': 'manual' };
async function finishFromTrade(sig, t, { regenerate: regenerateNext = true } = {}) {
  const st = state();
  if (!st.active.some((s) => s.id === sig.id)) return null;
  const status = STATUS_OF[t.exitReason] ?? 'manual';
  const closed = { ...sig, status, exitPrice: t.exit, pips: t.pips, closedAt: Number(t.closedAt) || Date.now() };
  st.active = st.active.filter((s) => s.id !== sig.id);
  st.closed = [closed, ...st.closed].slice(0, MAX_CLOSED);
  emit();
  void sendAlert('signal_closed', { ...closed, exit: t.exit, pnl: t.pnl, exitReason: t.exitReason });
  // The next read waits for a new bar (tickSignals); a manual close asks for none.
  st.pending = st.pending.filter((p) => p.symbol !== sig.symbol);
  if (regenerateNext && (status === 'tp' || status === 'sl') && !symbolMarketClosed(sig.symbol).closed && !isTradingPaused()) {
    st.pending.push({ symbol: sig.symbol, tf: sig.tf, strategyRules: sig.strategyRules ?? null, mode: sig.mode, closedAt: closed.closedAt });
    emit();
  }
  return closed;
}

const tradeOf = (sig) => engine.getTrades().find((t) => t.id === sig.id) ?? null;

export async function closeSignalManually(id) {
  const sig = state().active.find((s) => s.id === id);
  if (!sig) return null;
  const t = tradeOf(sig);
  if (t?.status === 'open' && !engine.closeTradeManually(t)) return null; // no live price
  return t?.status === 'closed' ? finishFromTrade(sig, t, { regenerate: false }) : null;
}

// Re-entry guarded: regeneration may call the model for seconds, and ticks
// arrive on a 1s interval — overlapping runs would spam the provider.
export async function tickSignals() {
  if (ticking) return;
  ticking = true;
  try {
    let marksChanged = false;
    for (const sig of [...state().active]) {
      // Saved before signals opened their own trade: becomes one once the
      // archived book is in (an id already there is that trade).
      if (!sig.trade) {
        if (engine.bookReady === false) continue;
        if (tradeOf(sig) || engine.openSignalTrade(sig)) sig.trade = true;
        else { discardSignal(sig.id); continue; } // its pair is no longer enabled
        marksChanged = true;
      }
      const t = tradeOf(sig);
      if (t?.status === 'closed') { await finishFromTrade(sig, t); continue; }
      // Opened before trades carried an owner: the machine holding the signal owns it.
      if (t && engine.machine && !t.context?.machine) t.context = { ...t.context, machine: engine.machine };
      if (!t) { if (engine.bookReady !== false) discardSignal(sig.id); continue; } // its trade is gone: nothing to follow
      const livePrice = engine.lastLivePrice(engine.getState(sig.symbol));
      if (livePrice != null && sig.lastPrice !== livePrice) {
        sig.lastPrice = livePrice; // the progress bar's mark; exits are the engine's
        sig.markedAt = Date.now();
        marksChanged = true;
      }
    }
    // Instruments whose last signal closed: read again once a new bar has
    // closed, unless the day is over for them or something else took the pair.
    for (const p of [...state().pending]) {
      const drop = () => { state().pending = state().pending.filter((x) => x !== p); emit(); };
      if (!engine.getState(p.symbol) || activeSignalFor(p.symbol) || engine.hasOpenTrade(p.symbol)
        || isTradingPaused() || symbolMarketClosed(p.symbol).closed || strikes(p.symbol) >= MAX_STRIKES) { drop(); continue; }
      if (!barClosedSince(p.symbol, p.tf, p.closedAt)) continue;
      drop();
      await regenerate(p);
    }
    if (marksChanged && Date.now() - lastMarkSavedAt >= 30_000) {
      lastMarkSavedAt = Date.now();
      emit();
    }
  } finally {
    ticking = false;
  }
}

// Live progress of an active signal: pips in profit right now, plus a 0..1
// fraction of the way from entry to target (used for the progress bar).
export function signalProgress(sig) {
  const s = engine.getState(sig.symbol);
  const price = engine.lastLivePrice(s) ?? (finite(sig.lastPrice) ? sig.lastPrice : null);
  if (price == null) return { mid: null, pips: 0, frac: 0, pip: engine.pipFor(sig.symbol), decimals: sig.decimals };
  const pip = s?.pip ?? engine.pipFor(sig.symbol);
  const dir = sig.side === 'LONG' ? 1 : -1;
  const pips = ((price - sig.entry) * dir) / pip;
  const span = Math.abs(sig.tp - sig.entry) || 1;
  const frac = Math.min(1, Math.max(0, ((price - sig.entry) * dir) / span));
  return { mid: price, pips: +pips.toFixed(1), frac, pip, decimals: s?.decimals ?? sig.decimals };
}
