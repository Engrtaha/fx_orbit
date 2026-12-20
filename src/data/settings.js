// ── FxOrbit settings persistence (localStorage) ─────────────────────────────
import { DEFAULT_POLICY_RATES, DEFAULT_SWAP_MARKUP } from './costs';
import { TILT_DEFAULTS } from '../utils/tilt';
import { HALAL } from './halal';

const CATALOG = [
  // Majors
  { symbol: 'EUR/USD', base: 'EUR', quote: 'USD', price: 1.08463, decimals: 5, vol: 0.00021, spread: 0.6, pip: 0.0001, group: 'Major' },
  { symbol: 'GBP/USD', base: 'GBP', quote: 'USD', price: 1.27184, decimals: 5, vol: 0.00027, spread: 0.9, pip: 0.0001, group: 'Major' },
  { symbol: 'USD/JPY', base: 'USD', quote: 'JPY', price: 149.328, decimals: 3, vol: 0.00027, spread: 0.7, pip: 0.01,   group: 'Major' },
  { symbol: 'USD/CHF', base: 'USD', quote: 'CHF', price: 0.87942, decimals: 5, vol: 0.00023, spread: 1.0, pip: 0.0001, group: 'Major' },
  { symbol: 'AUD/USD', base: 'AUD', quote: 'USD', price: 0.65387, decimals: 5, vol: 0.00029, spread: 1.1, pip: 0.0001, group: 'Major' },
  { symbol: 'USD/CAD', base: 'USD', quote: 'CAD', price: 1.35921, decimals: 5, vol: 0.00025, spread: 1.2, pip: 0.0001, group: 'Major' },
  { symbol: 'NZD/USD', base: 'NZD', quote: 'USD', price: 0.60841, decimals: 5, vol: 0.00031, spread: 1.5, pip: 0.0001, group: 'Major' },
  // Crosses
  { symbol: 'EUR/GBP', base: 'EUR', quote: 'GBP', price: 0.85264, decimals: 5, vol: 0.00019, spread: 1.4, pip: 0.0001, group: 'Cross' },
  { symbol: 'EUR/JPY', base: 'EUR', quote: 'JPY', price: 161.928, decimals: 3, vol: 0.0003,  spread: 1.6, pip: 0.01,   group: 'Cross' },
  { symbol: 'GBP/JPY', base: 'GBP', quote: 'JPY', price: 189.874, decimals: 3, vol: 0.00042, spread: 2.2, pip: 0.01,   group: 'Cross' },
  { symbol: 'EUR/CHF', base: 'EUR', quote: 'CHF', price: 0.93412, decimals: 5, vol: 0.00017, spread: 1.5, pip: 0.0001, group: 'Cross' },
  { symbol: 'EUR/AUD', base: 'EUR', quote: 'AUD', price: 1.65874, decimals: 5, vol: 0.00034, spread: 1.9, pip: 0.0001, group: 'Cross' },
  { symbol: 'EUR/CAD', base: 'EUR', quote: 'CAD', price: 1.47452, decimals: 5, vol: 0.0003,  spread: 1.9, pip: 0.0001, group: 'Cross' },
  { symbol: 'EUR/NZD', base: 'EUR', quote: 'NZD', price: 1.78345, decimals: 5, vol: 0.0004,  spread: 2.6, pip: 0.0001, group: 'Cross' },
  { symbol: 'GBP/CHF', base: 'GBP', quote: 'CHF', price: 1.11876, decimals: 5, vol: 0.00036, spread: 2.4, pip: 0.0001, group: 'Cross' },
  { symbol: 'GBP/AUD', base: 'GBP', quote: 'AUD', price: 1.94521, decimals: 5, vol: 0.00045, spread: 2.8, pip: 0.0001, group: 'Cross' },
  { symbol: 'GBP/CAD', base: 'GBP', quote: 'CAD', price: 1.72894, decimals: 5, vol: 0.0004,  spread: 2.8, pip: 0.0001, group: 'Cross' },
  { symbol: 'GBP/NZD', base: 'GBP', quote: 'NZD', price: 2.09184, decimals: 5, vol: 0.00052, spread: 3.4, pip: 0.0001, group: 'Cross' },
  { symbol: 'AUD/JPY', base: 'AUD', quote: 'JPY', price: 97.684,  decimals: 3, vol: 0.00034, spread: 1.8, pip: 0.01,   group: 'Cross' },
  { symbol: 'AUD/CAD', base: 'AUD', quote: 'CAD', price: 0.88914, decimals: 5, vol: 0.00022, spread: 1.8, pip: 0.0001, group: 'Cross' },
  { symbol: 'AUD/CHF', base: 'AUD', quote: 'CHF', price: 0.57482, decimals: 5, vol: 0.00024, spread: 2.0, pip: 0.0001, group: 'Cross' },
  { symbol: 'AUD/NZD', base: 'AUD', quote: 'NZD', price: 1.09452, decimals: 5, vol: 0.0002,  spread: 1.9, pip: 0.0001, group: 'Cross' },
  { symbol: 'CAD/JPY', base: 'CAD', quote: 'JPY', price: 109.847, decimals: 3, vol: 0.0003,  spread: 1.9, pip: 0.01,   group: 'Cross' },
  { symbol: 'CAD/CHF', base: 'CAD', quote: 'CHF', price: 0.64691, decimals: 5, vol: 0.00023, spread: 2.2, pip: 0.0001, group: 'Cross' },
  { symbol: 'NZD/JPY', base: 'NZD', quote: 'JPY', price: 90.874,  decimals: 3, vol: 0.00036, spread: 2.2, pip: 0.01,   group: 'Cross' },
  { symbol: 'CHF/JPY', base: 'CHF', quote: 'JPY', price: 169.824, decimals: 3, vol: 0.0005,  spread: 3.0, pip: 0.01,   group: 'Cross' },
  // Exotics
  { symbol: 'USD/TRY', base: 'USD', quote: 'TRY', price: 41.2841, decimals: 4, vol: 0.0016,  spread: 12,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/ZAR', base: 'USD', quote: 'ZAR', price: 17.8421, decimals: 4, vol: 0.0012,  spread: 25,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/MXN', base: 'USD', quote: 'MXN', price: 18.9274, decimals: 4, vol: 0.0009,  spread: 30,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/SGD', base: 'USD', quote: 'SGD', price: 1.30842, decimals: 5, vol: 0.0002,  spread: 10,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/HKD', base: 'USD', quote: 'HKD', price: 7.78412, decimals: 5, vol: 0.00006, spread: 5,   pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/NOK', base: 'USD', quote: 'NOK', price: 10.6248, decimals: 4, vol: 0.0007,  spread: 40,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/SEK', base: 'USD', quote: 'SEK', price: 10.4218, decimals: 4, vol: 0.0007,  spread: 40,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/DKK', base: 'USD', quote: 'DKK', price: 6.86421, decimals: 4, vol: 0.00022, spread: 30,  pip: 0.0001, group: 'Exotic' },
  { symbol: 'USD/PLN', base: 'USD', quote: 'PLN', price: 3.94721, decimals: 4, vol: 0.0008,  spread: 45,  pip: 0.0001, group: 'Exotic' },
  // Metals
  { symbol: 'XAU/USD', base: 'XAU', quote: 'USD', price: 2384.55, decimals: 2, vol: 0.0008, spread: 2.4, pip: 0.1,    group: 'Metal', contract: 100 },
  { symbol: 'XAG/USD', base: 'XAG', quote: 'USD', price: 28.423,  decimals: 3, vol: 0.001,  spread: 2.8, pip: 0.01,   group: 'Metal', contract: 5000 },
  // Indices
  { symbol: 'US100',   base: 'NQ',  quote: 'USD', price: 19847.5, decimals: 1, vol: 0.0011, spread: 0.68, pip: 1, group: 'Index' },
  { symbol: 'US500',   base: 'ES',  quote: 'USD', price: 5943.2,  decimals: 1, vol: 0.0008, spread: 1.8, pip: 1, group: 'Index' },
  { symbol: 'US30',    base: 'YM',  quote: 'USD', price: 44820.0, decimals: 1, vol: 0.0007, spread: 3.0, pip: 1, group: 'Index' },
  { symbol: 'GER40',   base: 'FDX', quote: 'EUR', price: 19784.5, decimals: 1, vol: 0.001,  spread: 2.5, pip: 1, group: 'Index' },
  { symbol: 'UK100',   base: 'FT',  quote: 'GBP', price: 8347.2,  decimals: 1, vol: 0.0008, spread: 2.0, pip: 1, group: 'Index' },
  { symbol: 'FR40',    base: 'CAC', quote: 'EUR', price: 7842.6,  decimals: 1, vol: 0.0009, spread: 2.5, pip: 1, group: 'Index' },
  { symbol: 'JP225',   base: 'NK',  quote: 'JPY', price: 40876.0, decimals: 1, vol: 0.0011, spread: 8.0, pip: 1, group: 'Index' },
  { symbol: 'HK50',    base: 'HS',  quote: 'HKD', price: 19842.0, decimals: 1, vol: 0.0013, spread: 6.0, pip: 1, group: 'Index' },
  // Stocks
  { symbol: 'AAPL',  base: 'AAPL',  quote: 'USD', price: 245.32, decimals: 2, vol: 0.0016, spread: 8,  pip: 0.01, group: 'Stock' },
  { symbol: 'NVDA',  base: 'NVDA',  quote: 'USD', price: 184.56, decimals: 2, vol: 0.0024, spread: 9,  pip: 0.01, group: 'Stock' },
  { symbol: 'TSLA',  base: 'TSLA',  quote: 'USD', price: 342.18, decimals: 2, vol: 0.0032, spread: 12, pip: 0.01, group: 'Stock' },
  { symbol: 'MSFT',  base: 'MSFT',  quote: 'USD', price: 521.44, decimals: 2, vol: 0.0013, spread: 8,  pip: 0.01, group: 'Stock' },
  { symbol: 'AMZN',  base: 'AMZN',  quote: 'USD', price: 232.68, decimals: 2, vol: 0.0018, spread: 7,  pip: 0.01, group: 'Stock' },
  { symbol: 'META',  base: 'META',  quote: 'USD', price: 719.84, decimals: 2, vol: 0.0019, spread: 10, pip: 0.01, group: 'Stock' },
  { symbol: 'AVGO',  base: 'AVGO',  quote: 'USD', price: 391.05, decimals: 2, vol: 0.0022, spread: 10, pip: 0.01, group: 'Stock' },
  { symbol: 'CSCO',  base: 'CSCO',  quote: 'USD', price: 130.97, decimals: 2, vol: 0.0012, spread: 5,  pip: 0.01, group: 'Stock' },
  { symbol: 'MU',    base: 'MU',    quote: 'USD', price: 806.37, decimals: 2, vol: 0.0026, spread: 15, pip: 0.01, group: 'Stock' },
  { symbol: 'LLY',   base: 'LLY',   quote: 'USD', price: 1315,   decimals: 2, vol: 0.0016, spread: 20, pip: 0.01, group: 'Stock' },
  { symbol: 'XOM',   base: 'XOM',   quote: 'USD', price: 154.31, decimals: 2, vol: 0.0012, spread: 5,  pip: 0.01, group: 'Stock' },
  // Crypto — quoted against USD and traded through the same engine, but the
  // tape never shuts: `alwaysOpen` exempts them from the weekend close. Seeds
  // sit near real Coinbase levels; pip/spread are tuned so a volatility stop
  // is never inside the spread on the cheap coins.
  { symbol: 'BTC/USD',  base: 'BTC',  quote: 'USD', price: 81470,  decimals: 1, vol: 0.0011, spread: 28, pip: 1,      group: 'Crypto', alwaysOpen: true },
  { symbol: 'ETH/USD',  base: 'ETH',  quote: 'USD', price: 2432.2, decimals: 2, vol: 0.0013, spread: 45, pip: 0.1,    group: 'Crypto', alwaysOpen: true },
  { symbol: 'SOL/USD',  base: 'SOL',  quote: 'USD', price: 104.53, decimals: 2, vol: 0.0016, spread: 15, pip: 0.01,   group: 'Crypto', alwaysOpen: true },
  { symbol: 'BNB/USD',  base: 'BNB',  quote: 'USD', price: 720.0,  decimals: 2, vol: 0.0012, spread: 20, pip: 0.05,   group: 'Crypto', alwaysOpen: true },
  { symbol: 'XRP/USD',  base: 'XRP',  quote: 'USD', price: 1.3061, decimals: 4, vol: 0.0018, spread: 30, pip: 0.0001, group: 'Crypto', alwaysOpen: true },
  { symbol: 'DOGE/USD', base: 'DOGE', quote: 'USD', price: 0.0803, decimals: 5, vol: 0.0022, spread: 20, pip: 0.00001, group: 'Crypto', alwaysOpen: true },
  { symbol: 'ADA/USD',  base: 'ADA',  quote: 'USD', price: 0.2229, decimals: 4, vol: 0.0018, spread: 12, pip: 0.00005, group: 'Crypto', alwaysOpen: true },
];

// Halal build: the companies that passed every screen below. No forex, metals,
// index CFDs or crypto: a currency or gold trade needs a same-moment exchange a
// CFD never makes, an index holds non-compliant companies, and scholars
// disagree on crypto. A screen is redone every quarter, so a company can fail a
// later one: check it again before buying. Not a religious ruling.
// Kept: held by both Shariah-certified US ETFs (SPUS, SP Funds holdings page;
// HLAL, top 25 via stockanalysis.com) and rated compliant by both Zoya and
// Musaffa. Left out: MSFT, GOOGL, META (Zoya: questionable), AMZN (Musaffa:
// not halal), and names not checked on both screeners.
export const HALAL_STOCKS = ['AAPL', 'NVDA', 'AVGO', 'CSCO', 'TSLA', 'LLY', 'MU', 'XOM'];
export const SHARIAH_SCREEN = {
  asOf: '2026-12-20',
  sources: ['SPUS and HLAL ETF holdings (2026-12-17)', 'Zoya', 'Musaffa'],
};

export const UNIVERSE = HALAL ? CATALOG.filter((d) => HALAL_STOCKS.includes(d.symbol)) : CATALOG;

// Units of the instrument in one lot — what turns a pip into money. Standard
// broker specs: an FX lot is 100,000 of the base currency, gold 100 oz, silver
// 5,000 oz, an index CFD 1 per point, a stock lot 100 shares, a crypto lot 1
// coin. A row's own `contract` wins over its group's.
const CONTRACT_BY_GROUP = {
  Major: 100_000, Cross: 100_000, Exotic: 100_000, Metal: 100, Index: 1, Stock: 100, Crypto: 1,
};
export const contractSize = (def) => def?.contract ?? CONTRACT_BY_GROUP[def?.group] ?? 100_000;

export const DEFAULT_ENABLED = HALAL ? [...HALAL_STOCKS] : [
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD',
  'NZD/USD', 'EUR/GBP', 'XAU/USD', 'XAG/USD', 'US100', 'US500', 'US30',
  'BTC/USD', 'ETH/USD', 'SOL/USD',
];

const SETTINGS_KEY = 'fxorbit-settings';
const STRATEGIES_KEY = 'fxorbit-strategies';

// The halal build runs on its own ports (page 5174, bridge 5179): its own
// browser storage and its own trade book, so the main build's forex pairs,
// armed books and trades never reach it, and both can run at once.
export const BRIDGE_URL = HALAL ? 'http://localhost:5179' : 'http://localhost:5178';

// Chart layers added after people had saved their own set: switched on once.
const NEW_LAYERS = ['hvn', 'walls'];

const defaults = {
  // Generic on purpose: the repo is shared, so a default must not be anyone's
  // real name or address.
  profileName: 'Trader',
  profileEmail: '',
  riskPerTrade: 2,
  defaultPair: HALAL ? 'AAPL' : 'XAU/USD',
  initialBalance: 100,
  // Epoch ms the current account starts at. Trades closed before it stay in
  // history but no longer move the balance — 0 counts the whole book.
  accountSince: 0,
  activeStrategy: '',
  activeStrategyData: null,
  activeStrategyId: '',
  tvEnabled: false,
  tvBackendUrl: BRIDGE_URL,
  newsApiKey: '',
  newsProvider: 'rss',
  newsCategory: 'forex',
  aiProvider: 'openai',
  aiApiKey: '',
  aiModel: 'gpt-4o-mini',
  aiBaseUrl: 'https://api.openai.com/v1',
  // Telegram trade alerts. The token is the user's own (BotFather) and, like
  // the AI key, is only ever sent to its own service from this browser.
  telegramEnabled: false,
  telegramToken: '',
  telegramChatId: '',
  telegramNotifySignals: true,
  // Outgoing webhook (alerts.js): URL and which events it gets.
  webhookUrl: '',
  webhookEvents: ['signal_opened', 'trade_opened', 'trade_closed'],
  desktopEvents: [], // desktop notifications (data/alerts.js), off until picked
  privacy: false, // TopBar eye: every dollar amount prints as $••• (utils/format.js)
  leakGuard: true, // engine.leakFor: auto-trades skip, hand trades warn, inside a solid leak
  weeklyReviewAuto: false, // data/weeklyReview.js: Sunday summary to Telegram / desktop
  weeklyReviewSent: '', // the week (YYYY-MM-DD Monday) last sent automatically
  mentorSeenAt: 0, // History → Mentor view: what is new since this time
  // The trader's own pre-trade rules, ticked before a paper trade opens from
  // the chart's position tool (ChecklistDialog.jsx). Empty: no checklist.
  checklist: [],
  // The price chart's background: 'dark' or 'light' (white).
  chartTheme: 'dark',
  // What the chart's Overlays menu draws (PriceChart LAYERS).
  chartLayers: ['trades', 'news', 'stacked', 'divergence', ...NEW_LAYERS],
  // 1 once layers added later (NEW_LAYERS) were switched on in an older saved set.
  chartLayersRev: 0,
  // Clean chart: candles, volume, your drawings and orders only.
  chartClean: false,
  // The chart's EMA cross indicator and its two lengths (utils/emaCross.js).
  emaCross: true,
  emaShort: 9,
  emaLong: 26,
  // Candle patterns as markers on the chart (utils/candlePatterns.js).
  chartPatterns: false,
  // A Pine Script run on the chart's bars (utils/pine.js); '' shows the sample.
  pineOn: false,
  pineCode: '',
  pairs: [...DEFAULT_ENABLED],
  autoTrade: [],
  // symbol -> when auto-trade was last switched on there (ms): its record is judged from then.
  autoTradeSince: {},
  tradingPausedUntil: 0,
  // Why trading is paused: '' for the user's own Stop button, or the reason
  // the engine paused it (the daily loss limit).
  tradingPausedReason: '',
  // Minutes before and after a high-impact release on either currency during
  // which no new trade or signal opens on that instrument (0 = off).
  newsBlackoutMin: 15,
  // A strategy arms only when its backtest clears both (common rules of thumb,
  // not a standard) and also makes money on the most recent 30% of history.
  backtestMinTrades: 30,
  backtestMinProfitFactor: 1.2,
  // Profitable periods out of 5 a backtest needs (marketEngine.WALK_WINDOWS).
  backtestMinWindows: 3,
  // Years of FX/metal history from Dukascopy through the bridge, instead of
  // TradingView's ~5000 bars.
  backtestDeepHistory: true,
  // Overnight financing (costs.js): policy rates % a year and the broker's markup.
  policyRates: { ...DEFAULT_POLICY_RATES },
  swapMarkupPct: DEFAULT_SWAP_MARKUP,
  // Slippage on every market fill (entries and stops; a target is a limit),
  // as a share of the instrument's typical spread. Backtests and paper fills
  // both charge it.
  slippageSpreads: 0.5,
  // Today's realized loss plus open losses reaching this % of the day's
  // starting balance stops new entries until 00:00 UTC (0 = off).
  dailyLossLimitPct: 3,
  tiltGuard: { ...TILT_DEFAULTS }, // utils/tilt.js: pauses hand-placed trades after losses
  // Open positions and active signals may lean the same way on one currency
  // this many times: long EUR/USD and long GBP/USD are two short-USD bets.
  maxSameCurrency: 2,
};

// localStorage is an outside input, not our own object: a corrupted, hand-edited
// or older record must never override a default with null (pages call
// `settings.profileName.split(...)` and `settings.aiBaseUrl.replace(...)` straight
// away) and must never smuggle in a key the app has no meaning for. Each stored
// value is kept only when it still has the type its default declares.
function sanitizeStored(stored) {
  const src = (stored && typeof stored === 'object' && !Array.isArray(stored)) ? stored : {};
  const out = {};
  for (const key of Object.keys(src)) {
    if (!Object.hasOwn(defaults, key)) continue;
    const want = defaults[key];
    const v = src[key];
    if (want === null) {
      if (v === null || (v && typeof v === 'object' && !Array.isArray(v))) out[key] = v;
    } else if (Array.isArray(want)) {
      if (Array.isArray(v)) out[key] = [...new Set(v.filter((x) => typeof x === 'string' && x))];
    } else if (typeof want === 'boolean') {
      if (typeof v === 'boolean') out[key] = v;
    } else if (typeof want === 'number') {
      if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    } else if (typeof want === 'object') {
      // A table of numbers (policyRates): keep finite numbers and nulls only.
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        out[key] = Object.fromEntries(Object.entries(v).filter(([, x]) => x === null || (typeof x === 'number' && Number.isFinite(x))));
      }
    } else if (typeof v === 'string') {
      out[key] = v;
    }
  }
  return out;
}

