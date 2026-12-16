// ── FxOrbit signal engine ────────────────────────────────────────────────────
// Turns the live state of ONE instrument into an actionable signal. With an AI
// provider configured the model reads the real stats; otherwise the terminal's
// own engine math produces the same shape, so the page stays usable offline.

import {
  engine, latestReversal, reversalLabel, symbolMarketClosed, volatilityPips,
} from './marketEngine';
import { loadSettings, isTradingPaused } from './settings';
import { parseJsonLoose, aiReady, aiErrorText, aiChat } from '../utils/ai';
import { notifyNewSignal } from './telegram';
import { sendAlert } from './alerts';
import { clamp, num } from '../utils/fields';
import { STRATEGY_DEFAULT_RR } from './rules';
import {
  SETUPS, isReversalBook, strategyRewardRisk,
} from '../utils/riskReward';

// On a live symbol, only real bars: getCandles() hands back the seeded walk
// until a timeframe's history loads, and a reversal or ATR read off that walk
// would be invented. Simulated symbols have nothing else to read.
const realBars = (s, tf) => (s.tv ? engine.liveCandles(s.symbol, tf) ?? [] : engine.getCandles(s.symbol, tf));

// The engine's default target when neither the strategy nor the model names one.

const UNWATCHED_MS = 3 * 60_000;
// The engine's default target, the same as a strategy book's.
export const DEFAULT_RR = STRATEGY_DEFAULT_RR;

const SIGNAL_SYSTEM = [
  'You are the signal engine of a trading terminal. You receive live stats for ONE instrument',
  '(price, RSI, 1-minute momentum, spread, volatility, ATR, and the last 10 candles of the requested timeframe)',
  'and must output ONE actionable signal on that instrument.',
  'Respond with ONLY a JSON object, no markdown and no prose, shaped:',
  '{"side":"LONG|SHORT|WAIT","confidence":0-100,"slPips":12.5,"tpPips":22,',
  '"reasons":["max 3 short reasons citing the given stats"],"summary":"one sentence"}',
  'Rules: side LONG means buy, SHORT means sell. Use WAIT when the evidence conflicts or the spread/volatility makes the trade poor.',
  'slPips/tpPips are in pips: scale the stop from volatilityPips (roughly 1-2x). For indices 1 pip = 1 point.',
  'When targetRewardRisk is given, tpPips MUST equal slPips x targetRewardRisk (the strategy\'s own R:R); otherwise target at least 2.5x the stop.',
  'When instrument.reversal is present, a reversal printed on the last closed bars (a liquidity sweep rejected, or RSI exhaustion broken):',
  'it is the primary setup — side SHORT for a bearish reversal, LONG for a bullish one — with the stop beyond reversal.extreme,',
  'unless the strategy rules forbid counter-trend trades. An overbought RSI is NOT a reason to buy on its own.',
  'Confidence reflects how strongly the evidence supports the side; a WAIT signal gets low confidence.',
  'Never invent figures that are not derivable from the given stats.',
].join(' ');

const strategyText = (strategy) => (typeof strategy === 'string' ? strategy : strategy?.rules ?? '');

// A book that trades tops and bottoms — or no book at all — acts on a fresh
// reversal. A pure trend-following book only hears about it as a reason.
export const actsOnReversal = (strategy) => {
  if (strategy && typeof strategy === 'object' && SETUPS.includes(strategy.setup)) return strategy.setup === 'reversal';
  return !strategyText(strategy) || isReversalBook(strategyText(strategy));
};

