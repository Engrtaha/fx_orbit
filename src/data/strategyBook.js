// ── FxOrbit strategy library ─────────────────────────────────────────────────
// Saved strategies live on their own (localStorage `fxorbit-strategies`) and
// only ever change when the user says so: analysing a description produces a
// draft, and the draft becomes a library entry — or the active strategy — only
// through an explicit action. The active pointer is mirrored into settings as
// `activeStrategy` / `activeStrategyData` because the Dashboard, Portfolio and
// Signals pages read it from there.

import { SESSIONS, TIMEFRAMES } from './marketEngine';
import { loadSettings, loadStrategies, saveSettings, saveStrategies } from './settings';
import { SETUPS, fieldsFromText, validHoldHours, validRr } from '../utils/riskReward';
import { HALAL } from './halal';

const SESSION_NAMES = SESSIONS.map((x) => x.name);

let seq = 0;
const newId = () => `s-${Date.now().toString(36)}-${(seq += 1).toString(36)}`;
const now = () => Date.now();

const toList = (v) => (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v]))
  .map((x) => String(x).trim())
  .filter(Boolean);

export const ORIGINS = {
  ai: 'AI analysed',
  market: 'Market generated',
  manual: 'Hand written',
  merged: 'Merged',
};

// A rule only counts as naming a timeframe when its line also talks about
// charts or candles — risk phrasing like "exit after 4 hours of stagnation"
// describes a duration, not a timeframe the strategy trades on.
const TF_WORDS = [
  ['1m', /\b(?:1[-\s]?min(?:ute)?s?|one[-\s]?min(?:ute)?s?|m1|1m)\b/i],
  ['5m', /\b(?:5[-\s]?min(?:ute)?s?|five[-\s]?min(?:ute)?s?|m5|5m)\b/i],
  ['15m', /\b(?:15[-\s]?min(?:ute)?s?|fifteen[-\s]?min(?:ute)?s?|m15|15m)\b/i],
  ['1H', /\b(?:1[-\s]?h(?:ou)?rs?|one[-\s]?hour|h1|1h)\b/i],
  ['4H', /\b(?:4[-\s]?h(?:ou)?rs?|four[-\s]?hour|h4|4h)\b/i],
  ['1D', /\b(?:1[-\s]?day|one[-\s]?day|d1|1d)\b/i],
];
const TF_CONTEXT = /chart|timeframe|time[ -]?frame|\btf\b|candle|interval|\bbars?\b/i;

// Reads the timeframes a strategy trades straight out of its own rules, so a
// book saved before the field existed still restricts itself. The narrative
// analysis is skipped on purpose: higher-timeframe filters ("watch the trend
// on the four-hour chart") live there and are context, not execution.
export function detectTimeframes(s) {
  const title = String(s?.title ?? '');
  const rules = [...toList(s?.entryRules), ...toList(s?.riskRules)];
  const hits = TF_WORDS
    .filter(([, re]) => re.test(title) || rules.some((l) => re.test(l) && TF_CONTEXT.test(l)))
    .map(([t]) => t);
  return hits.length ? TIMEFRAMES.filter((t) => hits.includes(t)) : null;
}

// "1m and 5m" / "1m, 5m and 15m" — every user-facing TF sentence reads this way.
export const timeframeLabel = (list) => (list.length > 2
  ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
  : list.join(' and '));

// The timeframes a strategy may trade on: an explicit list wins, a record
// without one falls back to its own rule text, and "no restriction found"
// means every timeframe. Always returns a non-empty, ordered subset.
export function allowedTimeframes(s) {
  const explicit = Array.isArray(s?.timeframes)
    ? TIMEFRAMES.filter((t) => s.timeframes.includes(t))
    : detectTimeframes(s);
  return explicit?.length ? explicit : TIMEFRAMES;
}