export function loadSettings() {
  let stored = {};
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    stored = raw ? JSON.parse(raw) : {};
  } catch {
    stored = {};
  }
  const next = { ...defaults, ...sanitizeStored(stored) };
  // An instrument list with nothing usable in it would leave the whole terminal
  // without a page to draw, so the saved set is only honoured when it survives.
  // defaultPair is deliberately NOT re-derived here: saveSettings() merges what
  // this returns, so "fixing" it on read would silently overwrite a pair the
  // user switched off and means to switch back on. Pages resolve it themselves.
  // A company dropped from the list (a later screen) leaves the saved set.
  if (HALAL) next.pairs = next.pairs.filter((p) => UNIVERSE.some((u) => u.symbol === p));
  if (!next.pairs.length) next.pairs = [...defaults.pairs];
  if (next.chartLayersRev < 1) {
    next.chartLayers = [...new Set([...next.chartLayers, ...NEW_LAYERS])];
    next.chartLayersRev = 1;
  }
  // A saved rate table keeps every currency it does not mention at the default.
  next.policyRates = { ...defaults.policyRates, ...(next.policyRates && typeof next.policyRates === 'object' ? next.policyRates : {}) };
  return next;
}

// The whole account model in one place, so Portfolio and Dashboard can never
// disagree: initial balance is the user's anchor and only realized trade P&L
// (TP/SL hits) moves the balance from it.
export const accountBalance = (s, realizedPnl = 0) =>
  +(((Number(s?.initialBalance) || 0) + (Number(realizedPnl) || 0)).toFixed(2));