function signalContext(s, tf, reversal) {
  const d = engine.getDetail(s);
  return {
    symbol: s.symbol,
    timeframe: tf,
    price: +s.mid.toFixed(s.decimals),
    changePct: +s.changePct.toFixed(2),
    rsi: +s.rsi.toFixed(1),
    momentumPct: +s.momentum.toFixed(3),
    score: s.score,
    spreadPips: +s.spread.toFixed(1),
    volatilityPips: +volatilityPips(s).toFixed(1),
    atr: +d.atr.toFixed(s.decimals),
    pip: s.pip,
    reversal: reversal ? {
      side: reversal.side,
      kind: reversal.kind,
      level: +reversal.level.toFixed(s.decimals),
      extreme: +reversal.extreme.toFixed(s.decimals),
    } : null,
    recentBars: realBars(s, tf).slice(-10).map((c) => ({
      o: c.open, h: c.high, l: c.low, c: c.close,
    })),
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

// Clamp anything the model returns into an engine-valid signal. `rr` is the
// strategy's own reward:risk — when set it decides the target, not the model.
export function normalizeSignal(raw, s, tf, { rr = null } = {}) {
  const sideRaw = String(raw?.side ?? '').toUpperCase();
  const side = ['LONG', 'SHORT', 'WAIT'].includes(sideRaw)
    ? sideRaw
    : (s.score >= 1 ? 'LONG' : s.score <= -1 ? 'SHORT' : 'WAIT');
  const confidence = clamp(num(raw?.confidence) ?? s.confidence, 1, 99);
  const reasons = (Array.isArray(raw?.reasons) ? raw.reasons : [])
    .map((r) => String(r).slice(0, 140)).filter(Boolean).slice(0, 3);

  const base = {
    symbol: s.symbol,
    tf,
    side,
    confidence,
    reasons: reasons.length ? reasons : [`RSI ${s.rsi.toFixed(0)}`, `1m momentum ${s.momentum.toFixed(3)}%`, `Volatility ${volatilityPips(s).toFixed(1)} pips`],
    summary: String(raw?.summary ?? '').slice(0, 300),
    decimals: s.decimals,
  };
  if (side === 'WAIT') {
    return { ...base, entry: s.mid, sl: null, tp: null, rr: null, slPips: null, tpPips: null };
  }

  const vol = Math.max(volatilityPips(s), s.spread * 2, 4);
  const slPips = clamp(num(raw?.slPips) ?? vol * 1.4, vol * 0.5, vol * 3.5);
  const tpPips = rr
    ? slPips * rr
    : clamp(num(raw?.tpPips) ?? slPips * DEFAULT_RR, slPips * 2, slPips * 6);
  return { ...base, ...levels(s, side, slPips, tpPips) };
}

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

// Engine-math signal: the momentum read, unless a fresh reversal printed and
// the book trades reversals — then the reversal's side, with the stop parked
// beyond the swept extreme instead of an arbitrary ATR distance.
function engineSignal(s, tf, { rr, reversal }) {
  const d = engine.getDetail(s);
  const target = rr ?? DEFAULT_RR;
  if (reversal) {
    const beyond = reversal.side === 'SHORT' ? reversal.extreme - s.mid : s.mid - reversal.extreme;
    const slDist = Math.max(beyond + 0.25 * d.atr, 0.5 * d.atr, s.spread * 2 * s.pip);
    const slPips = slDist / s.pip;
    return {
      side: reversal.side,
      ...levels(s, reversal.side, slPips, slPips * target),
      reasons: [
        `${reversalLabel(reversal)} at ${reversal.level.toFixed(s.decimals)}`,
        ...d.reasons.slice(0, 3),
      ],
    };
  }
  const slPips = d.slPips;
  return {
    side: d.side,
    ...levels(s, d.side === 'SHORT' ? 'SHORT' : 'LONG', slPips, slPips * target),
    reasons: d.reasons.slice(0, 4),
  };
}

export const SIGNAL_FAST_TIMEOUT_MS = 1500;

export async function generateAiSignal(symbol, tf, strategy, { fast = false } = {}) {
  const s = engine.getState(symbol);
  if (!s || symbolMarketClosed(symbol).closed || isTradingPaused() || activeSignalFor(symbol) || engine.hasOpenTrade(symbol)) return null;
  const settings = loadSettings();
  // Fast mode never waits on chart backfill. Other callers still read real bars
  // before asking the model so its reversal and stop context are complete.
  if (!fast && s.tv && engine.historyLoader) {
    await Promise.all([...new Set([tf, '15m'])]
      .filter((t) => t !== '1m' && !s.liveTfs?.has(t))
      .map((t) => Promise.resolve(engine.historyLoader(symbol, t)).catch(() => null)));
  }
  const rr = strategyRewardRisk(strategy); // the book's rr field, else its rule text
  const printed = latestReversal(realBars(s, tf), s.mid);
  const reversal = printed && actsOnReversal(strategy) ? printed : null;
  const eng = engineSignal(s, tf, { rr, reversal });
  const tag = printed ? { side: printed.side, kind: printed.kind, label: reversalLabel(printed) } : null;
  const fallback = {
    symbol,
    tf,
    ...eng,
    confidence: reversal ? Math.max(s.confidence, 62) : s.confidence,
    summary: reversal
      ? `${reversalLabel(reversal)} on the ${tf} chart — engine-derived levels with the stop beyond the swept extreme.`
      : 'Engine-derived signal from live RSI, momentum, spread and session liquidity.',
    decimals: s.decimals,
    reversal: tag,
    simulated: true,
  };
  if (fallback.side === 'WAIT') Object.assign(fallback, { sl: null, tp: null, rr: null, slPips: null, tpPips: null });
  if (!aiReady(settings)) return fallback;
  try {
    const payload = { instrument: signalContext(s, tf, printed) };
    if (strategy) payload.strategy = strategy;
    if (rr) payload.targetRewardRisk = rr;
    const raw = await callSignalModel(settings, payload, fast ? { timeoutMs: SIGNAL_FAST_TIMEOUT_MS } : {});
    return { ...normalizeSignal(raw, s, tf, { rr }), reversal: tag, simulated: false };
  } catch (err) {
    return {
      ...fallback,
      ...(fast ? { fastFallback: true } : {}),
      aiError: fast ? `Fast mode: ${aiErrorText(settings, err)} Using the built-in engine signal.` : aiErrorText(settings, err),
    };
  }
}

// ── Active signal book ───────────────────────────────────────────────────────
// A generated LONG/SHORT signal stays "active" until live price touches its
// SL or TP, or until its FX/index market closes for the weekend. Active signals
// render on the Signals page and as level lines on the Charts page. TP/SL closes
// regenerate immediately; weekend closes wait for the market to reopen.

const SIGNALS_KEY = 'fxorbit-signals';
const MAX_CLOSED = 20;

let book = null;
let ticking = false;
let lastMarkSavedAt = 0;
const listeners = new Set();

function loadBook() {
  try {
    const raw = localStorage.getItem(SIGNALS_KEY);
    if (!raw) return { active: [], closed: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { active: [], closed: [] };
    const active = [];
    for (const sig of Array.isArray(parsed.active) ? parsed.active : []) {
      if (isLiveSignal(sig) && !active.some((s) => s.symbol === sig.symbol)) active.push(sig);
    }
    const closed = Array.isArray(parsed.closed) ? parsed.closed.filter(isOutcome) : [];
    return { active, closed };
  } catch { /* corrupted or unavailable — start fresh */ }
  return { active: [], closed: [] };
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
    confidence: result.confidence,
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
      setup: result.reversal ? 'reversal' : 'momentum',
      reversal: result.reversal?.kind ?? null,
      origin: result.simulated ? 'engine' : 'ai',
      confidence: result.confidence ?? null,
      tf: result.tf ?? null,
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

function outcomePips(sig, outcome, price) {
  if (outcome === 'tp') return sig.tpPips;
  // A stop fills at the market, so a gap past it costs more than the planned stop.
  if (outcome === 'sl') {
    const at = (((price - sig.entry) * (sig.side === 'LONG' ? 1 : -1)) / engine.pipFor(sig.symbol));
    return +Math.min(-sig.slPips, Number.isFinite(at) ? at : -sig.slPips).toFixed(1);
  }
  const pip = engine.pipFor(sig.symbol);
  const dir = sig.side === 'LONG' ? 1 : -1;
  return +(((price - sig.entry) * dir) / pip).toFixed(1);
}

async function closeSignal(sig, outcome, price, { regenerate: regenerateNext = true } = {}) {
  const st = state();
  // tickSignals walks a copy of the list across awaits; a signal closed by hand
  // meanwhile must not be closed and booked a second time.
  if (!st.active.some((s) => s.id === sig.id)) return null;
  const closed = { ...sig, status: outcome, exitPrice: price, pips: outcomePips(sig, outcome, price), closedAt: Date.now() };
  st.active = st.active.filter((s) => s.id !== sig.id);
  st.closed = [closed, ...st.closed].slice(0, MAX_CLOSED);
  const booked = engine.bookSignalOutcome(closed);
  emit();
  void sendAlert('signal_closed', { ...closed, exit: price, pnl: booked?.pnl ?? null, exitReason: booked?.exitReason ?? outcome });
  if (regenerateNext) await regenerate(sig);
  return closed;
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
  if (regenerateNext && (status === 'tp' || status === 'sl') && !symbolMarketClosed(sig.symbol).closed) await regenerate(sig);
  return closed;
}

const tradeOf = (sig) => engine.getTrades().find((t) => t.id === sig.id) ?? null;

export async function closeSignalManually(id) {
  const sig = state().active.find((s) => s.id === id);
  if (!sig) return null;
  if (sig.trade) {
    const t = tradeOf(sig);
    if (t?.status === 'open' && !engine.closeTradeManually(t)) return null; // no live price
    return t?.status === 'closed' ? finishFromTrade(sig, t, { regenerate: false }) : null;
  }
  const s = engine.getState(sig.symbol);
  const price = engine.lastLivePrice(s) ?? (finite(sig.lastPrice) ? sig.lastPrice : null);
  if (price == null) return null;
  return closeSignal(sig, 'manual', price, { regenerate: false });
}

// Re-entry guarded: regeneration may call the model for seconds, and ticks
// arrive on a 1s interval — overlapping runs would spam the provider.
export async function tickSignals() {
  if (ticking) return;
  ticking = true;
  try {
    let marksChanged = false;
    for (const sig of [...state().active]) {
      const s = engine.getState(sig.symbol);
      const livePrice = engine.lastLivePrice(s);
      if (sig.trade) {
        const t = tradeOf(sig);
        if (t?.status === 'closed') await finishFromTrade(sig, t);
        else if (!t && engine.bookReady !== false) discardSignal(sig.id); // its trade is gone: nothing to follow
        else if (livePrice != null && sig.lastPrice !== livePrice) {
          sig.lastPrice = livePrice; // the progress bar's mark; exits are the engine's
          sig.markedAt = Date.now();
          marksChanged = true;
        }
        continue;
      }
      const price = livePrice ?? (finite(sig.lastPrice) ? sig.lastPrice : null);
      if (price == null) {
        // A disabled pair can leave a legacy FX signal with no cached mark. It
        // cannot be scored honestly, so remove it rather than carry it all weekend.
        if (symbolMarketClosed(sig.symbol).closed) discardSignal(sig.id);
        continue;
      }
      // Not marked for a while (sleep, feed down, reload): the stop fills at its
      // level, as for trades (engine.checkTradeExits), not at the gapped price.
      const lastMark = Number(sig.markedAt) || Number(sig.createdAt) || 0;
      const unwatched = livePrice != null && lastMark > 0 && Date.now() - lastMark > UNWATCHED_MS;
      if (livePrice != null) sig.markedAt = Date.now();
      if (livePrice != null && sig.lastPrice !== livePrice) {
        sig.lastPrice = livePrice;
        marksChanged = true;
      }
      const shut = symbolMarketClosed(sig.symbol).closed;
      // Same exit rules as trades (engine.checkTradeExits): a real 1m wick counts
      // once the bar started after the signal was booked, the stop is assumed
      // first when one bar reaches both, a stop fills at the gapped price and a
      // target at its level.
      const m1 = livePrice != null && s?.liveTfs?.has('1m') ? s.candlesByTf.get('1m') : null;
      const bar = m1?.[m1.length - 1];
      const wick = bar && bar.time * 1000 >= (Number(sig.createdAt) || 0);
      const hi = wick ? Math.max(bar.high, price) : price;
      const lo = wick ? Math.min(bar.low, price) : price;
      const long = sig.side === 'LONG';
      const hitSl = long ? lo <= sig.sl : hi >= sig.sl;
      const hitTp = long ? hi >= sig.tp : lo <= sig.tp;
      // A stop is a market order and slips (engine.slippagePrice), as for trades.
      const slip = engine.slippagePrice(sig.symbol);
      const slFill = (unwatched ? sig.sl : long ? Math.min(price, sig.sl) : Math.max(price, sig.sl)) - (long ? slip : -slip);
      if (hitSl) await closeSignal(sig, 'sl', slFill, { regenerate: !shut });
      else if (hitTp) await closeSignal(sig, 'tp', sig.tp, { regenerate: !shut });
      else if (shut) await closeSignal(sig, 'weekend', price, { regenerate: false });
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
