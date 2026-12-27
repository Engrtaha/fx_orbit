import { useEffect, useRef, useState } from 'react';
import { timeAgo } from '../utils/time';
import { useToast } from '../utils/useToast';
import {
  Brain, ShieldCheck, FileText, Upload, Sparkles, X, AlertTriangle,
  Image as ImageIcon, Video, File as FileIcon, Trash2, Pencil, GitMerge, Star, Check, Layers, Clock, Grid3x3, FlaskConical, Plus,
} from 'lucide-react';
import { backtestCovers, backtestStrategy, engine, FORWARD_MIN_TRADES, SESSIONS, tfPeriodMs, TIMEFRAMES } from '../data/marketEngine';
import { fetchBacktestBars, fetchHighImpactEvents } from '../data/tvClient';
import { researchScan, scanBook, scanNote, scanOffers } from '../data/signalEngine';
import { swapCost } from '../data/costs';
import { loadVolCurve } from '../data/volCurve';
import { UNIVERSE, loadSettings, subscribeSettings } from '../data/settings';
import {
  ORIGINS, RESEARCHED, addStrategy, applyActive, armStrategy, bookDirections, findStrategy, forModel, fromModel, loadLibrary, mergeStrategies,
  normalizeStrategy, removeStrategy, saveLibrary, timeframeLabel, updateStrategy,
} from '../data/strategyBook';
import PriceChart from '../components/PriceChart';
import {
  downscale, parseJsonLoose, aiReady, aiChat, aiErrorText, aiSupportsVision, attachmentContent,
  fileKind, readFile, clipText, videoFrames,
} from '../utils/ai';
import { rrLabel, strategyMaxHoldMs } from '../utils/riskReward';
import { equitySeries, portfolioStats, sampleSeries } from '../utils/tradeStats';
import { EquityChart } from '../components/TradeCharts';
import { deflatedSharpe } from '../data/stats';

const MAX_FILES = 8;
const MAX_MB = 25;
const MAX_BYTES = MAX_MB * 1024 * 1024;

const KIND_ICON = {
  image: <ImageIcon size={13} />,
  video: <Video size={13} />,
  text: <FileText size={13} />,
  file: <FileIcon size={13} />,
};

let attachmentSeq = 0;
const sizeLabel = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Everything the model can actually read: pixels for images, sampled frames for
// video, raw text for documents. Anything else rides along as a label only.
async function readAttachment(file) {
  const kind = fileKind(file);
  const att = { id: `att-${(attachmentSeq += 1)}`, name: file.name, kind, size: file.size };
  if (kind === 'image') {
    const raw = await readFile(file);
    return { ...att, dataUrl: raw ? await downscale(raw) : null };
  }
  if (kind === 'video') {
    const raw = await readFile(file);
    return { ...att, frames: raw ? await videoFrames(raw) : [] };
  }
  if (kind === 'text') {
    return { ...att, text: clipText(await readFile(file, 'text')) };
  }
  return { ...att, unsupported: true };
}

const SYSTEM_PROMPT = [
  'You are FxOrbit, a senior quantitative strategy analyst inside a trading terminal.',
  'Analyze the trading strategy the user describes (text plus any attached screenshots, video frames, or document excerpts) and respond with ONLY a JSON object (no markdown) shaped:',
  '{"title":"short strategy name","pair":"best instrument symbol for it, e.g. XAU/USD",',
  '"analysis":["paragraph 1","paragraph 2"],"entryRules":["rule","rule","rule"],',
  '"riskRules":["rule","rule","rule"],"timeframes":["1m","5m"],"rr":4.5,"maxHoldHours":4,"setup":"reversal|trend|breakout|supertrend|keltner|smc|insidebar|donchian55|emapull|macd|squeeze|dip|sma50|measured|flag|flattop|abcd|flagtop|orb|friday|noise|weakclose"}',
  'Mirror the direction the user describes exactly: a strategy that buys dips is a LONG strategy — never describe it as short.',
  '"rr" is the reward:risk target the user states (1:4.5 → 4.5), null when none is stated. "maxHoldHours" is the planned hold horizon',
  '(archive context, not an automatic time stop), null when none is stated. "setup" is "smc" for ICT / smart-money strategies that wait for a liquidity sweep, a market structure shift and a retrace into a fair value gap or order block; "insidebar" for inside-bar breakouts; "reversal" for other strategies that enter on sweeps, rejections or exhaustion',
  'against the move, "supertrend" or "keltner" for strategies built on that indicator, "breakout" for strategies that enter when price closes beyond a recent range or channel, "trend" for other strategies that enter with the move.',
  '"timeframes" lists the chart timeframes the strategy actually trades on (choose from 1m, 5m, 15m, 1H, 4H, 1D);',
  'send an empty array or omit it when the strategy is not timeframe-specific.',
].join(' ');

const MERGE_PROMPT = [
  'You are FxOrbit, a senior quantitative strategy analyst inside a trading terminal.',
  'Merge the two strategies below into ONE book that preserves BOTH parents\' setups. Respond with ONLY a JSON object (no markdown) shaped:',
  '{"title":"short name for the merged book","pair":"single instrument symbol",',
  '"analysis":["paragraph 1","paragraph 2"],"entryRules":["rule"],"riskRules":["rule"],',
  '"timeframes":["1m","5m"],"rr":4.5,"maxHoldHours":4,"setup":"reversal|trend|breakout|supertrend|keltner|smc|insidebar|donchian55|emapull|macd|squeeze|dip|sma50|measured|flag|flattop|abcd|flagtop|orb|friday|noise|weakclose"}',
  'Keep EVERY rule that does not conflict, from BOTH parents: the merged book fires when EITHER parent\'s setup is fulfilled.',
  'When one parent trades long (bullish trend, green confirmation candle) and the other trades short (bearish trend, red confirmation candle), the merged book MUST contain BOTH a long setup and a short setup. Never reduce a two-sided book to one direction, and never copy only one parent.',
  'When two rules genuinely conflict, keep the stricter one and explain why in the analysis.',
  '"analysis" holds commentary; "entryRules" and "riskRules" hold the trade rules themselves.',
  '"timeframes" is the union of the timeframes either parent trades (choose from 1m, 5m, 15m, 1H, 4H, 1D);',
  'empty array when the merged book is not timeframe-specific.',
].join(' ');

// A symbol the user explicitly named outranks whatever pair the model picks.
function mentionedPair(text, snapshot) {
  const t = String(text).toLowerCase();
  const symbols = new Set(snapshot.map((s) => s.symbol));
  const mentioned = UNIVERSE.find((u) => t.includes(u.symbol.toLowerCase()))
    ?? (t.includes('gold') ? UNIVERSE.find((u) => u.symbol === 'XAU/USD') : null);
  return mentioned && symbols.has(mentioned.symbol) ? mentioned.symbol : null;
}

// A book may only trade an instrument the user has enabled in their universe.
function resolvePair(candidate, text, enabled, settings) {
  return mentionedPair(text, enabled)
    ?? (enabled.some((p) => p.symbol === candidate) ? candidate : null)
    ?? (enabled.some((p) => p.symbol === settings.defaultPair) ? settings.defaultPair : null)
    ?? enabled[0]?.symbol
    ?? 'EUR/USD';
}