// Whether a closed trade belongs to the current account. The archive keeps every
// trade ever booked — including ones sized before risk-based sizing existed, when
// a single stop-out could cost more than a $126 deposit — so the balance, the
// best/worst trade and the win rate read only the trades since the anchor.
// Trades from outside the paper account (an imported MetaTrader history, bar
// replay practice) are journal material only: they never move the balance, the
// daily loss limit or a strategy's forward test.
export const EXTERNAL_SOURCES = new Set(['MT5 Import', 'File Import', 'Replay']);
// A suspect close (engine.exitSuspect) is not money the market paid.
export const inAccount = (t, s) => !EXTERNAL_SOURCES.has(t?.source) && !t?.context?.suspect
  && (Number(t?.closedAt) || 0) >= (Number(s?.accountSince) || 0);

const listeners = new Set();

export function subscribeSettings(cb) {
  listeners.add(cb);
  const onStorage = (e) => {
    if (e.key === SETTINGS_KEY) cb(loadSettings());
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

function emitSettings() {
  const next = loadSettings();
  listeners.forEach((cb) => cb(next));
}

// Storage that is full or blocked must not throw inside the engine's tick (the
// daily-loss pause is saved from there) or inside closeTrade (forward test).
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn(`[fxorbit] could not save ${key}:`, err?.message ?? err);
    return false;
  }
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  store(SETTINGS_KEY, next);
  emitSettings();
  return next;
}

