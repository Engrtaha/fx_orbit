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
  research: 'Researched',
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
    // Opt-in: not closed on Friday (a market that shuts for the weekend).
    holdWeekend: s.holdWeekend === true,
    // A trial book's fraction of the risk per trade (marketEngine.bookShare); none = a full share.
    riskScale: Number(s.riskScale) > 0 && Number(s.riskScale) < 1 ? Number(s.riskScale) : null,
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
    pair: String(s.pair || 'EUR/USD'),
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

// ── Researched strategies ────────────────────────────────────────────────────
// Ready-made books from the two studies written up in rules.js (above PLAYBOOK),
// added to the library once (withResearched) and listed on the Strategies page. grade:
// 'supported' met the studies' bar (60+ trades, t 2.5+, every third of the
// history positive, more than one exit agreeing, better than always being in);
// 'unproven' was positive in every third but falls short of it. Each still has
// to pass its own backtest on the page before it can be armed.
// The rule text sets the direction (bookDirections): a long book must not use
// a short-side word, and the reverse; a book that trades both ways names both.
const RISK_LINES = (stop) => [`Stop ${stop} from the entry.`, 'One position at a time on this market.'];
// hold: kept through the weekend, not closed on Friday (2026-12-23, third
// study: 143 of the gold daily breakout's 153 trades ended at a Friday close,
// before their stop or target; see rules.js).
// exit: a target (1:exit), 'trail', or for a setup with its own exit
// (rules.SETUP_EXITS) the words that describe it.
const researched = (id, grade, title, pair, tf, setup, exit, entry, stop, evidence, hold = false) => ({
  id, grade, evidence,
  book: {
    title, pair, timeframes: [tf], setup, origin: 'research',
    rr: typeof exit === 'number' ? exit : null, chandelier: exit === 'trail', holdWeekend: hold,
    analysis: [evidence, grade === 'supported' ? 'Research grade: supported, not proven.' : 'Research grade: unproven. Treat it as a forward test.'],
    entryRules: [entry],
    riskRules: [...RISK_LINES(stop), exit === 'trail' ? 'No fixed target: a Chandelier trailing stop takes the trade out.' : typeof exit === 'string' ? `No fixed target: ${exit}.` : `Target 1:${exit} risk to reward.`,
      ...(hold ? ['Held over the weekend: not closed on Friday.'] : [])],
  },
});
// A trial book: passes its own backtest on the page but not the factory's court
// (rules.js, thirteenth study). Armed to collect a forward record, at a fifth of
// the risk per trade so its losses cannot use up the day's loss limit of the rest.
export const TRIAL_RISK = 0.2;
const trial = (id, title, pair, tf, setup, exit, entry, stop, numbers) => {
  const r = researched(id, 'unproven', title, pair, tf, setup, exit, entry, stop,
    `Trial book: ${numbers} It did not pass the factory's court (60+ trades, t 2.5+, most periods positive), so it trades at a fifth of the normal risk to collect a forward record.`);
  return { ...r, book: { ...r.book, riskScale: TRIAL_RISK } };
};
const TURTLE_ENTRY = 'Long only: buy the first daily close above the high of the 55 days before it.';
const DIP_ENTRY = 'Long only: buy a daily close more than 2.5 average daily ranges (25 days) under the 10-day high that is also in the bottom 30% of its own bar.';
const DIP_EXIT = 'out at the first daily close above the day before\'s high';
export const RESEARCHED = [
  researched('r-xau-d55', 'supported', 'Gold 55-day breakout', 'XAU/USD', '1D', 'donchian55', 'trail', TURTLE_ENTRY, '2 ATR',
    'Held over the weekend with a trailing stop: 56 trades in 19 years made +0.67R each after costs and financing (t 2.5), about 2R a year, up in 12 of 20 years. Closed every Friday with a 1:2.5 target, the same entry made +0.13R over 153 trades (t 2.6), about 1R a year.', true),
  researched('r-xau-d20', 'supported', 'Gold 20-day breakout', 'XAU/USD', '1D', 'breakout', 'trail',
    'Long only: buy the first daily close above the high of the 20 days before it.', '2 ATR',
    'Held over the weekend with a trailing stop: 88 trades in 19 years made +0.51R each after costs and financing (t 2.4), about 2.3R a year, up in 14 of 20 years. Closed every Friday with a 1:2.5 target it made +0.11R over 216 trades (t 2.6). Overlaps the 55-day breakout: not a second independent edge.', true),
  researched('r-xau-rev', 'supported', 'Gold dip reversal', 'XAU/USD', '1D', 'reversal', 2.5,
    'Long only: buy a daily bar that runs the low of the last 20 days and closes back inside the range, or an RSI exhaustion low.', 'beyond the bar\'s extreme plus a quarter ATR',
    '70 trades in 19 years made +0.27R each after costs (t 2.7), up in 13 of 17 years. Few trades.'),
  researched('r-btc-d55', 'supported', 'Bitcoin 55-day breakout', 'BTC/USD', '1D', 'donchian55', 2.5, TURTLE_ENTRY, '2 ATR',
    'BTC, ETH and SOL together: 107 trades since 2015 made +0.56R each (t 3.3). BTC alone: 45 trades, +0.59R. Three other coins: +0.30R over 50 trades.'),
  researched('r-eth-d55', 'supported', 'Ethereum 55-day breakout', 'ETH/USD', '1D', 'donchian55', 2.5, TURTLE_ENTRY, '2 ATR',
    'BTC, ETH and SOL together: 107 trades since 2015 made +0.56R each (t 3.3). ETH alone: 37 trades, +0.56R. The coins move together: one bet, not three.'),
  researched('r-sol-d55', 'supported', 'Solana 55-day breakout', 'SOL/USD', '1D', 'donchian55', 2.5, TURTLE_ENTRY, '2 ATR',
    'BTC, ETH and SOL together: 107 trades since 2015 made +0.56R each (t 3.3). SOL alone: 25 trades, +0.51R, and its last 7 lost. The coins move together.'),
  researched('r-xau-pull', 'unproven', 'Gold EMA pullback', 'XAU/USD', '1H', 'emapull', 'trail',
    'Long only: with the EMA 50 above the EMA 200, buy an hourly bar that dips to the EMA 20 and closes back above it.', '1.5 ATR',
    '701 trades in 5 years made +0.14R each after costs (t 2.2), up in 5 of 5 years. With a fixed target it made less: +0.10R at 1:2.5, +0.03R at 1:1.5.'),
  researched('r-xau-d55-4h', 'unproven', 'Gold 55-bar breakout, 4H', 'XAU/USD', '4H', 'donchian55', 2.5,
    'Long only: buy the first 4-hour close above the high of the 55 bars before it.', '2 ATR',
    'Held over the weekend: 170 trades in 8 years made +0.35R each after costs (t 2.6), up in 7 of 8 years; a 1:4 target agrees (+0.53R, t 2.5). Closed every Friday it made +0.13R (t 1.5). Buying gold whenever flat made +0.14R in the same years: much of this is gold\'s rise.', true),
  researched('r-xau-pull-4h', 'unproven', 'Gold EMA pullback, 4H', 'XAU/USD', '4H', 'emapull', 'trail',
    'Long only: with the EMA 50 above the EMA 200, buy a 4-hour bar that dips to the EMA 20 and closes back above it.', '1.5 ATR',
    '301 trades in 8 years made +0.34R each after costs (t 2.6), up in 6 of 8 years and in every third of the history. Only when held over the weekend: closed every Friday the same rule made +0.05R. Buying gold whenever flat made +0.14R: one bet with the other gold books, not a new edge.', true),
  researched('r-us100-macd', 'unproven', 'US100 MACD, sell rallies', 'US100', '4H', 'macd', 2.5,
    'Short only: with price under its 200-bar average, sell when MACD (12, 26, 9) crosses under its signal line above zero.', '2 ATR',
    'Three US indices together: 159 trades in 8 years made +0.27R each (t 2.5), up in 5 of 8 years. US100 alone: 52 trades, +0.42R. It earns in falling markets and waits in the rest. That was on 8 years of Dukascopy bars; the app backtests indices on 3 years of 4-hour bars (about 15 trades), too few for it to pass here yet.'),
  researched('r-us500-macd', 'unproven', 'US500 MACD, sell rallies', 'US500', '4H', 'macd', 2.5,
    'Short only: with price under its 200-bar average, sell when MACD (12, 26, 9) crosses under its signal line above zero.', '2 ATR',
    'Three US indices together: 159 trades in 8 years made +0.27R each (t 2.5), up in 5 of 8 years. US500 alone: 51 trades, +0.32R. The indices move together: one bet, not two. On the 3 years of 4-hour bars the app backtests indices on it has about 15 trades, too few to pass here yet.'),
  researched('r-btc-squeeze', 'unproven', 'Bitcoin squeeze breakdown', 'BTC/USD', '1D', 'squeeze', 2.5,
    'Short only: after the Bollinger bands (20, 2) narrow to near their tightest in 120 days, sell the first daily close under the lower band.', '2 ATR',
    'BTC, ETH and SOL together: 28 trades made +1.1R each (t 3.3). Far too few trades to trust or to pass the backtest here; on 4-hour bars the same rule made +0.15R (t 1.0).'),
  researched('r-us500-dip', 'unproven', 'US500 daily dip', 'US500', '1D', 'dip', DIP_EXIT, DIP_ENTRY, '2 ATR',
    'A rule posted on Reddit in 2026 (75% wins claimed on SPY, no stop). Here, with a 2 ATR stop: 240 trades in 19 years made +0.11R each after costs and financing (t 2.3), 70% won, up in 14 of 20 years and in every third of the history; about 1.4R a year. Buying any close with the same exit made +0.01R. Every nearby setting tried was positive. Weaker since 2017, and short of the bar (t 2.5).', true),
  researched('r-us100-dip', 'unproven', 'US100 daily dip', 'US100', '1D', 'dip', DIP_EXIT, DIP_ENTRY, '2 ATR',
    'The same Reddit rule on the Nasdaq: 112 trades since 2017 made +0.16R each after costs and financing (t 2.7), 71% won, up in 8 of 10 years; about 1.9R a year. Ten years only, all in a rising market, and it buys the same days as the US500 book: one bet, not two. Nothing on the Dow (+0.02R); small on Europe and Japan (+0.05R).', true),
  // The seven books asked for on 2026-12-24 (rules.js, ninth study). Each passes
  // the page's backtest; none reaches the bar above, so all are unproven.
  researched('r-jpy-st-4h', 'unproven', 'USD/JPY SuperTrend, 4H', 'USD/JPY', '4H', 'supertrend', 2.5,
    'Long and short: buy when the SuperTrend (10, 3) flips up on a 4-hour close, sell when it flips down.', 'at the SuperTrend line, at least half an ATR',
    '263 trades in 8 years made +0.11R each after costs and financing (t 2.3), 48% won, up in every third of the history; about 3.7R a year. The buys carry more (+0.12R, t 2.0) than the sells (+0.08R, t 1.3). The strongest of the seven, and still short of the bar (t 2.5): across eight FX pairs the same rule makes nothing.'),
  researched('r-btc-trend', 'unproven', 'Bitcoin EMA cross', 'BTC/USD', '1D', 'trend', 2.5,
    'Long and short: buy when the EMA 9 crosses above the EMA 21 on a daily close, sell when it crosses below.', '1.4 ATR',
    '90 trades in 12 years made +0.29R each after costs (t 1.6), 40% won, up in every third; about 2.2R a year. The sells alone lose (-0.05R over 64 trades). It trades the same market as the 55-day breakout: one bet, not two.'),
  researched('r-jpy-smc-4h', 'unproven', 'USD/JPY smart money, 4H', 'USD/JPY', '4H', 'smc', 2.5,
    'Long and short: after a sweep of the 20-bar low and a close above the last swing high that leaves a fair value gap, buy the first 4-hour close after price trades back into the gap; sell the mirror image after a swept high.', 'beyond the sweep\'s extreme plus a quarter ATR',
    '99 trades in 8 years made +0.13R each after costs and financing (t 1.3), 54% won, up in every third; about 1.6R a year. The only one of 24 markets and timeframes where this rule passed.'),
  researched('r-sol-trend', 'unproven', 'Solana EMA cross', 'SOL/USD', '1D', 'trend', 2.5,
    'Long and short: buy when the EMA 9 crosses above the EMA 21 on a daily close, sell when it crosses below.', '1.4 ATR',
    '44 trades in 5.5 years made +0.29R each after costs (t 1.1), 39% won; about 2.3R a year. The middle quarter of the history lost (-0.07R over 11 trades). Few trades.'),
  researched('r-sol-kelt-4h', 'unproven', 'Solana Keltner breakout, 4H', 'SOL/USD', '4H', 'keltner', 2.5,
    'Long and short: buy the first 4-hour close above the upper Keltner band (EMA 20 plus 2 ATR), sell the first close under the lower band.', 'at the middle line, at least half an ATR',
    '67 trades in 2.3 years made +0.26R each after costs (t 1.3), 37% won, up in every third. The sells carry it (+0.40R over 34 trades); the buys make +0.04R over 42. Only 2.3 years of 4-hour bars exist for this market.'),
  researched('r-btc-inside-4h', 'unproven', 'Bitcoin inside bar, 4H', 'BTC/USD', '4H', 'insidebar', 2.5,
    'Long and short: after a bar that sits inside the bar before it, buy a 4-hour close above that mother bar when price is above the EMA 50; sell a close under it when price is below.', 'at the mother bar\'s other end, at least half an ATR',
    '96 trades in 2.3 years made +0.17R each after costs (t 1.0), 34% won. The weakest of the seven: on 7 years of Dukascopy bars with the wider spread recorded there, the same rule lost 0.05R a trade over 309 trades (-0.19R in the first half of those years).'),
  researched('r-sol-inside', 'unproven', 'Solana inside bar', 'SOL/USD', '1D', 'insidebar', 2.5,
    'Long and short: after a day that sits inside the day before it, buy a daily close above that mother bar when price is above the EMA 50; sell a close under it when price is below.', 'at the mother bar\'s other end, at least half an ATR',
    '38 trades in 5.5 years made +0.42R each after costs (t 1.5), 42% won, up in every third; about 2.9R a year. Very few trades, and the three Solana books are one bet on one market.'),
  // The strategy factory's three hourly candidates (rules.js, eleventh study), as
  // books so the engine paper-trades them: 7 cells of 3,042 passed its court where
  // about 12 would by luck, so these are on trial, not found edges.
  researched('r-jpy-st-1h', 'unproven', 'USD/JPY SuperTrend, 1H', 'USD/JPY', '1H', 'supertrend', 2.5,
    'Long only: buy when the SuperTrend (10, 3) flips up on an hourly close.', 'at the SuperTrend line, at least half an ATR',
    'Factory candidate: 326 trades in 5 years made +0.21R each after costs and financing (t 3.0), 49% won, worst drawdown 9.6R. One of 7 cells that passed where about 12 would by luck: on trial.'),
  researched('r-xau-macd-1h', 'unproven', 'Gold MACD, 1H', 'XAU/USD', '1H', 'macd', 2.5,
    'Long and short: with price above its 200-bar average, buy when MACD (12, 26, 9) crosses above its signal line below zero; with price under the average, sell when it crosses under the line above zero.', '2 ATR',
    'Factory candidate: 343 trades in 5 years made +0.21R each after costs and financing (t 2.6), 42% won, worst drawdown 13.9R. One of 7 cells that passed where about 12 would by luck: on trial.'),
  researched('r-jpy-sma50-1h', 'unproven', 'USD/JPY 50-bar average, 1H', 'USD/JPY', '1H', 'sma50', 'out at the first hourly close under the 50-bar average',
    'Long only: buy the first hourly close above the 50-bar average.', '3 ATR',
    'Factory candidate: 1,041 trades in 5 years made +0.08R each after costs and financing (t 2.5), 25% won, worst drawdown 17R. A few large winners carry it. One of 7 cells that passed where about 12 would by luck: on trial.'),
  // Twelve trial books (2026-12-25): the factory's best cells under its bar that still
  // pass the page's backtest. Numbers are the factory's, after costs and financing.
  trial('t-jpy-kelt-1h', 'USD/JPY Keltner breakout, 1H', 'USD/JPY', '1H', 'keltner', 2.5,
    'Long only: buy the first hourly close above the upper Keltner band (EMA 20 plus 2 ATR).', 'at the middle line, at least half an ATR',
    '370 trades in 5 years made +0.16R each (t 2.1), 39% won, worst drawdown 14.2R.'),
  trial('t-xau-st-1h', 'Gold SuperTrend, 1H', 'XAU/USD', '1H', 'supertrend', 2.5,
    'Long only: buy when the SuperTrend (10, 3) flips up on an hourly close.', 'at the SuperTrend line, at least half an ATR',
    '310 trades in 5 years made +0.14R each (t 1.9), 46% won, worst drawdown 19.4R.'),
  trial('t-eur-macd-1h', 'EUR/USD MACD, sell rallies, 1H', 'EUR/USD', '1H', 'macd', 2.5,
    'Short only: with price under its 200-bar average, sell when MACD (12, 26, 9) crosses under its signal line above zero.', '2 ATR',
    '211 trades in 5 years made +0.19R each (t 1.7), 40% won, worst drawdown 18.9R.'),
  trial('t-gbp-squeeze-1h', 'GBP/USD squeeze breakdown, 1H', 'GBP/USD', '1H', 'squeeze', 2.5,
    'Short only: after the Bollinger bands (20, 2) narrow to near their tightest in 120 bars, sell the first hourly close under the lower band.', '2 ATR',
    '151 trades in 5 years made +0.17R each (t 1.3), 38% won, worst drawdown 11.9R.'),
  trial('t-xrp-trend-4h', 'XRP EMA cross, sells, 4H', 'XRP/USD', '4H', 'trend', 2.5,
    'Short only: sell when the EMA 9 crosses below the EMA 21 on a 4-hour close.', '1.4 ATR',
    '93 trades in 2.3 years made +0.31R each (t 1.7), 42% won, worst drawdown 8.6R.'),
  trial('t-doge-inside-4h', 'Dogecoin inside bar, 4H', 'DOGE/USD', '4H', 'insidebar', 2.5,
    'Long and short: after a bar that sits inside the bar before it, buy a 4-hour close above that mother bar when price is above the EMA 50; sell a close under it when price is below.', 'at the mother bar\'s other end, at least half an ATR',
    '96 trades in 2.3 years made +0.24R each (t 1.3), 38% won, worst drawdown 11.1R.'),
  trial('t-doge-pull-4h', 'Dogecoin EMA pullback, sells, 4H', 'DOGE/USD', '4H', 'emapull', 2.5,
    'Short only: with the EMA 50 under the EMA 200, sell a 4-hour bar that rises to the EMA 20 and closes back under it.', '1.5 ATR',
    '72 trades in 2.3 years made +0.27R each (t 1.3), 39% won, worst drawdown 8.5R.'),
  trial('t-doge-d55-4h', 'Dogecoin 55-bar breakout, 4H', 'DOGE/USD', '4H', 'donchian55', 2.5,
    'Long and short: buy the first 4-hour close above the high of the 55 bars before it, sell the first close under their low.', '2 ATR',
    '95 trades in 2.3 years made +0.19R each (t 1.1), 36% won, worst drawdown 15.2R.'),
  trial('t-ada-kelt-4h', 'Cardano Keltner breakout, 4H', 'ADA/USD', '4H', 'keltner', 2.5,
    'Long and short: buy the first 4-hour close above the upper Keltner band (EMA 20 plus 2 ATR), sell the first close under the lower band.', 'at the middle line, at least half an ATR',
    '77 trades in 2.3 years made +0.26R each (t 1.3), 38% won, worst drawdown 10.3R.'),
  trial('t-eth-macd-4h', 'Ethereum MACD, sell rallies, 4H', 'ETH/USD', '4H', 'macd', 2.5,
    'Short only: with price under its 200-bar average, sell when MACD (12, 26, 9) crosses under its signal line above zero.', '2 ATR',
    '90 trades in 8 years of Dukascopy bars made +0.22R each (t 1.2), 40% won, worst drawdown 11.6R.'),
  trial('t-btc-sma50-4h', 'Bitcoin 50-bar average, 4H', 'BTC/USD', '4H', 'sma50', 'out at the first 4-hour close under the 50-bar average',
    'Long only: buy the first 4-hour close above the 50-bar average.', '3 ATR',
    '523 trades in 8 years of Dukascopy bars made +0.09R each (t 1.0), 18% won, worst drawdown 31.1R. A few large winners carry it.'),
  trial('t-sol-d55-4h', 'Solana 55-bar breakout, 4H', 'SOL/USD', '4H', 'donchian55', 2.5,
    'Long and short: buy the first 4-hour close above the high of the 55 bars before it, sell the first close under their low.', '2 ATR',
    '85 trades in 2.3 years made +0.18R each (t 1.0), 35% won, worst drawdown 10.9R.'),
  // Asked for on 2026-12-26: more paper trades on US100 and gold. The hourly cells of both fail the page's backtest (profit factor under 1.2).
  trial('t-us100-pull-1d', 'US100 EMA pullback, daily', 'US100', '1D', 'emapull', 2.5,
    'Long and short: with the EMA 50 above the EMA 200, buy a daily bar that dips to the EMA 20 and closes back above it; with the EMA 50 under the EMA 200, sell a daily bar that rises to the EMA 20 and closes back under it.', '1.5 ATR',
    '149 trades on daily bars made +0.12R each (t 2.1), 64% won, worst drawdown 8.1R.'),
  trial('t-xau-trend-4h', 'Gold EMA cross, buys, 4H', 'XAU/USD', '4H', 'trend', 2.5,
    'Long only: buy when the EMA 9 crosses above the EMA 21 on a 4-hour close.', '1.4 ATR',
    '245 trades in 8 years made +0.13R each (t 1.5), 42% won, worst drawdown 18.0R.'),
  trial('t-xau-kelt-4h', 'Gold Keltner breakout, 4H', 'XAU/USD', '4H', 'keltner', 2.5,
    'Long only: buy the first 4-hour close above the upper Keltner band (EMA 20 plus 2 ATR).', 'at the middle line, at least half an ATR',
    '215 trades in 8 years made +0.11R each (t 1.4), 47% won, worst drawdown 13.4R.'),
  // 2026-12-26, the profit-factor bar lowered to 1.1 in the paper runner: the cells of the two markets that pass every other check.
  trial('t-xau-kelt-1h', 'Gold Keltner breakout, buys, 1H', 'XAU/USD', '1H', 'keltner', 2.5,
    'Long only: buy the first hourly close above the upper Keltner band (EMA 20 plus 2 ATR).', 'at the middle line, at least half an ATR',
    '363 trades in 5 years made +0.11R each (t 1.4, profit factor 1.18), 40% won, worst drawdown 24.4R. Its profit factor is under the usual 1.2: it can be armed only where the bar is set to 1.1 (Settings).'),
  trial('t-xau-d55-1h', 'Gold 55-bar breakout, buys, 1H', 'XAU/USD', '1H', 'donchian55', 2.5,
    'Long only: buy the first hourly close above the high of the 55 bars before it.', '2 ATR',
    '385 trades in 5 years made +0.07R each (t 0.9, profit factor 1.11), 39% won, worst drawdown 41.0R. Its profit factor is under the usual 1.2: it can be armed only where the bar is set to 1.1 (Settings).'),
  trial('t-xau-brk-4h', 'Gold 20-bar breakout, buys, 4H', 'XAU/USD', '4H', 'breakout', 2.5,
    'Long only: buy the first 4-hour close above the high of the 20 bars before it.', '2 ATR',
    '306 trades in 8 years made +0.06R each (t 0.9, profit factor 1.14), 44% won, worst drawdown 25.3R. Its profit factor is under the usual 1.2: it can be armed only where the bar is set to 1.1 (Settings).'),
  trial('t-xau-inside-4h', 'Gold inside bar, 4H', 'XAU/USD', '4H', 'insidebar', 2.5,
    'Long and short: after a bar that sits inside the bar before it, buy a 4-hour close above that mother bar when price is above the EMA 50; sell a close under it when price is below.', 'at the mother bar\'s other end, at least half an ATR',
    '338 trades in 8 years made +0.08R each (t 1.1, profit factor 1.15), 41% won, worst drawdown 16.7R. Its profit factor is under the usual 1.2: it can be armed only where the bar is set to 1.1 (Settings).'),
  trial('t-us100-d55-1h', 'US100 55-bar breakout, sells, 1H', 'US100', '1H', 'donchian55', 2.5,
    'Short only: sell the first hourly close under the low of the 55 bars before it.', '2 ATR',
    '326 trades in 5 years made +0.11R each (t 1.3, profit factor 1.17), 35% won, worst drawdown 15.4R. Its profit factor is under the usual 1.2: it can be armed only where the bar is set to 1.1 (Settings).'),
  // 2026-12-26, the nineteenth study: 26 published rules for gold and US100 put through one court. Two passed.
  researched('r-xau-friday', 'supported', 'Gold Friday trade (VIX band)', 'XAU/USD', '1D', 'friday', 2.5,
    'Long only: buy Thursday\'s daily close when Thursday\'s VIX is 0.91 to 1.00 of the three-month VIX (VIX3M). Out five minutes before Friday\'s close, whatever the price.', '2 ATR',
    '278 trades in 19 years made +0.09R each after costs and financing (t 3.9, profit factor 1.98), 61% won, worst drawdown 1.5R, up in 16 of 20 years and in each of three periods (2007-13, 2014-19, 2020-26). The same Thursday trade outside the band made nothing, and the rule lost on the S&P 500, silver, the euro and bitcoin: it is a gold effect. The band is the source\'s own and was set on these years, so the forward record is the test that counts.'),
  researched('r-us100-weak', 'supported', 'US100 weak-close reversal', 'US100', '1D', 'weakclose', 'out at the first daily close in the top fifth of its bar',
    'Long only: buy a daily close in the bottom fifth of the day\'s range.', '2 ATR',
    '346 trades in 10 years made +0.09R each after costs and financing (t 3.5, profit factor 1.60), 64% won, worst drawdown 4.0R, up in 9 of 10 years. On the Nasdaq 100 cash index since 2007 with the same costs: 696 trades, +0.07R (t 3.2, profit factor 1.36), up in 17 of 20 years, 2008 included. It is weaker lately (2025 flat, 2026 down 2.9R), it made nothing on the S&P 500 or the Dow, and about a quarter of its entries are days the daily dip book also buys.'),
  trial('t-us100-noise-15m', 'US100 noise-area momentum, 15m', 'US100', '15m', 'noise', 10,
    'Long and short: at each half-hour from 10:00 to 15:30 New York, buy a close above the noise area (the open or yesterday\'s close plus the 14-day average move since the open at that time of day); sell a close below it. Flat at 16:00 New York: the 1:10 target is out of reach within a session.', 'at the other side of the noise area',
    '284 trades in 2 years made +0.04R each (t 1.0, profit factor 1.20), 53% won, worst drawdown 6.9R. Over 13 years of 15-minute bars: 2,004 trades, +0.01R (t 0.7, profit factor 1.04), losing in 2014-17.'),
];