function simulatedStrategy(text, snapshot) {
  const t = text.toLowerCase();
  const sweep = t.includes('liquidity') || t.includes('sweep') || t.includes('stop run') || t.includes('stop-run');
  const fvg = t.includes('fvg') || t.includes('fair value');
  const breakout = t.includes('breakout') || t.includes('break of structure') || t.includes('bos');
  const ema = t.includes('ema') || t.includes('moving average');
  const reversion = t.includes('reversal') || t.includes('mean reversion') || t.includes('inversion');
  const mentioned = mentionedPair(text, snapshot);
  const pair = mentioned ?? snapshot[0]?.symbol ?? 'EUR/USD';

  let title = 'Custom Price Action Strategy';
  if (sweep && (fvg || reversion)) title = 'Liquidity Sweep & Inversion FVG Reversal Strategy';
  else if (sweep) title = 'Liquidity Sweep Reversal Strategy';
  else if (fvg) title = 'Fair Value Gap Continuation Strategy';
  else if (breakout) title = 'Range Breakout Continuation Strategy';
  else if (ema) title = 'EMA Trend-Following Strategy';
  else if (reversion) title = 'Mean Reversion Strategy';

  const bias = engine.getState(pair)?.score >= 0 ? 'long' : 'short';
  return {
    title,
    pair,
    analysis: [
      sweep
        ? 'This strategy captures market reversals by identifying a liquidity sweep followed by a market structure shift and an inversion fair value gap. It seeks to enter when price stop-runs previous highs or lows, signalling displacement toward the opposite liquidity pool.'
        : 'This strategy aligns entries with the prevailing momentum stack while filtering chop through a structural bias check on the execution timeframe.',
      `The engine maps these rules onto the live ${pair} tape: setups are flagged as structure prints, confirmed against the 21-EMA momentum filter, and validated inside session liquidity windows before entry.`,
    ],
    entryRules: [
      sweep
        ? 'Wait for a stop-run sweeping buy-side or sell-side liquidity, then a market structure shift confirming displacement in the reversal direction'
        : `Trade only in the ${bias} direction while price holds the 21-EMA momentum envelope on the 15m chart`,
      sweep
        ? 'Enter on the retest of the inversion fair value gap left by the displacement candle — invalidation sits beyond the sweep wick'
        : 'Trigger on a momentum tick confirmed by a closed candle in the trade direction',
      'Skip setups when spread widens beyond 1.8× its rolling average or price sits mid-range with no liquidity reference',
      'One position at a time; wait for a closed candle before re-entering after a stop',
    ],
    riskRules: [
      sweep
        ? 'Stop loss beyond the wick of the liquidity sweep candle — never widen it'
        : 'Stop loss at 1.2× ATR(14) from entry — never widen it',
      sweep
        ? 'Take profit at the opposite-side liquidity pool; trail to break-even once the first pool is tagged'
        : 'Take profit at 2.4× ATR(14); trail the stop once price moves 1× ATR in favor',
      'Risk 0.5–1% of equity per trade; daily loss cap of 3%',
      'Time-stop: exit any trade still flat after 4 hours of stagnation',
    ],
    simulated: true,
  };
}

// "Reversal · R:R 1:4.5 · hold 4h" — the numbers the engine trades this book by.
const SETUP_LABEL = { reversal: 'Reversal', trend: 'Trend', breakout: 'Breakout', supertrend: 'SuperTrend', keltner: 'Keltner', smc: 'Smart money (ICT/SMC)', insidebar: 'Inside-bar breakout', donchian55: '55-bar breakout (Turtle)', emapull: 'EMA pullback', macd: 'MACD cross', squeeze: 'Bollinger squeeze', dip: 'Daily dip', sma50: 'Above the 50-bar average', measured: 'Trendline measured move', flag: 'Flag', flattop: 'Flat-top breakout', abcd: 'ABCD breakout', flagtop: 'Flag to the prior high', orb: 'Opening-range breakout', friday: 'Friday trade (VIX band)', noise: 'Noise-area momentum', weakclose: 'Weak-close reversal' };
// A setup that leaves on its own rule has no target (rules.SETUP_EXITS).
const OWN_EXIT = { dip: 'out on the first close above the bar before\'s high', sma50: 'out on the first close under the 50-bar average' };
const tradeSummary = (s) => [
  `${SETUP_LABEL[s.setup] ?? 'Trend'}${s.adxFilter && s.setup !== 'reversal' ? ' (ADX ≥ 20)' : ''}`,
  s.sessions?.length ? `${s.sessions.join(' + ')} only` : null,
  OWN_EXIT[s.setup] ?? (s.chandelier ? 'Chandelier trailing stop' : `R:R ${s.rr ? rrLabel(s.rr) : '1:2.5 (default)'}`),
  // No hold set: live trading and the backtest keep the trade until TP, SL or the weekend (strategyMaxHoldMs is null).
  s.holdHours ? `hold ${+s.holdHours}h` : 'no time limit',
  s.holdWeekend ? 'held over the weekend' : null,
].filter(Boolean).join(' · ');

const lines = (text) => String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);


// What the backtest ran on: anything that changes which trades the book takes.
const tradingSig = (s) => JSON.stringify([s.pair, s.timeframes, s.rr, s.holdHours, s.setup, !!s.adxFilter, !!s.chandelier, !!s.holdWeekend, s.sessions ?? [], s.entryRules, s.riskRules]);

const pct = (x) => `${Math.round((x ?? 0) * 100)}%`;
const signedR = (x) => `${x >= 0 ? '+' : ''}${(x ?? 0).toFixed(2)}R`;
// Win rate always next to the rate needed to break even at the R the trades
// made: 32% wins is a profit at 2.5R and a loss at 1R.
// The live paper record against the backtest's promise (marketEngine.forwardVerdict).
const forwardLine = (f) => {
  const live = `Forward test: ${f.n} live trade${f.n === 1 ? '' : 's'}, ${signedR(f.avgR)}/trade vs backtest ${signedR(f.expectedR ?? 0)}`;
  const when = f.disarmedAt ? ` ${new Date(f.disarmedAt).toISOString().slice(0, 10)}` : '';
  if (f.status === 'killed') return `${live} — live drawdown ${f.drawdownR}R is past its kill line (${f.killR}R, twice the worst it was tested through), disarmed${when}`;
  // On watch: more than half-way to the kill line.
  const watch = f.watch ? ` · on watch: drawdown ${f.drawdownR}R of a ${f.killR}R kill line` : '';
  if (f.status === 'below') return `${live} — well below it (z ${f.z}), disarmed${when}`;
  if (f.status === 'in-line') return `${live} — in line with it (z ${f.z})${watch}`;
  return `${live} — judged after ${FORWARD_MIN_TRADES}${watch}`;
};

// " · Dukascopy 2024-12-14 → 2026-12-14": which data, over how long.
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const backtestSpan = (b) => (b.from && b.to
  ? ` · ${b.source === 'dukascopy' ? 'Dukascopy' : 'TradingView'} ${day(b.from)} → ${day(b.to)}`
  : '');
const backtestLine = (b) => [
  `${b.count} trades`,
  `win ${pct(b.winRate)}${b.breakevenWinRate != null ? ` (breakeven ${pct(b.breakevenWinRate)})` : ''}`,
  `${signedR(b.avgR)}/trade`,
  `PF ${b.profitFactor}`,
  `max DD ${b.maxDrawdownR}R`,
  b.outOfSample ? `recent 30%: ${b.outOfSample.count} trades ${signedR(b.outOfSample.avgR)}` : null,
  b.swapModelled ? `costs ${signedR(-(b.avgCostR ?? 0))} spread+slippage, ${signedR(b.avgSwapR ?? 0)} swap per trade` : (b.avgCostR != null ? `costs ${signedR(-b.avgCostR)} spread+slippage per trade (no swap model)` : null),
  b.newsPause ? `news pause skipped ${b.newsPause.skipped} entr${b.newsPause.skipped === 1 ? 'y' : 'ies'} (archive from ${day(b.newsPause.from)}, covers ${b.newsPause.covered} trades)` : null,
  b.windows?.length ? `profitable in ${b.windows.filter((w) => w.avgR > 0).length}/${b.windows.length} periods` : null,
  b.monteCarlo?.runs ? `bad-luck DD (95%) ${b.monteCarlo.p95DrawdownR}R${b.monteCarlo.reliable ? '' : ' — under 200 trades, rough'}` : null,
].filter(Boolean).join(' · ');