// A browser opened for the first time starts its own account now. The shared
// archive holds everyone's older trades, and counting those against a fresh $100
// put the balance far below zero before the first trade. Only when nothing is
// saved yet: an existing record without a start date keeps counting it all.
export function startNewAccount() {
  try {
    if (localStorage.getItem(SETTINGS_KEY) != null) return;
  } catch { return; }
  store(SETTINGS_KEY, { accountSince: Date.now() });
  emitSettings();
}

// History is never deleted: starting fresh only moves the anchor, so trades
// closed before now stop counting. Returns whether the user went ahead.
export function confirmFreshStart() {
  if (!window.confirm('Start the account from now? Trades closed before now stop counting toward the balance and stats. '
    + 'History is kept, but the app has no button to undo this.')) return false;
  saveSettings({ accountSince: Date.now() });
  return true;
}

export function isTradingPaused(at = Date.now()) {
  return at < (loadSettings().tradingPausedUntil || 0);
}

export function stopTradingForToday(reason = '') {
  const now = new Date();
  const until = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  saveSettings({ tradingPausedUntil: until, tradingPausedReason: String(reason) });
  return until;
}

export function resumeTrading() {
  return saveSettings({ tradingPausedUntil: 0, tradingPausedReason: '' }).tradingPausedUntil;
}