// Read the library, importing a pre-library active strategy exactly once.
export function loadLibrary() {
  return withResearched(ownLibrary());
}

function ownLibrary() {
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

// The researched books join a library once, unarmed, after the user's own
// (settings.researchedAdded records it). One the user deletes afterwards stays
// deleted; the Strategies page can add it back.
// Version 2 (the weekend hold) added the books in SINCE and changed the rule of
// those in REVISED. A library from version 1 gets the new books, and the new
// rule for a copy never armed or edited (its old backtest is dropped); an armed
// or edited copy is the user's and stays as it is.
// Version 3 added the two daily dip books; version 4 the seven asked for on 2026-12-24.
// Version 5 the factory's three hourly candidates; version 6 the twelve trial books;
// version 7 three more on US100 and gold; version 8 five under the usual profit-factor bar;
// version 9 the nineteenth study's two books and one trial (gold Friday, US100 weak close, US100 noise area).
export const RESEARCHED_VERSION = 9;
const SINCE = {
  'r-jpy-st-1h': 5, 'r-xau-macd-1h': 5, 'r-jpy-sma50-1h': 5,
  't-jpy-kelt-1h': 6, 't-xau-st-1h': 6, 't-eur-macd-1h': 6, 't-gbp-squeeze-1h': 6, 't-xrp-trend-4h': 6, 't-doge-inside-4h': 6,
  't-doge-pull-4h': 6, 't-doge-d55-4h': 6, 't-ada-kelt-4h': 6, 't-eth-macd-4h': 6, 't-btc-sma50-4h': 6, 't-sol-d55-4h': 6,
  't-us100-pull-1d': 7, 't-xau-trend-4h': 7, 't-xau-kelt-4h': 7,
  't-xau-kelt-1h': 8, 't-xau-d55-1h': 8, 't-xau-brk-4h': 8, 't-xau-inside-4h': 8, 't-us100-d55-1h': 8,
  'r-xau-friday': 9, 'r-us100-weak': 9, 't-us100-noise-15m': 9,
  'r-xau-pull-4h': 2, 'r-us500-dip': 3, 'r-us100-dip': 3,
  'r-jpy-st-4h': 4, 'r-btc-trend': 4, 'r-jpy-smc-4h': 4, 'r-sol-trend': 4, 'r-sol-kelt-4h': 4, 'r-btc-inside-4h': 4, 'r-sol-inside': 4,
};
const REVISED = { 'r-xau-d55': 2, 'r-xau-d20': 2, 'r-xau-d55-4h': 2 };
function withResearched(books) {
  const had = Number(loadSettings().researchedAdded) || 0;
  if (had >= RESEARCHED_VERSION) return books;
  const fresh = (r) => normalizeStrategy({ ...r.book, id: r.id });
  const byId = new Map(RESEARCHED.map((r) => [r.id, r]));
  const untouched = (b) => !b.armed && b.updatedAt === b.createdAt;
  const kept = books.map((b) => (had > 0 && (REVISED[b.id] ?? 0) > had && byId.has(b.id) && untouched(b) ? fresh(byId.get(b.id)) : b));
  const have = new Set(books.map((b) => b.id));
  const next = [...kept, ...RESEARCHED.filter((r) => !have.has(r.id) && (SINCE[r.id] ?? 1) > had).map(fresh)];
  saveStrategies(next);
  // After this call returns: it runs inside a page's first render, and saving
  // settings there would update other components mid-render.
  queueMicrotask(() => saveSettings({ researchedAdded: RESEARCHED_VERSION }));
  return next;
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