// Heatmap of a parameter sweep: average R per cell after costs, the book's own
// setting outlined. Colour is backed by the number in every cell.
function SweepPanel({ sweep, book, onClose }) {
  if (sweep.running) return <p className="sweep-note">Sweeping 30 variants in the background…</p>;
  if (sweep.error) return <p className="sweep-note warn">Sweep failed: {sweep.error}</p>;
  const { rrs, stops, cells, trials } = sweep.result;
  const at = (rr, stop) => cells.find((c) => c.rr === rr && c.stop === stop);
  const max = Math.max(0.05, ...cells.map((c) => Math.abs(c.avgR)));
  const own = book.rr ?? 2.5;
  const good = cells.filter((c) => c.avgR > 0 && c.count >= 30).length;
  return (
    <div className="sweep">
      <div className="sweep-head">
        <b>Parameter sweep · {sweep.tf}</b>
        <button className="btn ghost xs" onClick={onClose} aria-label="Close sweep"><X size={12} /></button>
      </div>
      <table className="sweep-grid">
        <thead>
          <tr><th scope="col">stop × / R:R</th>{rrs.map((r) => <th key={r} scope="col">{r}</th>)}</tr>
        </thead>
        <tbody>
          {stops.map((stop) => (
            <tr key={stop}>
              <th scope="row">{stop}×</th>
              {rrs.map((rr) => {
                const c = at(rr, stop);
                const a = Math.min(1, Math.abs(c.avgR) / max);
                const bg = c.avgR >= 0 ? `rgba(45, 212, 167, ${0.08 + a * 0.45})` : `rgba(251, 75, 106, ${0.08 + a * 0.45})`;
                const mine = rr === own && stop === 1;
                return (
                  <td key={rr} className={mine ? 'own' : ''} style={{ background: bg }}
                    title={`R:R ${rr}, stop ${stop}× — ${c.count} trades, PF ${c.profitFactor}`}>
                    {c.avgR >= 0 ? '+' : ''}{c.avgR.toFixed(2)}
                    <span>{c.count}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sweep-note">
        Average R per trade after costs; small number = trades. {good} of {trials} cells made money on 30+ trades.
        A broad green patch around the outlined cell (the book's own rule) is a robust edge; a lone bright cell is luck.
        These {trials} variants are recorded as trials; the luck check counts them from this book's next backtest. Nothing was changed or armed.
      </p>
    </div>
  );
}

export default function StrategiesPage() {
  // Read once: the library may import a strategy saved before it existed, and
  // the active pointer is matched by id first, by title second.
  const [boot] = useState(() => {
    const list = loadLibrary();
    const s = loadSettings();
    const found = list.find((x) => x.id === s.activeStrategyId)
      ?? (s.activeStrategy ? list.find((x) => x.title === s.activeStrategy) : null);
    return { list, activeId: found?.id ?? '' };
  });
  const [tab, setTab] = useState('own');
  const [desc, setDesc] = useState('');
  const [files, setFiles] = useState([]); // {id, name, kind, size, dataUrl?|frames?|text?|unsupported}
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState(false);
  const [testingId, setTestingId] = useState(null);
  // The bridge's forward test of rules from Reddit and YouTube (server/rulesTrial.js); absent when it is off.
  const [trial, setTrial] = useState(null);
  // The strategy factory's pipeline (server/factory.js); absent until it has run.
  const [factory, setFactory] = useState(null);
  useEffect(() => {
    const base = (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
    fetch(`${base}/api/rules-trial`).then((r) => r.json()).then((t) => setTrial(t?.result ?? null)).catch(() => {});
    fetch(`${base}/api/factory`).then((r) => r.json()).then((f) => setFactory(f?.ok ? f : null)).catch(() => {});
  }, []);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);
  const [library, setLibrary] = useState(boot.list);
  const [activeId, setActiveId] = useState(boot.activeId);
  const [draft, setDraft] = useState(null); // analysed on request, not saved until asked
  const [mergeSel, setMergeSel] = useState([]);
  const [edit, setEdit] = useState(null); // {id,title,pair,analysis,entryRules,riskRules} as text
  const [toast, flash] = useToast(2600);
  const [pairs, setPairs] = useState(() => engine.getSnapshot());
  const [tf, setTf] = useState('15m');
  const [aiSymbol, setAiSymbol] = useState(() => engine.getSnapshot()[0]?.symbol ?? 'EUR/USD');
  const [finder, setFinder] = useState(null); // { symbol, running, done, total } | { symbol, rows } | { symbol, error }
  const [autoSet, setAutoSet] = useState(() => new Set(loadSettings().autoTrade));
  const fileRef = useRef(null);
  const aiS = loadSettings();
  const hasKey = aiReady(aiS);
  const visionOk = aiSupportsVision(aiS);

  useEffect(() => engine.subscribe((list) => setPairs(list)), []);
  // The engine can switch auto-trade off on an instrument that keeps losing.
  useEffect(() => subscribeSettings((s) => setAutoSet(new Set(s.autoTrade))), []);
  // The engine records forward tests (and may disarm a book) on its own.
  useEffect(() => {
    const reload = () => setLibrary(loadLibrary());
    window.addEventListener('fxorbit-strategies', reload);
    return () => window.removeEventListener('fxorbit-strategies', reload);
  }, []);

  // The engine loads the universe after mount, so the raw selection can name a
  // pair the user has disabled — resolve it against the live snapshot instead.
  const genSymbol = pairs.some((p) => p.symbol === aiSymbol)
    ? aiSymbol
    : (pairs.some((p) => p.symbol === loadSettings().defaultPair)
      ? loadSettings().defaultPair
      : pairs[0]?.symbol ?? aiSymbol);

  const active = findStrategy(library, activeId);
  const chartPair = pairs.find((p) => p.symbol === (edit?.pair ?? active?.pair)) ?? pairs[0];


  // Every library mutation goes through here so localStorage and the engine's
  // execution list can never drift apart.
  const write = (next) => {
    setLibrary(saveLibrary(next));
    engine.syncStrategies(next);
    return next;
  };

  const toggleAuto = (sym) => {
    engine.setAutoTrade(sym, !autoSet.has(sym));
    setAutoSet(new Set(loadSettings().autoTrade));
  };

  const activate = (id) => {
    setActiveId(id);
    applyActive(library, id);
    const s = findStrategy(library, id);
    flash(s ? `“${s.title}” is now the active strategy` : 'Active strategy cleared');
  };

  // A researched book is added once: its id is fixed, so a second click (or
  // "Add all") leaves the user's copy, with its edits and backtest, alone.
  const addResearched = (items) => {
    const have = new Set(loadLibrary().map((b) => b.id));
    const fresh = items.filter((r) => !have.has(r.id));
    if (!fresh.length) return;
    write(fresh.reduceRight((list, r) => addStrategy(list, { ...r.book, id: r.id }), loadLibrary()));
    flash(fresh.length === 1 ? `“${fresh[0].book.title}” added to your library: backtest it before arming` : `${fresh.length} researched strategies added: backtest each before arming`);
  };

  const saveDraft = (andActivate) => {
    const saved = normalizeStrategy(draft);
    const next = write(addStrategy(library, saved));
    if (andActivate) {
      setActiveId(saved.id);
      applyActive(next, saved.id);
    }
    setDraft(null);
    setFiles([]);
    setDesc('');
    flash(andActivate
      ? `“${saved.title}” saved and set active`
      : `“${saved.title}” saved — your active strategy is unchanged`);
  };

  const startEdit = (s) => setEdit({
    id: s.id,
    title: s.title,
    pair: s.pair,
    timeframes: [...(s.timeframes ?? [])],
    rr: s.rr ?? '',
    holdHours: s.holdHours ?? '',
    setup: s.setup ?? 'trend',
    adxFilter: !!s.adxFilter,
    chandelier: !!s.chandelier,
    holdWeekend: !!s.holdWeekend,
    sessions: [...(s.sessions ?? [])],
    analysis: s.analysis.join('\n'),
    entryRules: s.entryRules.join('\n'),
    riskRules: s.riskRules.join('\n'),
  });

  const saveEdit = () => {
    const before = library.find((s) => s.id === edit.id);
    const next0 = updateStrategy(library, edit.id, {
      title: edit.title,
      pair: edit.pair,
      timeframes: edit.timeframes,
      // An emptied box is a choice — "use the engine default" — so it saves as
      // null rather than falling back to whatever the rule text says.
      rr: edit.rr === '' ? null : Number(edit.rr),
      holdHours: edit.holdHours === '' ? null : Number(edit.holdHours),
      setup: edit.setup,
      adxFilter: edit.adxFilter,
      chandelier: edit.chandelier,
      holdWeekend: edit.holdWeekend,
      sessions: edit.sessions,
      analysis: lines(edit.analysis),
      entryRules: lines(edit.entryRules),
      riskRules: lines(edit.riskRules),
    });
    // A changed trading rule makes the last backtest describe a different book:
    // drop it and disarm, so the new rule is tested before it trades.
    const after = next0.find((s) => s.id === edit.id);
    const changed = before && tradingSig(before) !== tradingSig(after);
    const next = write(changed
      ? next0.map((s) => (s.id === edit.id ? { ...s, backtest: null, armed: false } : s))
      : next0);
    if (edit.id === activeId) applyActive(next, activeId); // keep the mirror other pages read in step
    setEdit(null);
    flash(changed && before.armed ? 'Strategy updated — disarmed until it passes a new backtest' : 'Strategy updated');
  };

  // One book's backtest on the bridge's history, with every cost and filter
  // live trading applies. Shared by arming and the combined test.
  // Bars, news and every cost the live engine charges: one setup for the
  // backtest and the parameter sweep, so both test the same thing.
  const backtestInputs = async (s) => {
    const tf = s.timeframes?.[0] ?? '15m';
    const cfg = loadSettings();
    const [{ candles: bars, source, warning }, events] = await Promise.all([
      fetchBacktestBars(cfg.tvBackendUrl, s.pair, tf, { deep: !!cfg.backtestDeepHistory }),
      fetchHighImpactEvents(cfg.tvBackendUrl),
      loadVolCurve(), // the Friday trade reads VIX over VIX3M
    ]);
    const def = engine.defs.get(s.pair);
    const pip = engine.pipFor(s.pair);
    const opts = {
      spread: (def?.spread ?? 0) * pip,
      minRisk: Math.max(3, 2 * (def?.spread ?? 0)) * pip, // the live stop floor (engine.minStopPips)
      slippage: engine.slippagePrice(s.pair),
      closesWeekend: !def?.alwaysOpen,
      // The book's time stop, in bars of its timeframe, as live trading applies it.
      maxBars: strategyMaxHoldMs(s) ? Math.max(1, Math.round(strategyMaxHoldMs(s) / tfPeriodMs(tf))) : Infinity,
      criteria: { minTrades: cfg.backtestMinTrades, minProfitFactor: cfg.backtestMinProfitFactor, minPositiveWindows: cfg.backtestMinWindows ?? 3 },
      news: { events, currencies: [def?.base, def?.quote].filter(Boolean), minutes: Number(cfg.newsBlackoutMin) || 0 },
    };
    const swapOpts = { rates: cfg.policyRates, markup: cfg.swapMarkupPct };
    return { tf, bars, source, warning, def, opts, swapOpts };
  };

  const runBacktest = async (s) => {
    const { tf, bars, source, warning, def, opts, swapOpts } = await backtestInputs(s);
    const { trades, ...stats } = backtestStrategy(s, bars, {
      ...opts,
      swap: (side, price, from, to) => swapCost(def, side, price, from, to, swapOpts),
    });
    return { trades, stats, tf, bars, source, warning };
  };

  // Parameter sweep (F6): off the main thread, never arms or edits the book;
  // its cells are recorded as trials for the deflated Sharpe.
  const [sweep, setSweep] = useState(null); // { id, running } | { id, result, tf } | { id, error }
  const runSweep = async (s) => {
    setSweep({ id: s.id, running: true });
    try {
      const { tf, bars, def, opts, swapOpts } = await backtestInputs(s);
      const worker = new Worker(new URL('../data/sweepWorker.js', import.meta.url), { type: 'module' });
      const result = await new Promise((resolve, reject) => {
        worker.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.result));
        worker.onerror = (e) => reject(new Error(e.message || 'sweep worker failed'));
        // Functions cannot be sent to a worker; it rebuilds the swap model.
        const { criteria, news, ...plain } = opts;
        worker.postMessage({ id: s.id, book: s, candles: bars, opts: { ...plain, criteria, news }, swapDef: def ?? null, swapOpts });
      }).finally(() => worker.terminate());
      const next = loadLibrary().map((x) => (x.id === s.id ? { ...x, sweepTrials: (Number(x.sweepTrials) || 0) + result.trials } : x));
      write(next);
      setSweep({ id: s.id, result, tf });
    } catch (err) {
      setSweep({ id: s.id, error: String(err?.message ?? err) });
    }
  };

  // Arming runs the book's own rule over its timeframe's history first
  // (backtestStrategy, years of bars where Dukascopy has them) and arms only on
  // a pass of the gate in Settings → backtest criteria, after every cost.
  // The armed books (else every book with a passing backtest) replayed together.
  const [together, setTogether] = useState(null);
  const testTogether = async () => {
    const armed = library.filter((s) => s.armed);
    const books = armed.length ? armed : library.filter((s) => s.backtest?.passed);
    if (books.length < 2) { flash('Arm (or pass a backtest on) at least two strategies to test them together'); return; }
    setTogether({ running: true });
    try {
      const streams = [];
      for (const s of books) {
        const { trades } = await runBacktest(s);
        streams.push({ id: s.id, title: s.title, symbol: s.pair, trades });
      }
      setTogether({ ...portfolioStats(streams), titles: books.map((s) => s.title), basis: armed.length ? 'armed' : 'passing' });
    } catch (err) {
      setTogether(null);
      flash(`Combined test needs the bridge's history (${err.message})`);
    }
  };

  const toggleArm = async (s) => {
    if (s.armed) {
      write(armStrategy(loadLibrary(), s.id, false));
      flash(`“${s.title}” disarmed`);
      return;
    }
    if (testingId) return;
    setTestingId(s.id);
    try {
      const cfg = loadSettings();
      if (cfg.backtestDeepHistory) flash(`Backtesting “${s.title}” — the first download of long ${s.pair} history can take a few minutes`);
      const { trades, stats, tf, bars, source, warning } = await runBacktest(s);
      const curve = sampleSeries(equitySeries(trades.map((t) => ({ t: t.time, r: t.R }))));
      // How many times this book (any revision) has been backtested: after the
      // first, its recent-30% check has been seen and edited against.
      const runs = (Number(s.backtestRuns) || 0) + 1;
      // Every backtest of this book and every cell of a parameter sweep on it
      // is a trial: the deflated Sharpe says how likely the edge is real anyway.
      const trials = runs + (Number(s.sweepTrials) || 0);
      const dsr = deflatedSharpe(trades.map((t) => t.R), trials);
      const backtest = { ...stats, at: Date.now(), tf, pair: s.pair, runs, source, warning, from: bars[0]?.time ?? null, to: bars.at(-1)?.time ?? null, recent: trades.slice(-5), curve, dsr };
      // The library as it is now: the fetch took seconds and the page stayed usable.
      // Only onto the book that was tested: rules edited during the fetch make
      // this result describe another book, so it is dropped.
      const current = loadLibrary();
      const now = current.find((x) => x.id === s.id);
      if (!now || tradingSig(now) !== tradingSig(s)) {
        flash(`“${s.title}” changed while it was backtested — run Auto-trade again`);
        return;
      }
      write(current.map((x) => (x.id === s.id ? { ...x, backtest, armed: backtest.passed, forward: null, backtestRuns: runs } : x)));
      flash(backtest.passed
        ? `“${s.title}” armed — backtest ${backtestLine(backtest)}`
        : `“${s.title}” not armed — the backtest ${backtest.reason}`);
    } catch (err) {
      flash(`“${s.title}” not armed — the backtest needs the bridge's history (${err.message})`);
    } finally {
      setTestingId(null);
    }
  };

  const removeOne = (s) => {
    if (!window.confirm(`Delete “${s.title}”? Its backtest, forward test and armed state are deleted with it.`)) return;
    const next = write(removeStrategy(library, s.id));
    if (s.id === activeId) {
      setActiveId('');
      applyActive(next, '');
    }
    setMergeSel((sel) => sel.filter((id) => id !== s.id));
    flash(`“${s.title}” deleted`);
  };

  const toggleMerge = (id) => setMergeSel((sel) => (
    sel.includes(id) ? sel.filter((x) => x !== id) : [...sel.slice(-1), id]
  ));

  const runMerge = async () => {
    const picked = mergeSel.map((id) => findStrategy(library, id)).filter(Boolean);
    if (picked.length !== 2) return;
    const [a, b] = picked;
    setMerging(true);
    setError(null);
    try {
      const settings = loadSettings();
      let merged = mergeStrategies(a, b);
      let note = '';
      if (aiReady(settings)) {
        // The model writes the merged book; the deterministic union is the floor
        // under it, so a dead or unparsable reply still merges the two.
        try {
          const text = await aiChat(settings, [
            { role: 'system', content: MERGE_PROMPT },
            { role: 'user', content: `Strategy A:\n${JSON.stringify(forModel(a), null, 1)}\n\nStrategy B:\n${JSON.stringify(forModel(b), null, 1)}` },
          ], { temperature: 0.1, json: true });
          const parsed = parseJsonLoose(text);
          const modelBook = parsed ? normalizeStrategy(fromModel(parsed)) : null;
          // A reply that collapses a long-only + short-only pair into one side
          // would delete half the user's strategy, so it is rejected and the
          // full union is kept instead.
          const parentDirs = new Set([...bookDirections(a), ...bookDirections(b)]);
          const outDirs = new Set(modelBook ? bookDirections(modelBook) : []);
          const lostSide = parentDirs.has('bull') && parentDirs.has('bear')
            && !(outDirs.has('bull') && outDirs.has('bear'));
          if (modelBook?.entryRules.length && !lostSide) {
            merged = normalizeStrategy({
              ...merged,
              ...fromModel(modelBook),
              id: merged.id,
              parents: [a.id, b.id],
              origin: 'merged',
              pair: resolvePair(modelBook.pair, '', pairs.length ? pairs : engine.getSnapshot(), settings),
            });
          } else if (lostSide) {
            note = ' — the model kept only one direction, so both parents\' rules were unioned instead';
          } else {
            note = ' — the model reply was unreadable, so the rules were unioned instead';
          }
        } catch {
          note = ' — model unreachable, so the rules were unioned instead';
        }
      }
      // The model call takes up to a minute while Delete/Disarm stay clickable;
      // writing the list captured before it would bring those changes back.
      write(addStrategy(loadLibrary(), merged));
      setMergeSel([]);
      flash(`“${merged.title}” saved${note} — set it active when you are ready`);
    } catch (err) {
      setError(err.message || 'Merge failed. Check your AI model settings.');
    } finally {
      setMerging(false);
    }
  };

  const pickFiles = async (list) => {
    // Copy before any await: the input's FileList is emptied the moment its value resets.
    const picked = [...(list ?? [])];
    if (!picked.length) return;
    const room = Math.max(0, MAX_FILES - files.length);
    const kept = [];
    const skipped = [];
    for (const file of picked) {
      if (file.size > MAX_BYTES) {
        skipped.push(`${file.name} is ${sizeLabel(file.size)} (limit ${MAX_MB} MB)`);
      } else if (kept.length >= room) {
        skipped.push(room === 0 ? `the ${MAX_FILES}-file limit is already full` : `only ${room} more fit under the ${MAX_FILES}-file limit`);
        break;
      } else {
        kept.push(file);
      }
    }
    if (skipped.length) setError(`Not attached — ${skipped.join('; ')}`);
    if (!kept.length) return;
    const prepared = await Promise.all(kept.map(readAttachment));
    setFiles((prev) => [...prev, ...prepared].slice(0, MAX_FILES));
  };

  const analyze = async () => {
    if (!desc.trim() || busy) return;
    setBusy(true);
    setError(null);
    const settings = loadSettings();
    try {
      if (aiReady(settings)) {
        // Text-only local models reject image parts, so pixels are dropped for them.
        const content = attachmentContent(
          `Analyze this trading strategy:\n\n${desc}`,
          files,
          { vision: aiSupportsVision(settings) },
        );
        const text = await aiChat(settings, [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content },
        ], { json: true });
        const parsed = parseJsonLoose(text);
        if (!parsed) throw new Error('Could not parse the model response.');
        setDraft(normalizeStrategy({
          ...fromModel(parsed),
          pair: resolvePair(parsed.pair, desc, pairs.length ? pairs : engine.getSnapshot(), settings),
          origin: 'ai',
          simulated: false,
        }));
      } else {
        await new Promise((r) => setTimeout(r, 1400));
        setDraft(normalizeStrategy({ ...simulatedStrategy(desc, pairs), origin: 'ai', simulated: true }));
      }
    } catch (err) {
      setError(aiErrorText(settings, err) || 'Analysis failed. Check your AI model settings.');
    } finally {
      setBusy(false);
    }
  };

  // Every rule the app has, on this instrument's saved history, long and short
  // apart (signalEngine.researchScan): only what passes is offered as a book.
  const runFinder = async () => {
    const symbol = genSymbol;
    setFinder({ symbol, running: true });
    try {
      const rows = await researchScan(symbol, { onProgress: (done, total) => setFinder({ symbol, running: true, done, total }) });
      setFinder(rows.length ? { symbol, rows } : { symbol, error: 'The bridge sent no history for this instrument.' });
    } catch (err) {
      setFinder({ symbol, error: String(err?.message ?? err) });
    }
  };
  const found = finder?.rows && finder.symbol === genSymbol ? finder.rows : null;
  const offers = found ? scanOffers(found) : [];
  const signedR = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;
  // With some 78 results a scan, the best reaches t 2 to 2.5 by luck alone (scanNote).
  const evidence = (r) => (+r.t.toFixed(1) >= 3 && r.held.avgR > 0 ? 'strong' : +r.t.toFixed(1) >= 2 ? 'possible' : 'weak'); // on t as the table shows it
  // The same rule, timeframe and side as a book already in the library.
  const inLibrary = (r) => library.some((b) => b.pair === genSymbol && b.timeframes?.[0] === r.tf && b.setup === r.setup
    && (b.directions ?? []).includes(r.side === 'LONG' ? 'bull' : 'bear'));

  return (
    <div className="page strat-page">
      <p className="strat-lead rise">Bring your own strategy, or find the rules that have paid on a market's own history</p>

      <div className="seg-tabs rise">
        <button className={`seg-tab${tab === 'own' ? ' active' : ''}`} onClick={() => setTab('own')}>
          <FileText size={14} /> My Own Strategy
        </button>
        <button className={`seg-tab${tab === 'ai' ? ' active' : ''}`} onClick={() => setTab('ai')}>
          <Brain size={14} /> Market Strategy
        </button>
      </div>

      {tab === 'own' ? (
        <section
          className={`panel strat-input rise${drag ? ' dragging' : ''}`}
          style={{ animationDelay: '60ms' }}
          onDragOver={(e) => { e.preventDefault(); if (!drag) setDrag(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pickFiles(e.dataTransfer.files); }}
        >
          <div className="panel-head">
            <span className="panel-title"><FileText size={14} /> Describe Your Strategy</span>
            <span className="panel-sub">{files.length}/{MAX_FILES} attached</span>
          </div>
          <textarea
            aria-label="Describe your strategy"
            className="inp strat-desc"
            placeholder="e.g. liquidity sweep of buy side, inverse fair value gap on inversion, stop loss on the sweep wick, take profit at opposite-side liquidity…"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
          <div className="attach-row">
            <div className="attach-label">
              <span className="k">Upload screenshots, videos, or documents</span>
              <span className="sub">optional · several at once · up to {MAX_MB} MB each · drag &amp; drop works too</span>
            </div>
            <div className="attach-actions">
              {files.length > 0 && (
                <button className="btn ghost sm" onClick={() => { setFiles([]); setError(null); }}>
                  <Trash2 size={13} /> Clear
                </button>
              )}
              <button className="btn ghost sm" disabled={files.length >= MAX_FILES} onClick={() => fileRef.current?.click()}>
                <Upload size={13} /> Add Files
              </button>
            </div>
          </div>
          {files.length > 0 && (
            <div className="file-chips">
              {files.map((f) => {
                const thumb = f.dataUrl ?? f.frames?.[0];
                const detail = f.kind === 'video'
                  ? `${f.frames?.length ?? 0} frame${f.frames?.length === 1 ? '' : 's'} sampled`
                  : f.kind === 'text' ? 'text read' : f.kind === 'image' ? 'image' : 'not readable';
                return (
                  <span key={f.id} className={`file-chip kind-${f.kind}`}>
                    {thumb ? <img src={thumb} alt="" /> : KIND_ICON[f.kind]}
                    <span className="chip-name">{f.name}</span>
                    <span className="chip-meta">{sizeLabel(f.size)} · {detail}</span>
                    {f.unsupported && <b className="chip-badge">not sent</b>}
                    <button onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))} title="Remove file">
                      <X size={12} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
          <div className="btn-row">
            <button className="btn primary" disabled={!desc.trim() || busy} onClick={analyze}>
              <Sparkles size={15} /> {busy ? 'Analyzing strategy…' : 'Analyze Strategy with AI'}
            </button>
          </div>
          {!hasKey && (
            <p className="ai-note">No AI API key configured — analysis runs in simulated mode. Add a key in Settings for real strategy analysis.</p>
          )}
          {hasKey && !visionOk && files.some((f) => f.kind === 'image' || f.kind === 'video') && (
            <p className="ai-note">Your current model is text-only — screenshots and video frames stay on this machine, but document text is still analyzed.</p>
          )}
          {error && <p className="ai-error"><AlertTriangle size={13} /> {error}</p>}
          {busy && (
            <div className="ai-shimmer">
              <div className="sh-line w60" /><div className="sh-line w90" /><div className="sh-line w40" />
            </div>
          )}
          {drag && (
            <div className="drop-hint"><Upload size={16} /> Drop pictures, videos, or files to attach</div>
          )}
        </section>
      ) : (
        <section className="panel strat-input rise" style={{ animationDelay: '60ms' }}>
          <div className="panel-head">
            <span className="panel-title"><Brain size={14} /> Strategy Finder</span>
            <span className="panel-sub">every rule, tested on this market's history — no key required</span>
          </div>
          <div className="gen-bar">
            <div className="field">
              <label>Instrument</label>
              <select aria-label="Instrument" className="inp" value={genSymbol} onChange={(e) => setAiSymbol(e.target.value)}>
                {pairs.map((p) => <option key={p.symbol} value={p.symbol}>{p.symbol} · {p.group}</option>)}
              </select>
            </div>
            <button className="btn primary" disabled={!!finder?.running} onClick={runFinder}>
              <FlaskConical size={14} /> {finder?.running ? `Testing… ${finder.done ?? 0}/${finder.total ?? ''}` : `Find what passes on ${genSymbol}`}
            </button>
            <button className={`btn ${autoSet.has(genSymbol) ? 'warn' : 'ghost'}`} onClick={() => toggleAuto(genSymbol)}
              title="Separate from the finder: opens a paper trade from each AI signal on this instrument (Signals page).">
              <ShieldCheck size={14} />
              {autoSet.has(genSymbol) ? 'Signal auto-trade ON — switch off' : 'Auto-trade signals'}
            </button>
          </div>
          {!finder && (
            <p className="ai-note">
              Runs each rule the app knows on {genSymbol}, long and short apart, on 1H, 4H and daily bars over the longest history there is,
              with spread, slippage, financing and the stop floor as live. Only results that pass the backtest gate are offered.
            </p>
          )}
          {finder?.error && finder.symbol === genSymbol && <p className="ai-error"><AlertTriangle size={13} /> {finder.error}</p>}
          {found && (
            <>
              <p className="ai-note">
                {offers.length
                  ? `${offers.length} of ${found.length} results pass on ${genSymbol}. Use one to save it as a book; Auto-trade on its card then runs the full backtest before it can trade.`
                  : `Nothing passes on ${genSymbol}: ${found.length} results tested. The closest are shown, and are not offered as books.`}
              </p>
              <table className="ww-table">
                <thead>
                  <tr><th>Rule</th><th>TF</th><th>Side</th><th>Trades</th><th>Won</th><th>R a trade</th><th>t</th><th>Recent 30%</th><th>History</th><th>Evidence</th><th /></tr>
                </thead>
                <tbody>
                  {(offers.length ? offers : found.filter((r) => r.count >= 30).slice(0, 3)).map((r) => (
                    <tr key={`${r.tf}-${r.setup}-${r.side}`}>
                      <td>{r.name}</td><td>{r.tf}</td><td>{r.side}</td><td>{r.count}</td>
                      <td>{Math.round(r.winRate * 100)}%</td>
                      <td className={r.avgR > 0 ? 'up' : 'dn'}>{signedR(r.avgR)}</td>
                      <td>{r.t.toFixed(1)}</td>
                      <td className={r.held.avgR > 0 ? 'up' : 'dn'}>{r.held.count ? `${signedR(r.held.avgR)} (${r.held.count})` : '—'}</td>
                      <td>{r.days >= 730 ? `${(r.days / 365.25).toFixed(1)} y` : `${r.days} d`}</td>
                      <td className={evidence(r) === 'strong' ? 'up' : ''} title="strong: t 3 or more and the recent 30% made money. possible: t 2 to 3, within reach of luck. weak: under 2.">{evidence(r)}</td>
                      <td>{offers.length > 0 && (inLibrary(r) ? <span className="dim">in library</span> : (
                        <button className="btn ghost xs" onClick={() => setDraft(normalizeStrategy(scanBook(genSymbol, r, found.length)))}>
                          <Layers size={12} /> Use
                        </button>
                      ))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="ai-note">{scanNote(found)}</p>
            </>
          )}
          {error && <p className="ai-error"><AlertTriangle size={13} /> {error}</p>}
        </section>
      )}

      {draft && (
        <section className="panel strat-draft rise">
          <div className="draft-head">
            <span className="draft-tag"><Sparkles size={12} /> New analysis</span>
            <h3>{draft.title}</h3>
            <span className="draft-pair">{draft.pair}</span>
            {draft.simulated && <span className="draft-sim">simulated read</span>}
          </div>
          <p className="draft-sum">{draft.analysis[0]}</p>
          <p className="strat-tfs"><Layers size={12} /> {tradeSummary(draft)} — edit after saving to change.</p>
          {draft.timeframes.length > 0 && (
            <p className="strat-tfs">
              <Clock size={12} /> Generates trades on the {timeframeLabel(draft.timeframes)} timeframe{draft.timeframes.length > 1 ? 's' : ''} only —
              signals for this strategy are produced there, not on other timeframes.
            </p>
          )}
          <div className="strat-cols">
            <div className="ai-block">
              <div className="k">Entry rules</div>
              <ul className="rule-list">{draft.entryRules.map((r, i) => <li key={`${i}-${r}`}>{r}</li>)}</ul>
            </div>
            <div className="ai-block">
              <div className="k">Risk rules</div>
              <ul className="rule-list">{draft.riskRules.map((r, i) => <li key={`${i}-${r}`}>{r}</li>)}</ul>
            </div>
          </div>
          <div className="draft-actions">
            <button className="btn primary sm" onClick={() => saveDraft(true)}><Star size={13} /> Use this one</button>
            <button className="btn ghost sm" onClick={() => saveDraft(false)}>
              <Check size={13} /> Save{active ? `, keep “${active.title}”` : ''}
            </button>
            <button className="btn ghost sm" onClick={() => setDraft(null)}><X size={13} /> Discard</button>
          </div>
          <p className="draft-note">Nothing is saved or switched until you choose — your current setup stays exactly as it is.</p>
        </section>
      )}

      <section className="panel strat-lib-panel rise" style={{ animationDelay: '75ms' }}>
        <div className="panel-head">
          <span className="panel-title"><FlaskConical size={14} /> Researched strategies</span>
          <span className="panel-sub">tested on up to 19 years of saved history, after costs</span>
          <button className="btn ghost sm" onClick={() => addResearched(RESEARCHED)} disabled={RESEARCHED.every((r) => library.some((b) => b.id === r.id))}>
            <Plus size={13} /> Add all
          </button>
        </div>
        <p className="draft-note">
          22 rule families were tested on 47 instruments. These are the ones with something to show; nothing held up on FX.
          “Supported” is evidence, not proof, and “unproven” means a forward test. Each must pass its own backtest here before it can be armed.
        </p>
        <div className="strat-lib">
          {RESEARCHED.map((r) => {
            const added = library.some((b) => b.id === r.id);
            return (
              <article key={r.id} className="strat-card">
                <div className="strat-card-top">
                  <span className={`origin-chip ${r.grade === 'supported' ? 'ai' : 'merged'}`}>{r.grade === 'supported' ? 'Supported' : 'Unproven'}</span>
                </div>
                <h3 className="strat-card-title">{r.book.title}</h3>
                <div className="strat-card-meta">
                  <b className="pair">{r.book.pair}</b>
                  <span className="tfs">{r.book.timeframes[0]}</span>
                  <span>{SETUP_LABEL[r.book.setup]}</span>
                  <span>{OWN_EXIT[r.book.setup] ?? (r.book.chandelier ? 'trailing stop' : `R:R ${rrLabel(r.book.rr)}`)}</span>
                  {r.book.holdWeekend && <span>held over the weekend</span>}
                </div>
                <p className="strat-card-sum">{r.book.entryRules[0]}</p>
                <p className="strat-card-bt">{r.evidence}</p>
                <button className="btn ghost sm" onClick={() => addResearched([r])} disabled={added}>
                  {added ? 'In your library' : <><Plus size={13} /> Add to library</>}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {factory?.tested > 0 && (
        <section className="panel rise">
          <div className="panel-head">
            <span className="panel-title"><FlaskConical size={14} /> Strategy factory</span>
            <span className="panel-sub">{factory.tested} of {factory.cells ?? '?'} cells tested · {factory.candidates.length} candidates · updated {new Date(factory.updatedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC</span>
          </div>
          <p className="draft-note">
            Every setup on every instrument and timeframe with saved history, each way, backtested once with this page&apos;s costs. The court: {factory.court}.
            With this many cells tried, about {factory.byLuck} would pass the t test by luck alone, so a candidate is not a strategy: its forward record
            (trades since the day it was tested) decides, and nothing here is armed.
          </p>
          <div className="table-scroll">
            <table className="watch">
              <thead>
                <tr><th>Candidate</th><th>Trades</th><th>Won</th><th>R a trade</th><th>t</th><th>Profit factor</th><th>Forward trades</th><th>Forward R</th><th>State</th></tr>
              </thead>
              <tbody>
                {factory.candidates.map((c) => (
                  <tr key={c.id}>
                    <td>{c.id.split('|').join(' · ')}</td>
                    <td>{c.n}</td>
                    <td>{c.win != null ? `${Math.round(c.win * 100)}%` : '—'}</td>
                    <td className="up">{c.avgR?.toFixed(2)}</td>
                    <td>{c.t?.toFixed(1)}</td>
                    <td>{c.pf ?? '—'}</td>
                    <td>{c.fwd?.n ?? 0}</td>
                    <td className={c.fwd?.n ? (c.fwd.sumR > 0 ? 'up' : 'dn') : ''}>{c.fwd?.n ? c.fwd.sumR.toFixed(1) : '—'}</td>
                    <td>{c.status ?? 'forward'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {trial && (
        <section className="panel rise">
          <div className="panel-head">
            <span className="panel-title"><FlaskConical size={14} /> Rules on trial</span>
            <span className="panel-sub">from Reddit and YouTube, on the real market since {trial.since}; bars through {trial.through}</span>
          </div>
          <p className="draft-note">
            Each rule runs as its author states it on every new day's 1-minute bars, with that minute's real spread. The rules were fixed on 2026-12-22,
            the last day of their two-year backtest, so this is their record on days nobody had seen. R is the result in units of the risk taken,
            after costs. Nothing here opens a position; a rule that holds up becomes a strategy you can arm.
          </p>
          <div className="table-scroll">
            <table className="watch">
              <thead>
                <tr><th>Rule</th><th>Its author's claim</th><th>Backtest R</th><th>Trades</th><th>Won</th><th>R a trade</th><th>Total R</th></tr>
              </thead>
              <tbody>
                {trial.rules.map((r) => (
                  <tr key={r.id} title={r.rows.map((m) => `${m.market}: ${m.n} trades${m.n ? `, ${m.sumR}R` : ''}`).join(' · ')}>
                    <td>{r.name}<span className="panel-sub"> · {r.source}</span></td>
                    <td>{r.claim}</td>
                    <td className={r.backtest?.avgR > 0 ? 'up' : 'dn'}>{r.backtest ? r.backtest.avgR.toFixed(2) : '—'}</td>
                    <td>{r.n}</td>
                    <td>{r.n ? `${r.win}%` : '—'}</td>
                    <td className={r.n ? (r.avgR > 0 ? 'up' : 'dn') : ''}>{r.n ? r.avgR.toFixed(2) : '—'}</td>
                    <td className={r.n ? (r.sumR > 0 ? 'up' : 'dn') : ''}>{r.n ? r.sumR.toFixed(1) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {library.length > 0 && (
        <section className="panel strat-lib-panel rise" style={{ animationDelay: '90ms' }}>
          <div className="panel-head">
            <span className="panel-title"><Layers size={14} /> Strategy Library</span>
            <span className="panel-sub">{library.length} saved · pick two to merge</span>
            <button className="btn ghost sm" onClick={testTogether} disabled={together?.running || !!testingId}>
              <Layers size={13} /> {together?.running ? 'Testing together…' : 'Test together'}
            </button>
            {mergeSel.length > 0 && (
              <span className="merge-actions">
                <button
                  className={`btn sm ${mergeSel.length === 2 ? 'primary' : 'ghost'}`}
                  disabled={mergeSel.length !== 2 || merging}
                  onClick={runMerge}
                >
                  <GitMerge size={13} /> {merging ? 'Merging…' : `Merge ${mergeSel.length}/2`}
                </button>
                <button className="btn ghost sm" onClick={() => setMergeSel([])}><X size={12} /> Cancel</button>
              </span>
            )}
          </div>
          {together && !together.running && (
            <div className="together">
              <p className="strat-card-bt">
                {together.books} {together.basis} strategies together ({together.titles.join(', ')}): {together.count} trades,{' '}
                {signedR(together.totalR)} total, {signedR(together.avgR)}/trade · max drawdown {together.maxDrawdownR}R
                (worst single book {together.worstSingleDrawdownR}R) · up to {together.maxOpen} positions open at once
                {together.skippedSameSymbol > 0 && ` · ${together.skippedSameSymbol} entries skipped: another book held that pair`}
                {together.correlations.length > 0 && ` · monthly correlation ${together.correlations.map((c) => `${c.a} / ${c.b} ${c.r}`).join(', ')}`}
              </p>
              <EquityChart points={together.curve} unit="R" height={110} label="Together" />
            </div>
          )}
          <div className="strat-lib">
            {library.map((s) => (
              <article
                key={s.id}
                className={`strat-card${s.id === activeId ? ' active' : ''}${mergeSel.includes(s.id) ? ' picking' : ''}`}
              >
                <div className="strat-card-top">
                  <span className={`origin-chip ${s.origin}`}>{ORIGINS[s.origin]}</span>
                  {s.id === activeId && <span className="active-chip"><Star size={9} /> Active</span>}
                  {s.armed && <span className="armed-chip"><ShieldCheck size={9} /> Armed</span>}
                  {s.armed && !backtestCovers(s) && <span className="armed-chip warn">Needs backtest</span>}
                </div>
                <h3 className="strat-card-title">{s.title}</h3>
                <div className="strat-card-meta">
                  <b className="pair">{s.pair}</b>
                  {s.timeframes.length > 0 && (
                    <span className="tfs">{s.timeframes.join(' · ')} only</span>
                  )}
                  <span>{tradeSummary(s)}</span>
                  <span>{s.entryRules.length} entries</span>
                  <span>{s.riskRules.length} risk</span>
                  <span>{timeAgo(s.updatedAt)}</span>
                </div>
                <p className="strat-card-sum">{s.analysis[0]}</p>
                {s.backtest && (
                  <p className={`strat-card-bt ${s.backtest.passed ? 'pass' : 'fail'}`}>
                    Backtest {s.backtest.tf}{backtestSpan(s.backtest)}: {backtestLine(s.backtest)}
                    {!s.backtest.passed && ` — ${s.backtest.reason}`}
                    {s.backtest.warning && ` (${s.backtest.warning}; used TradingView's bars)`}
                    {s.backtest.runs > 1 && (
                      <span className="bt-runs">
                        {' '}Backtested {s.backtest.runs} times: the recent period is no longer unseen, so a pass
                        after edits is weaker evidence. The forward test is the real check.
                      </span>
                    )}
                  </p>
                )}
                {s.backtest?.dsr && (
                  <p className={`strat-card-dsr ${s.backtest.dsr.dsr >= 0.95 ? 'pass' : 'weak'}`}
                    title="Deflated Sharpe ratio (Bailey & López de Prado): the chance the true edge is above zero after allowing for how many variants were tried, the number of trades and fat tails.">
                    Luck check: {pct(s.backtest.dsr.dsr)} chance the edge is real after {s.backtest.dsr.trials} trial{s.backtest.dsr.trials === 1 ? '' : 's'}
                    {s.backtest.dsr.dsr < 0.95 ? ' — below 95%, so treat a pass as a lead for the forward test, not proof.' : '.'}
                  </p>
                )}
                {s.forward && <p className={`strat-card-fwd ${s.forward.status}`}>{forwardLine(s.forward)}</p>}
                {sweep?.id === s.id && <SweepPanel sweep={sweep} book={s} onClose={() => setSweep(null)} />}
                {s.backtest?.curve?.length > 1 && (
                  <EquityChart points={s.backtest.curve} unit="R" height={96} label="Backtest" />
                )}
                <div className="strat-card-actions">
                  {s.id === activeId
                    ? <span className="in-use"><Check size={12} /> In use</span>
                    : <button className="btn ghost xs" onClick={() => activate(s.id)}><Star size={12} /> Use</button>}
                  <button className="btn ghost xs" onClick={() => startEdit(s)}><Pencil size={12} /> Edit</button>
                  <button className={`btn xs ${s.armed ? 'warn' : 'ghost'}`} onClick={() => toggleArm(s)} disabled={!!testingId}>
                    <ShieldCheck size={12} /> {testingId === s.id ? 'Backtesting…' : s.armed ? 'Disarm' : 'Auto-trade'}
                  </button>
                  <button className="btn ghost xs" onClick={() => runSweep(s)} disabled={sweep?.running}
                    title="Backtest a grid of reward:risk and stop distances around this book's rule">
                    <Grid3x3 size={12} /> {sweep?.running && sweep.id === s.id ? 'Sweeping…' : 'Sweep'}
                  </button>
                  <button
                    className={`btn xs ${mergeSel.includes(s.id) ? 'primary' : 'ghost'}`}
                    onClick={() => toggleMerge(s.id)}
                    title="Select two strategies to merge"
                  >
                    <GitMerge size={12} /> Merge
                  </button>
                  <button className="btn xs danger" onClick={() => removeOne(s)} title="Delete strategy"><Trash2 size={12} /></button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {edit ? (
        <section className="panel settings-section strat-edit rise">
          <div className="panel-head">
            <span className="panel-title"><Pencil size={14} /> Edit Strategy</span>
            <button className="btn ghost sm" onClick={() => setEdit(null)}><X size={12} /> Cancel</button>
          </div>
          <div className="field-row">
            <div className="field grow">
              <label>Title</label>
              <input aria-label="Title" className="inp" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            </div>
            <div className="field">
              <label>Pair</label>
              <select aria-label="Pair" className="inp" value={edit.pair} onChange={(e) => setEdit({ ...edit, pair: e.target.value })}>
                {(pairs.length ? pairs : engine.getSnapshot()).map((p) => <option key={p.symbol} value={p.symbol}>{p.symbol}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label>Timeframes this strategy trades</label>
            <div className="tf-chips">
              {TIMEFRAMES.map((t) => {
                const on = edit.timeframes.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    className={`tf-chip${on ? ' on' : ''}`}
                    onClick={() => setEdit({
                      ...edit,
                      timeframes: on
                        ? edit.timeframes.filter((x) => x !== t)
                        : [...edit.timeframes, t],
                    })}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            <span className="tf-hint">
              {edit.timeframes.length
                ? `Signals for this strategy generate on ${timeframeLabel(edit.timeframes)} only.`
                : 'None picked — the strategy trades every timeframe.'}
            </span>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Setup</label>
              <select aria-label="Setup" className="inp" value={edit.setup} onChange={(e) => setEdit({ ...edit, setup: e.target.value })}>
                <option value="reversal">Reversal — enters on sweeps / exhaustion</option>
                <option value="trend">Trend — enters with the move (EMA cross)</option>
                <option value="breakout">Breakout — closes beyond the 20-bar range (Donchian)</option>
                <option value="supertrend">SuperTrend — enters when SuperTrend(10, 3) flips</option>
                <option value="keltner">Keltner — closes outside the Keltner channel (EMA 20 ± 2 ATR)</option>
                <option value="smc">Smart money (ICT / SMC) — sweep, structure shift, then a retrace into the fair value gap</option>
                <option value="insidebar">Inside-bar breakout — close beyond the mother bar, with the 50 EMA</option>
                <option value="donchian55">55-bar breakout (Turtle) — first close beyond the 55-bar channel</option>
                <option value="emapull">EMA pullback — in a 50/200 EMA trend, a dip to the EMA 20 that closes back beyond it</option>
                <option value="macd">MACD cross — signal-line cross on the trend's side of zero, with the 200-bar average</option>
                <option value="squeeze">Bollinger squeeze — first close outside the bands after they narrow</option>
                <option value="dip">Daily dip — long a close far under the 10-day high and low in its bar; out on the first close above the bar before's high</option>
                <option value="sma50">Above the average — long the first close above the 50-bar average; out on the first close under it</option>
                <option value="measured">Trendline measured move — after two lower swing highs (or higher lows), target the pattern's depth projected beyond its extreme; the target is the rule's own</option>
                <option value="flag">Flag — a fast run, one to three small bars against it (half of it at most), then the first close beyond the bar before</option>
                <option value="flagtop">Flag to the prior high — the flag with up to five bars of pullback; the target is the top of the run, at least as far as the stop</option>
                <option value="orb">Opening-range breakout — 15-minute bars only: the first close beyond the 09:30 New York bar, stop at its midpoint, flat at 15:45</option>
                <option value="friday">Friday trade — daily bars only: buy Thursday's close when VIX is 0.91 to 1.00 of the three-month VIX, out at Friday's close</option>
                <option value="noise">Noise-area momentum — 15-minute bars: a half-hour close beyond the average move since the open, stop at the other band, flat at 16:00 New York</option>
                <option value="weakclose">Weak-close reversal — buy a close in the bottom fifth of its bar, out on the first close in the top fifth, 2 ATR stop</option>
                <option value="flattop">Flat-top breakout — three highs at one level with rising lows, then the first close through it (mirrored for a flat bottom)</option>
                <option value="abcd">ABCD breakout — a rise, a pullback, a second high that fails at the first, a higher low, then the close through both highs</option>
              </select>
              <label className="adx-check">
                <input type="checkbox" checked={edit.adxFilter} disabled={edit.setup === 'reversal'}
                  onChange={(e) => setEdit({ ...edit, adxFilter: e.target.checked })} />
                Only when trending (ADX ≥ 20)
              </label>
              <label className="adx-check">
                <input type="checkbox" checked={edit.chandelier}
                  onChange={(e) => setEdit({ ...edit, chandelier: e.target.checked })} />
                Trail with a Chandelier exit (22, 3×ATR) instead of a fixed target
              </label>
              <label className="adx-check">
                <input type="checkbox" checked={edit.holdWeekend}
                  onChange={(e) => setEdit({ ...edit, holdWeekend: e.target.checked })} />
                Hold over the weekend instead of closing on Friday (a Monday gap can fill past the stop)
              </label>
              <div className="tf-chips" role="group" aria-label="Sessions to enter in">
                {SESSIONS.map(({ name }) => (
                  <button key={name} type="button" className={`tf-chip${edit.sessions.includes(name) ? ' on' : ''}`}
                    onClick={() => setEdit({ ...edit, sessions: edit.sessions.includes(name) ? edit.sessions.filter((x) => x !== name) : [...edit.sessions, name] })}>
                    {name}
                  </button>
                ))}
              </div>
              <span className="tf-hint">{edit.sessions.length ? `Enters only while ${edit.sessions.join(' or ')} is open (UTC hours).` : 'No session picked — enters around the clock.'}</span>
            </div>
            <div className="field">
              <label>Reward : risk (1 : x)</label>
              <input aria-label="Reward : risk (1 : x)" className="inp" type="number" min="0.5" max="20" step="0.1" placeholder="2.5 (default)"
                value={edit.rr} onChange={(e) => setEdit({ ...edit, rr: e.target.value })} />
            </div>
            <div className="field">
              <label>Max hold (hours)</label>
              <input aria-label="Max hold (hours)" className="inp" type="number" min="0.1" max="720" step="0.5" placeholder="none (no time limit)"
                value={edit.holdHours} onChange={(e) => setEdit({ ...edit, holdHours: e.target.value })} />
            </div>
          </div>
          <span className="tf-hint">
            Signals and auto-trades use these numbers: the target is the stop × R:R, and a trade or signal
            still open after the max hold is closed at market.
          </span>
          <div className="field">
            <label>Analysis — one paragraph per line</label>
            <textarea aria-label="Analysis — one paragraph per line" className="inp strat-desc" value={edit.analysis} onChange={(e) => setEdit({ ...edit, analysis: e.target.value })} />
          </div>
          <div className="strat-cols">
            <div className="field">
              <label>Entry rules — one per line</label>
              <textarea aria-label="Entry rules — one per line" className="inp strat-desc" value={edit.entryRules} onChange={(e) => setEdit({ ...edit, entryRules: e.target.value })} />
            </div>
            <div className="field">
              <label>Risk rules — one per line</label>
              <textarea aria-label="Risk rules — one per line" className="inp strat-desc" value={edit.riskRules} onChange={(e) => setEdit({ ...edit, riskRules: e.target.value })} />
            </div>
          </div>
          <div className="btn-row">
            <button className="btn primary sm" disabled={!edit.title.trim()} onClick={saveEdit}><Check size={13} /> Save changes</button>
          </div>
        </section>
      ) : (
        <section className="active-strat rise" style={{ animationDelay: '120ms' }}>
          <div className="panel active-analysis">
            <div className="active-eyebrow">
              Active Strategy
              {active && <button className="btn ghost xs" onClick={() => activate('')}><X size={11} /> Unset</button>}
            </div>
            <h2 className="active-title">{active ? active.title : 'No active strategy yet'}</h2>
            {active && (
              <p className="strat-tfs"><Layers size={12} /> {tradeSummary(active)}</p>
            )}
            {active && (
              <p className="strat-tfs">
                <Clock size={12} />
                {active.timeframes.length > 0
                  ? `Generates trades on the ${timeframeLabel(active.timeframes)} timeframe${active.timeframes.length > 1 ? 's' : ''} only — signals for this strategy are produced there, not on other timeframes.`
                  : 'Trades every timeframe — no chart restriction.'}
              </p>
            )}
            {active ? (
              <>
                <div className="ai-block">
                  <div className="k">AI Analysis</div>
                  {active.analysis.map((p, i) => <p key={i}>{p}</p>)}
                </div>
                <div className="strat-cols">
                  <div className="ai-block">
                    <div className="k">Entry rules</div>
                    <ul className="rule-list">{active.entryRules.map((r, i) => <li key={`${i}-${r}`}>{r}</li>)}</ul>
                  </div>
                  <div className="ai-block">
                    <div className="k">Risk rules</div>
                    <ul className="rule-list">{active.riskRules.map((r, i) => <li key={`${i}-${r}`}>{r}</li>)}</ul>
                  </div>
                </div>
                {active.parents.length > 0 && (
                  <div className="merged-from">
                    <GitMerge size={12} /> Merged from{' '}
                    {active.parents.map((id) => findStrategy(library, id)?.title).filter(Boolean).join(' + ') || 'deleted strategies'}
                  </div>
                )}
                {active.simulated && (
                  <div className="ai-risk">
                    <AlertTriangle size={12} /> Simulated read — add an AI model API key in Settings for true strategy analysis.
                  </div>
                )}
              </>
            ) : (
              <p className="dim empty-strat">
                Describe your strategy above and hit Analyze, or open the Market Strategy tab to find the rules that pass on an instrument's history.
              </p>
            )}
          </div>
          {chartPair && <PriceChart pair={chartPair} symbol={chartPair.symbol} tf={tf} onTfChange={setTf} />}
        </section>
      )}

      <input ref={fileRef} type="file" multiple hidden
        onChange={(e) => { const picked = [...e.target.files]; e.target.value = ''; pickFiles(picked); }} />

      {toast && <div className="toast" role="status"><Check size={14} /> {toast}</div>}
    </div>
  );
}