// The three numbers the engine trades a book by: its target R:R, how long a
// trade may stay open, and whether it enters on reversals or with the trend.
// A field the record has is kept (null = engine default); a record from before
// the fields existed — or a model reply that omitted them — gets what its own
// rule text says. A model's `maxHoldHours` is accepted as `holdHours`.
function tradeFields(s) {
  const fromText = fieldsFromText(s);
  const holdKey = Object.hasOwn(s, 'holdHours') ? 'holdHours' : Object.hasOwn(s, 'maxHoldHours') ? 'maxHoldHours' : null;
  const setup = SETUPS.includes(s.setup) ? s.setup : fromText.setup;
  return {
    rr: Object.hasOwn(s, 'rr') ? validRr(s.rr) : fromText.rr,
    holdHours: holdKey ? validHoldHours(s[holdKey]) : fromText.holdHours,
    setup,
    // Opt-in only (never read from rule text): ADX(14) ≥ 20 before a trend or
    // breakout entry. Toggling it changes the trades, so the page re-tests it.
    // A reversal book has no such filter (its backtest records none).
    adxFilter: s.adxFilter === true && setup !== 'reversal',
    // Opt-in: trail with a Chandelier exit instead of a fixed target.
    chandelier: s.chandelier === true,
    // Sessions the book may enter in (marketEngine.SESSIONS names); none = any.
    sessions: Array.isArray(s.sessions) ? SESSION_NAMES.filter((n) => s.sessions.includes(n)) : [],
  };
}