// Kept by a reset: credentials and the account itself are not preferences.
const KEEP_ON_RESET = [
  'aiApiKey', 'newsApiKey', 'telegramToken', 'telegramChatId', 'webhookUrl', 'webhookEvents', 'desktopEvents', 'initialBalance', 'accountSince',
  'activeStrategy', 'activeStrategyData', 'activeStrategyId', 'profileName',
];

export function resetSettings() {
  const cur = loadSettings();
  localStorage.removeItem(SETTINGS_KEY);
  const kept = Object.fromEntries(KEEP_ON_RESET.filter((k) => k in cur).map((k) => [k, cur[k]]));
  return saveSettings(kept);
}

export function loadStrategies() {
  try {
    return JSON.parse(localStorage.getItem(STRATEGIES_KEY)) ?? [];
  } catch {
    return [];
  }
}

export function saveStrategies(list) {
  store(STRATEGIES_KEY, list);
}

export const GROUPS = HALAL ? ['Stock'] : ['Major', 'Cross', 'Exotic', 'Metal', 'Index', 'Stock', 'Crypto'];

// AI backends. Both speak the OpenAI /chat/completions shape; Ollama serves it
// at /v1 on the local machine and needs no key.
export const AI_PROVIDERS = {
  openai: {
    label: 'OpenAI-compatible',
    base: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    keyRequired: true,
    vision: true,
  },
  ollama: {
    label: 'Ollama (local)',
    base: 'http://localhost:11434/v1',
    // The light text model stays the default because it loads in seconds on an
    // 8 GB machine; the two vision presets sit beside it in `models` below.
    model: 'llama3.2:latest',
    keyRequired: false,
    // The provider is text-first; only models carrying a projector take images.
    // aiSupportsVision() decides per model name — see src/utils/ai.js.
    vision: false,
    models: [
      { model: 'llama3.2:latest', label: 'Llama 3.2 · 3B', note: 'Fast, text only', vision: false },
      { model: 'moondream:latest', label: 'Moondream · 1.8B', note: 'Reads chart screenshots', vision: true },
      { model: 'qwen3-vl:8b', label: 'Qwen3-VL · 8B', note: 'Chart reasoning, reads screenshots', vision: true },
    ],
  },
};

// Checklist text as rules: trimmed, blank lines dropped, at most 12 of 160 characters.
export const checklistRules = (text) => String(text ?? '').split('\n').map((l) => l.trim().slice(0, 160)).filter(Boolean).slice(0, 12);