// Fields only the app sets. A model reply (or a document the model read) that
// echoes `"armed": true` and a passing backtest must not arm a book that never
// ran one, and a model-chosen id must not overwrite another book.
const APP_ONLY = ['id', 'armed', 'backtest', 'backtestRuns', 'sweepTrials', 'forward', 'createdAt', 'updatedAt', 'simulated'];
export function fromModel(parsed) {
  const out = { ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  for (const k of APP_ONLY) delete out[k];
  return out;
}

// What a model is shown of a book: its rules, not its app state.
export function forModel(book) {
  const out = { ...book };
  for (const k of APP_ONLY) delete out[k];
  return out;
}

// One shape for everything the rest of the app touches, so a half-written model
// response or a legacy record can't leak undefined arrays into the UI.
export function normalizeStrategy(s = {}) {
  const stamp = now();
  const base = {
    id: s.id || newId(),
    title: String(s.title || 'Untitled Strategy').trim(),
    pair: String(s.pair || (HALAL ? 'AAPL' : 'EUR/USD')),
    analysis: toList(s.analysis),
    entryRules: toList(s.entryRules),
    riskRules: toList(s.riskRules),
    origin: ORIGINS[s.origin] ? s.origin : 'manual',
    parents: toList(s.parents),
    timeframes: Array.isArray(s.timeframes)
      ? TIMEFRAMES.filter((t) => s.timeframes.includes(t))
      : (detectTimeframes(s) ?? []),
    armed: !!s.armed,
    simulated: !!s.simulated,
    // Last backtest summary (StrategiesPage); the engine trades an armed book
    // only while this says passed.
    backtest: s.backtest && typeof s.backtest === 'object' && !Array.isArray(s.backtest) ? s.backtest : null,
    // Backtests run on this book across its edits (StrategiesPage).
    backtestRuns: Number.isInteger(s.backtestRuns) && s.backtestRuns > 0 ? s.backtestRuns : 0,
    // Parameter-sweep cells run on this book: trials for the deflated Sharpe.
    sweepTrials: Number.isInteger(s.sweepTrials) && s.sweepTrials > 0 ? s.sweepTrials : 0,
    // Live paper results since that backtest (marketEngine.forwardCheck).
    forward: s.forward && typeof s.forward === 'object' && !Array.isArray(s.forward) ? s.forward : null,
    ...tradeFields(s),
    createdAt: Number.isFinite(s.createdAt) ? s.createdAt : stamp,
    updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : stamp,
  };
  // Stored on the record so the engine can trade the book's own direction
  // without importing this module (strategyBook already depends on the engine).
  return { ...base, directions: bookDirections(base) };
}

// Read the library, importing a pre-library active strategy exactly once.
export function loadLibrary() {
  const stored = Array.isArray(loadStrategies()) ? loadStrategies() : [];
  // A hand-edited or half-written record (null, a string) is skipped, not a crash.
  const books = stored.filter((x) => x && typeof x === 'object');
  if (books.length) return books.map(normalizeStrategy);
  const legacy = loadSettings().activeStrategyData;
  if (!legacy || !legacy.title) return [];
  const imported = normalizeStrategy({ ...legacy, origin: legacy.simulated ? 'ai' : 'manual' });
  saveStrategies([imported]);
  return [imported];
}

export const saveLibrary = (list) => {
  saveStrategies(list);
  return list;
};

export function addStrategy(list, s) {
  const next = normalizeStrategy(s);
  return [next, ...list.filter((x) => x.id !== next.id)];
}

export function updateStrategy(list, id, patch) {
  return list.map((s) => (s.id === id ? normalizeStrategy({ ...s, ...patch, id, createdAt: s.createdAt, updatedAt: now() }) : s));
}

export function removeStrategy(list, id) {
  return list.filter((s) => s.id !== id);
}

export function armStrategy(list, id, on) {
  return list.map((s) => (s.id === id ? { ...s, armed: !!on } : s));
}

export const findStrategy = (list, id) => list.find((s) => s.id === id) ?? null;

const shortTitle = (t) => t.replace(/\s+strategy$/i, '').trim() || t;

const BULL_WORDS = /\b(?:bull(?:ish)?s?|longs?|buy(?:ing|s)?|green|upside)\b/i;
const BEAR_WORDS = /\b(?:bear(?:ish)?s?|short(?:ing)?s?|sell(?:ing)?s?|red|downside)\b/i;

// The directions a strategy's own rules trade (['bull'], ['bear'] or both).
// A book with neither word set is treated as direction-neutral, not broken.
// Phrases that use a direction word without naming a trade direction:
// "short-term", "sell-side liquidity", "long wick" would otherwise make a
// sell-only book also buy.
const NOT_DIRECTION = /\b(?:(?:short|long)[- ]?(?:term|dated|range)|(?:buy|sell)[- ]side|(?:long|short)(?:er|est)?\s+(?:wicks?|tails?|shadows?|bodies|body|candles?|bars?|lookbacks?|periods?|emas?|smas?|ma))\b/gi;

export function bookDirections(s) {
  const text = [...toList(s?.entryRules), ...toList(s?.riskRules)].join(' ').replace(NOT_DIRECTION, ' ');
  const dirs = [];
  if (BULL_WORDS.test(text)) dirs.push('bull');
  if (BEAR_WORDS.test(text)) dirs.push('bear');
  return dirs;
}

// Union merge used on its own when there is no model, and as the fallback when
// the model's merge can't be trusted. Every parent rule is kept: dropping one
// would silently delete a setup the user wrote, which is exactly what a merge
// must never do.
export function mergeStrategies(a, b) {
  const samePair = a.pair === b.pair;
  const union = (x, y) => [...new Set([...x, ...y])];
  // Either parent being timeframe-agnostic makes the merge agnostic too: its
  // setups were valid on every chart, so restricting the union would drop them.
  const tfUnion = a.timeframes?.length && b.timeframes?.length
    ? TIMEFRAMES.filter((t) => a.timeframes.includes(t) || b.timeframes.includes(t))
    : [];
  const dirs = new Set([...bookDirections(a), ...bookDirections(b)]);
  const twoSided = dirs.has('bull') && dirs.has('bear');
  const setupNote = a.setup && b.setup && a.setup !== b.setup
    ? `The parents enter differently (${a.setup} vs ${b.setup}); the merged book keeps the first parent's ${a.setup} entries — change Setup to switch.`
    : '';
  return normalizeStrategy({
    title: `${shortTitle(a.title)} × ${shortTitle(b.title)} Merge`,
    // The first parent's target stands; the longer hold keeps both parents'
    // trades alive long enough to reach their levels.
    rr: a.rr ?? b.rr ?? null,
    holdHours: Math.max(a.holdHours ?? 0, b.holdHours ?? 0) || null,
    setup: a.setup ?? b.setup,
    pair: a.pair, // one book trades one pair; a disagreement is noted below
    analysis: [
      `Combines “${a.title}” and “${b.title}”. Setups from either parent are valid — whichever one's`
      + ' conditions are fulfilled first is the trade to take; where the two disagree the stricter rule is listed first and the looser one is dropped.',
      twoSided ? 'The parents trade opposite directions, so the book keeps both a long setup and a short setup; the side whose conditions the live data satisfies is the side to take.' : '',
      a.analysis[0] ?? '',
      b.analysis[0] ?? '',
      samePair ? '' : `Parents target different pairs (${a.pair} and ${b.pair}); this merged book trades ${a.pair} only.`,
      setupNote,
    ].filter(Boolean),
    entryRules: union(a.entryRules, b.entryRules),
    riskRules: union(a.riskRules, b.riskRules),
    timeframes: tfUnion,
    origin: 'merged',
    parents: [a.id, b.id],
  });
}

// The active strategy is stored as a pointer plus a settings mirror for the
// pages that read it without knowing about the library.
export function applyActive(list, id) {
  const found = id ? findStrategy(list, id) : null;
  saveSettings(found
    ? { activeStrategyId: found.id, activeStrategy: found.title, activeStrategyData: found }
    : { activeStrategyId: '', activeStrategy: '', activeStrategyData: null });
  return found;
}
