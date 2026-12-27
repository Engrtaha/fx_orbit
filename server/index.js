// ── FxOrbit TradingView bridge ───────────────────────────────────────────────
// Streams realtime quotes + candles from TradingView (via the vendored
// @mathieuc/tradingview wrapper) to the FxOrbit frontend over WebSocket, and
// exposes small REST endpoints for health checks and one-off fetches.

import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import {
  getCandles,
  watchCandles,
  watchQuotes,
} from './vendor/Tradingview-API/dist/data/index.js';
import {
  isLoopback, hostAllowed, allowedOrigin, foreignRequest, brokerRefusal, requestUrl, sanitizeSubscribe, hasOwn, alertTarget,
  MAX_SUBSCRIBE_SYMBOLS,
} from './security.js';
import {
  TF_TO_TV, BUILT_TF, foldBars, toTvSymbol, normCandle, normHistory, normQuote, HISTORY_COUNT, MAX_CANDLES, BACKTEST_MAX_CANDLES, createResubscriber,
} from './feed.js';
import { CACHE_DIR, DEEP_BUILT, deepCandles, deepInstrument } from './history.js';
import { HISTORY_DB_FILE, openCandleStore } from './candleStore.js';
import { HISTORY_SYMBOLS, STORE_TFS, SYNC_MS, createHistory } from './historySync.js';
import { recentTicks } from './ticks.js';
import { COL_MS, LONG_SEC, bookProduct, coinbaseFeed, orderBook, stopOrderBooks } from './orderBook.js';
import { createCtrader, ctraderConfig, tokenStore } from './ctrader.js';
import { alertsConfig, createBridgeAlerts, orderWatch, telegramSender } from './alerts.js';
import { decodeEntities, mergeActuals, myfxEvents, orderFeed, utcUnix } from './newsParse.js';
import { scoreHeadlines, sentimentEnabled, sentimentStatus } from './sentiment.js';
import { createSocial, socialConfig } from './social.js';
import { loadFactory, summary as factorySummary } from './factory.js';
import { volCurve } from './vol.js';
import { createRulesTrial, trialConfig } from './rulesTrial.js';
import { transcribe, whisperStatus } from './transcribe.js';
import { brokerStatus, placeOrder } from './broker.js';
import { askClaudeCode } from './claudeCode.js';
import { createDesk, createFacts, createNest, createRadar, createTeam, nestConfig, priceFacts } from './team.js';
import { findLeaks, leaksText } from '../src/utils/leaks.js';
import { cotReport, cryptoDerivs, oandaBooks, policyRates, realRateTable } from './marketData.js';
import {
  backend, initDb, closeDb, dbStatus,
  saveNewsItems, recentNews, newsCount, pruneCalendar, saveTrades, loadTrades, deleteTrade, deletedTradeIds, fileStamp,
  loadComments, saveComment, loadShots, saveShot, shotCount, saveDrawings, loadDrawings, drawingCount, saveDays, loadDays,
} from './db/store.js';
import { cleanDay } from '../src/utils/dayRecord.js';
import { eventsIcs, pickEvents } from '../src/utils/ics.js';
import { cleanDrawing, footprintFromTicks, niceStep } from '../src/utils/drawings.js';
import { quoteColumns, quotedWalls, wallText } from '../src/utils/depth.js';

const PORT = Number(process.env.TV_PORT || 5178);
// '::' = dual-stack, so ws://localhost and ws://127.0.0.1 both resolve
const HOST = process.env.TV_HOST || '::';
const ALLOW_LAN = process.env.TV_ALLOW_LAN === '1';
const UPSTREAM_TIMEOUT_MS = 15_000;

// ── News proxy (ForexFactory calendar with Myfxbook's actuals · RSS, Alpha Vantage or Finnhub headlines) ───
// Proxied server-side so the browser never hits a third-party CORS wall and the
// key only ever travels to localhost. Every provider is normalized into ONE
// item shape so the frontend has a single serialization standard:
//   { kind, feed, id, time: unixSeconds, title, summary, url, source,
//     impact: 'high'|'medium'|'low', sentiment, confidence, currencies: [],
//     topics?, currency?, actual?, estimate?, previous?, unit? }

const FH_BASE = process.env.FH_BASE || 'https://finnhub.io/api/v1';
const AV_BASE = process.env.AV_BASE || 'https://www.alphavantage.co/query';
const FF_URL = process.env.FF_BASE || 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const AV_TOPICS = 'economy_monetary,economy_macro,economy_fiscal';
const NEWS_FRESH_MS = 5 * 60 * 1000;
const AV_FRESH_MS = 15 * 60 * 1000;

const IMPACT_BY_CODE = { H: 'high', HIGH: 'high', M: 'medium', MEDIUM: 'medium', L: 'low', LOW: 'low' };
const normImpact = (v) => IMPACT_BY_CODE[String(v ?? '').trim().toUpperCase()] ?? null;
// How sure a calendar listing's impact tier is, by tier.
const EVENT_CONFIDENCE = { high: 80, medium: 62, low: 48 };

const toUnix = (v) => {
  const n = typeof v === 'number' ? v * (v < 1e11 ? 1000 : 1) : Date.parse(v);
  return Number.isFinite(n) ? Math.floor(n / 1000) : null;
};

// Alpha Vantage stamps as YYYYMMDDTHHMMSS in UTC.
const avUnix = (v) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(String(v ?? ''));
  if (!m) return toUnix(v);
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000);
};

const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'CNH', 'SEK', 'NOK', 'XAU', 'XAG', 'BTC', 'ETH', 'SOL', 'XRP'];
const AV_SENTIMENT_MAP = {
  bullish: 'bullish', 'somewhat-bullish': 'bullish',
  bearish: 'bearish', 'somewhat-bearish': 'bearish',
  neutral: 'neutral', 'unknown': 'neutral',
};
// Topic weight + sentiment magnitude + tier-1 macro keywords + FX linkage,
// scaled into one impact tier. Thresholds are set so only genuinely
// market-moving headlines reach `high`.
const AV_TOPIC_WEIGHT = { economy_monetary: 1, economy_fiscal: 0.8, economy_macro: 0.6 };
const AV_TIER1 = /\b(FED|FOMC|ECB|BOJ|BOE|SNB|RBA|central bank|interest rate|rate decision|CPI|PPI|inflation|payroll|unemployment|jobless|GDP|yield|treasur)\w*/i;
const AV_FX_LINK = /\b(dollar|euro|yen|pound|franc|loonie|aud|nzd|usd|eur|jpy|gbp|gold|silver|sterling|gilt|currency|fx)\b/i;

// Plain-English names for the codes. Multi-word names first, and each match is
// masked, so "Canadian dollar" tags CAD without also tagging USD.
// Keep in step with the currency rows of NAME_PATTERNS in src/data/newsEngine.js:
// the server tagged "BoC holds rates" with no currency, so the desk hid it.
const CCY_NAMES = [
  ['CAD', /\b(?:canadian dollar|loonie|bank of canada|boc)\b/gi],
  ['AUD', /\b(?:australian dollar|aussie dollar|aussie|rba|reserve bank of australia)\b/gi],
  ['NZD', /\b(?:new zealand dollar|kiwi|rbnz)\b/gi],
  ['CHF', /\b(?:swiss franc|swissie|snb|franc)\b/gi],
  ['GBP', /\b(?:british pound|pound sterling|sterling|pound|cable|bank of england|boe|gilts?)\b/gi],
  ['JPY', /\b(?:japanese yen|yen|bank of japan|boj)\b/gi],
  ['EUR', /\b(?:euro area|eurozone|euro|ecb|lagarde)\b/gi],
  ['USD', /\b(?:u\.?s\.? dollar|us dollar|dollar|greenback|federal reserve|fomc|fed|powell|treasur(?:y|ies))\b/gi],
  ['XAU', /\b(?:gold|bullion)\b/gi],
  ['XAG', /\bsilver\b/gi],
  ['BTC', /\bbitcoin\b/gi],
  ['ETH', /\b(?:ethereum|ether)\b/gi],
  ['SOL', /\bsolana\b/gi],
  ['XRP', /\bripple\b/gi],
];
const CCY_ALT = CCYS.join('|');
const CCY_PAIR_RE = new RegExp(`\\b(${CCY_ALT})\\/?(${CCY_ALT})\\b`, 'g'); // EUR/USD, EURUSD
const CCY_CODE_RE = new RegExp(`\\b(${CCY_ALT})\\b`, 'g');

// Currencies a headline touches, in the order the text first names them, so
// the first entry is the story's subject. The old substring scan walked a fixed
// USD-first list — "DECADE" tagged CAD, "EUROPEAN" EUR — and put USD first on
// every headline that mentioned the dollar anywhere.
function avCurrencies(feed) {
  const hits = [];
  let text = ` ${feed.title ?? ''} ${feed.summary ?? ''} `;
  for (const [code, re] of CCY_NAMES) {
    text = text.replace(re, (m, at) => { hits.push([at, code]); return ' '.repeat(m.length); });
  }
  text = text.replace(CCY_PAIR_RE, (m, a, b, at) => {
    hits.push([at, a], [at + 1, b]);
    return ' '.repeat(m.length);
  });
  for (const m of text.matchAll(CCY_CODE_RE)) hits.push([m.index, m[1]]);
  const out = [...new Set(hits.sort((a, b) => a[0] - b[0]).map(([, c]) => c))];
  for (const t of feed.ticker_sentiment ?? []) {
    // Alpha Vantage tickers read FOREX:USD / FOREX:EURUSD.
    const tk = String(t.ticker ?? '').toUpperCase().replace(/^FOREX:/, '');
    for (const c of CCYS) if ((tk === c || (tk.length === 6 && tk.includes(c))) && !out.includes(c)) out.push(c);
  }
  return out;
}

function avItem(feed) {
  const time = avUnix(feed.time_published);
  const title = String(feed.title ?? '').trim();
  const scoreRaw = Number(feed.overall_sentiment_score);
  const mag = Number.isFinite(scoreRaw) ? Math.abs(scoreRaw) : 0;
  const topics = (feed.topics ?? []).map((t) => String(t.topic ?? '').toLowerCase());
  const relevance = (feed.ticker_sentiment ?? []).reduce(
    (best, t) => Math.max(best, Number(t.relevance_score) || 0), 0,
  );

  let weight = 0.2;
  for (const t of topics) weight = Math.max(weight, AV_TOPIC_WEIGHT[t] ?? 0.2);
  const text = `${title} ${feed.summary ?? ''}`;
  const currencies = avCurrencies(feed);
  let score = weight + Math.min(0.8, mag);
  if (AV_TIER1.test(text)) score += 1.4;
  if (AV_FX_LINK.test(text)) score += 0.5;
  if (currencies.length && relevance > 0.7) score += 0.6;

  const impact = score >= 2.6 ? 'high' : score >= 1.7 ? 'medium' : 'low';
  const label = String(feed.overall_sentiment_label ?? '').toLowerCase();
  return {
    kind: 'headline',
    feed: 'news',
    id: `AV:${time}:${title}`,
    time,
    title,
    summary: String(feed.summary ?? '').trim(),
    url: feed.url ?? null,
    source: feed.source ?? null,
    topics,
    impact,
    sentiment: AV_SENTIMENT_MAP[label] ?? 'neutral',
    sentimentScore: Number.isFinite(scoreRaw) ? +scoreRaw.toFixed(3) : null,
    confidence: Math.min(92, Math.max(35, Math.round(40 + score * 14))),
    currencies,
  };
}

async function fhGet(path, params, token) {
  const url = new URL(FH_BASE + path);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  url.searchParams.set('token', token);
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(String(body?.error ?? `Finnhub HTTP ${res.status}`));
  return body ?? {};
}

async function avItems({ token, topics, limit }) {
  const url = new URL(AV_BASE);
  url.searchParams.set('function', 'NEWS_SENTIMENT');
  url.searchParams.set('topics', topics || AV_TOPICS);
  url.searchParams.set('sort', 'LATEST');
  url.searchParams.set('limit', String(Math.min(1000, Math.max(50, Number(limit) || 200))));
  if (token) url.searchParams.set('apikey', token);
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Alpha Vantage HTTP ${res.status}`);
  if (body?.['Error Message']) throw new Error(String(body['Error Message']));
  if (body?.Information) throw new Error(String(body.Information));
  // A throttle reply under 'Note' (or any other shape) has no feed: an error,
  // so the cached desk is served instead of an empty one.
  if (!Array.isArray(body?.feed)) throw new Error(String(body?.Note ?? 'Alpha Vantage returned no feed'));
  return body.feed.map(avItem).filter((i) => i.time && i.title).sort((a, b) => b.time - a.time);
}

async function finnhubItems({ token, category, from, to }) {
  const warnings = [];
  const items = [];

  try {
    const cal = await fhGet('/calendar/economic', { from, to }, token);
    for (const e of cal.economicCalendar ?? []) {
      const time = utcUnix(e.time ?? e.date);
      const title = String(e.event ?? e.title ?? '').trim();
      if (!time || !title) continue;
      items.push({
        kind: 'event',
        feed: 'calendar',
        id: `EVT:${time}:${title}`,
        time,
        title,
        summary: '',
        url: null,
        source: e.country ?? null,
        topics: [],
        impact: normImpact(e.impact) ?? 'low',
        sentiment: 'neutral',
        sentimentScore: null,
        confidence: EVENT_CONFIDENCE[normImpact(e.impact) ?? 'low'],
        currencies: String(e.currency ?? '').toUpperCase() ? [String(e.currency).toUpperCase()] : [],
        currency: String(e.currency ?? '').toUpperCase() || null,
        actual: e.actual ?? null,
        estimate: e.estimate ?? null,
        previous: e.previous ?? e.prev ?? null,
        unit: e.unit ?? null,
      });
    }
  } catch (err) {
    warnings.push(`Economic calendar unavailable: ${err.message}`);
  }

  try {
    const news = await fhGet('/news', { category }, token);
    for (const n of news ?? []) {
      const time = toUnix(n.datetime ?? n.time);
      const title = String(n.headline ?? n.title ?? '').trim();
      if (!time || !title) continue;
      items.push({
        kind: 'headline',
        feed: 'news',
        id: `NEWS:${time}:${title}`,
        time,
        title,
        summary: String(n.summary ?? '').trim(),
        url: n.url ?? null,
        source: n.source ?? null,
        topics: [],
        impact: 'low',
        sentiment: 'neutral',
        sentimentScore: null,
        confidence: 50,
        currencies: avCurrencies({ title, summary: n.summary ?? '' }),
      });
    }
  } catch (err) {
    warnings.push(`Headlines unavailable: ${err.message}`);
  }

  return { items: items.sort((a, b) => b.time - a.time).slice(0, 200), warnings };
}

// ForexFactory publishes the whole week as one static JSON feed (keyless).
function ffItem(e) {
  const time = toUnix(e.date);
  const title = String(e.title ?? '').trim();
  const currency = String(e.country ?? '').toUpperCase() || null;
  const impact = normImpact(e.impact) ?? 'low';
  return {
    kind: 'event',
    feed: 'calendar',
    id: `FF:${time}:${title}`,
    time,
    title,
    summary: '',
    url: null,
    source: 'ForexFactory',
    topics: [],
    impact,
    sentiment: 'neutral',
    sentimentScore: null,
    confidence: EVENT_CONFIDENCE[impact],
    currencies: currency ? [currency] : [],
    currency,
    actual: null,
    estimate: e.forecast ? String(e.forecast) : null,
    previous: e.previous ? String(e.previous) : null,
    unit: null,
  };
}

async function ffItems() {
  const res = await fetch(FF_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`ForexFactory HTTP ${res.status}`);
  const body = await res.json().catch(() => null);
  if (!Array.isArray(body)) throw new Error('ForexFactory returned an unexpected payload');
  return body
    .filter((e) => String(e.impact ?? '').toLowerCase() !== 'holiday')
    .map(ffItem)
    .filter((i) => i.time && i.title);
}

// The week from ForexFactory with today's printed figures from Myfxbook
// (newsParse.mergeActuals). Without the second feed the calendar is as before.
const MYFX_URL = process.env.MYFX_BASE || 'https://www.myfxbook.com/rss/forex-economic-calendar-events';
// Myfxbook lists one day, so a figure is remembered for as long as its event
// is in the week's file, and read back from the archive after a restart.
let printedActuals = null;
async function calendarItems() {
  const [events, printed] = await Promise.all([
    ffItems(),
    fetch(MYFX_URL, { headers: { 'User-Agent': RSS_UA }, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
      .then((res) => (res.ok ? res.text() : '')).then(myfxEvents).catch(() => []),
  ]);
  if (!printedActuals) {
    const saved = await recentNews({ limit: 500, feed: 'calendar' }).catch(() => []);
    printedActuals = new Map(saved.filter((i) => i.actual).map((i) => [i.id, i.actual]));
  }
  const merged = mergeActuals(events, printed)
    .map((ev) => (ev.actual == null && printedActuals.has(ev.id) ? { ...ev, actual: printedActuals.get(ev.id) } : ev));
  printedActuals = new Map(merged.filter((ev) => ev.actual != null).map((ev) => [ev.id, ev.actual]));
  return merged;
}

// ── RSS headlines (keyless) ─────────────────────────────────────────────────
// FX/macro wires publish RSS with real publish times, so the desk can lead
// with genuinely current headlines instead of a quota-limited API that lags.
// Every feed here answered with dated items when it was added (2026-12-23).
// `ccy`: what a central bank's own release is about when its title names no
// currency ("Monetary policy decision"). investingLive is ForexLive's new name.
const RSS_FEEDS = [
  { name: 'FXStreet', url: 'https://www.fxstreet.com/rss/news' },
  { name: 'FXStreet Analysis', url: 'https://www.fxstreet.com/rss/analysis' },
  { name: 'investingLive', url: 'https://investinglive.com/feed/news' },
  { name: 'investingLive', url: 'https://investinglive.com/feed/centralbank' },
  { name: 'ActionForex', url: 'https://www.actionforex.com/feed/' },
  { name: 'Investing.com', url: 'https://www.investing.com/rss/news_1.rss' },
  { name: 'Investing.com', url: 'https://www.investing.com/rss/news_95.rss' },
  { name: 'Investing.com', url: 'https://www.investing.com/rss/news_11.rss' },
  { name: 'Investing.com', url: 'https://www.investing.com/rss/news_301.rss' },
  { name: 'CNBC Markets', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' },
  { name: 'CNBC Economy', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { name: 'WSJ Markets', url: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain' },
  { name: 'FT Markets', url: 'https://www.ft.com/markets?format=rss' },
  { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml', ccy: 'USD' },
  { name: 'ECB', url: 'https://www.ecb.europa.eu/rss/press.html', ccy: 'EUR' },
  { name: 'Bank of England', url: 'https://www.bankofengland.co.uk/rss/news', ccy: 'GBP' },
  { name: 'Bank of Japan', url: 'https://www.boj.or.jp/en/rss/whatsnew.xml', ccy: 'JPY' },
  { name: 'SNB', url: 'https://www.snb.ch/public/en/rss/pressrel', ccy: 'CHF' },
  { name: 'Bank of Canada', url: 'https://www.bankofcanada.ca/content_type/press-releases/feed/', ccy: 'CAD' },
  { name: 'RBA', url: 'https://www.rba.gov.au/rss/rss-cb-media-releases.xml', ccy: 'AUD' },
  { name: 'RBNZ', url: 'https://www.rbnz.govt.nz/feeds/news', ccy: 'NZD' },
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed' },
];
const RSS_FRESH_MS = 3 * 60 * 1000;
// One slow site must not hold every headline back for the full upstream wait.
const RSS_TIMEOUT_MS = 8000;
// A central bank's feed reaches back months; the desk reads the last three days.
const RSS_MAX_AGE_S = 3 * 86400;
const RSS_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const RSS_HIGH = /\b(FED|FOMC|ECB|BOJ|BOE|SNB|RBA|RBNZ|CENTRAL BANK|INTEREST RATES?|RATE CUT|RATE HIKE|RATE DECISION|POLICY RATE|BANK RATE|MONETARY POLICY|CPI|PPI|INFLATION|PAYROLLS?|NFP|UNEMPLOYMENT|JOBLESS|GDP|RECESSION|YIELDS?|TREASUR\w*|TARIFFS?|SANCTIONS?|INTERVENTION|DEFAULTS?|CRISIS)\b/i;
const RSS_MED = /\b(PMI|RETAIL|PRODUCTION|MANUFACTURING|TRADE|SENTIMENT|CONFIDENCE|BONDS?|STOCKS?|EQUITIES|EARNINGS|OILS?|GOLD|SILVER|DOLLAR|EURO|YEN|POUND|FRANC|BUDGET|HOUSING|CONSUMER|JOBS|EMPLOYMENT|INVENTORIES|CRYPTO|BITCOIN|NASDAQ|DOW)\b/i;

const rssText = (v) => decodeEntities(
  String(v ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
).replace(/\s+/g, ' ').trim();

const rssTag = (block, name) => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? rssText(m[1]) : '';
};

// RSS stamps are RFC 822 ("Tue, 06 Oct 2026 10:01:00 GMT"); Investing.com
// emits a bare "YYYY-MM-DD HH:MM:SS" that must be read as UTC, not local.
function rssUnix(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const flat = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(s);
  const n = flat
    ? Date.parse(`${flat[1]}-${flat[2]}-${flat[3]}T${flat[4]}:${flat[5]}:${flat[6]}Z`)
    : Date.parse(s);
  return Number.isFinite(n) ? Math.floor(n / 1000) : null;
}

function rssItem(block, source, ccy) {
  const title = rssTag(block, 'title');
  if (!title) return null;
  const link = rssTag(block, 'link') || rssTag(block, 'guid') || null;
  const summary = rssTag(block, 'description').slice(0, 400);
  const time = rssUnix(rssTag(block, 'pubDate') || rssTag(block, 'dc:date') || rssTag(block, 'published') || rssTag(block, 'updated'));
  if (!time) return null;
  const text = `${title} ${summary}`;
  const impact = RSS_HIGH.test(text) ? 'high' : RSS_MED.test(text) ? 'medium' : 'low';
  return {
    kind: 'headline',
    feed: 'news',
    id: `RSS:${link || `${source}:${title}`}`,
    time,
    title,
    summary,
    url: link,
    source,
    topics: [],
    impact,
    sentiment: 'neutral',
    sentimentScore: null,
    confidence: { high: 68, medium: 56, low: 46 }[impact],
    currencies: ((found) => (found.length || !ccy ? found : [ccy]))(avCurrencies({ title, summary })),
  };
}

async function rssItems() {
  const warnings = [];
  const out = [];
  const oldest = Date.now() / 1000 - RSS_MAX_AGE_S;
  await Promise.all(RSS_FEEDS.map(async ({ name, url, ccy }) => {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': RSS_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      let n = 0;
      for (const chunk of xml.split(/<item[\s>]/i).slice(1)) {
        const item = rssItem(chunk.split(/<\/item>/i)[0], name, ccy);
        if (!item) continue;
        n += 1;
        if (item.time >= oldest) out.push(item);
      }
      if (!n) warnings.push(`${name}: no items parsed (${new URL(url).pathname})`);
    } catch (err) {
      warnings.push(`${name}: ${String(err?.message ?? err)} (${new URL(url).pathname})`);
    }
  }));
  if (!out.length) throw new Error(warnings.join(' · ') || 'No RSS items returned');
  const seen = new Set();
  return {
    items: out.sort((a, b) => b.time - a.time)
      .filter((i) => { const k = i.title.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }),
    warnings,
  };
}

// Free news tiers are quota-limited (Alpha Vantage: 25 requests/day), so good
// pulls are cached and stale data beats an empty desk when the quota runs out.
const newsCache = new Map();

// Two tabs opening the News page at once share one upstream call (one of
// Alpha Vantage's 25 a day), not one each.
const newsLoading = new Map();

function cachedFeed(name, freshMs, load) {
  const hit = newsCache.get(name);
  if (hit && Date.now() - hit.at < freshMs) return Promise.resolve({ items: hit.items, warnings: hit.warnings ?? [], at: hit.at, stale: false });
  let pending = newsLoading.get(name);
  if (!pending) {
    pending = loadFeed(name, load).finally(() => newsLoading.delete(name));
    newsLoading.set(name, pending);
  }
  return pending;
}

async function loadFeed(name, load) {
  const hit = newsCache.get(name);
  // A key or topic list seen once must not stay in memory forever.
  if (newsCache.size > 20) for (const k of [...newsCache.keys()].slice(0, newsCache.size - 20)) newsCache.delete(k);
  try {
    const loaded = await load();
    const items = Array.isArray(loaded) ? loaded : loaded.items;
    const extra = Array.isArray(loaded) ? [] : loaded.warnings ?? [];
    if (items.length) newsCache.set(name, { at: Date.now(), items, warnings: extra });
    return { items, warnings: extra, at: Date.now(), stale: false };
  } catch (err) {
    if (hit) return { items: hit.items, warnings: hit.warnings ?? [], at: hit.at, stale: true, error: String(err?.message ?? err) };
    throw err;
  }
}

async function newsFeed({ sources, token, newsProvider, topics, category, from, to }) {
  const want = String(sources || 'calendar,news').split(',').map((s) => s.trim()).filter(Boolean);
  const items = [];
  const warnings = [];
  const meta = {};

  if (want.includes('calendar')) {
    try {
      const r = await cachedFeed('ff', NEWS_FRESH_MS, calendarItems);
      items.push(...r.items);
      meta.calendarAt = r.at;
    } catch (err) {
      warnings.push(`Economic calendar unavailable: ${err.message}`);
    }
  }

  if (want.includes('news')) {
    if (newsProvider === 'rss') {
      try {
        const r = await cachedFeed('rss', RSS_FRESH_MS, rssItems);
        items.push(...r.items);
        warnings.push(...r.warnings);
        meta.newsAt = r.at;
        if (r.stale) {
          warnings.push(`Headlines cached from ${new Date(r.at).toISOString().slice(11, 16)} UTC — upstream said: ${r.error}`);
        }
      } catch (err) {
        warnings.push(`Headlines unavailable: ${err.message}`);
      }
    } else if (!token) {
      warnings.push('Macro headlines need a news API key.');
    } else if (newsProvider === 'finnhub') {
      const r = await finnhubItems({ token, category, from, to });
      items.push(...r.items);
      warnings.push(...r.warnings);
      meta.newsAt = Date.now();
    } else {
      try {
        const r = await cachedFeed(`av:${token}:${topics || AV_TOPICS}`, AV_FRESH_MS, () => avItems({ token, topics }));
        items.push(...r.items);
        meta.newsAt = r.at;
        if (r.stale) {
          warnings.push(`Headlines cached from ${new Date(r.at).toISOString().slice(11, 16)} UTC — upstream said: ${r.error}`);
        }
      } catch (err) {
        warnings.push(`Headlines unavailable: ${err.message}`);
      }
    }
  }

  if (want.includes('social') && social.enabled) {
    items.push(...social.items());
    meta.social = social.status();
  }

  const seen = new Set();
  const deduped = [];
  for (const i of items) {
    if (seen.has(i.id)) continue;
    seen.add(i.id);
    deduped.push(i);
  }
  // Current and recent items lead the feed; scheduled events follow soonest-first,
  // so the desk reads what happened before what is coming.
  const nowSec = Math.floor(Date.now() / 1000);
  return { items: await scoreHeadlines(orderFeed(deduped, nowSec)), warnings, meta };
}

// The saved price history (candleStore.js), opened on first use. null when the
// file cannot be opened: the bridge then fetches every time, as it used to.
let candleStore = null;
let historyApi = null;
function history() {
  if (historyApi) return historyApi;
  try {
    candleStore = openCandleStore();
    historyApi = createHistory({
      store: candleStore,
      deepInstrument,
      deepCandles,
      tvBars: async (symbol, tf, count) => normHistory(await getCandles({ symbol: toTvSymbol(symbol), timeframe: TF_TO_TV[tf], count }), BACKTEST_MAX_CANDLES),
    });
  } catch (err) {
    console.warn(`[history] saved history unavailable — ${err.message}`);
  }
  return historyApi;
}

const json = (res, code, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
};

// The terminal's own page may read these responses; nothing else may. An
// unlisted (or absent) Origin simply gets no CORS header back, so a foreign page
// can open a socket but can never read a line of the trade archive. The archive
// and the news key are private local data, so no response is ever cacheable.
function applyCors(req, res) {
  const origin = allowedOrigin(req.headers.origin);
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

const MAX_BODY = 4 * 1024 * 1024;

// Reads a raw request body; resolves null when it is over MAX_BODY.
function readRaw(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(null));
  });
}

// Reads and parses a JSON request body; resolves null on malformed/oversized input.
function readJson(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

// This machine's own small files (waiting orders, recorded order books), outside the repo.
const LOCAL_DIR = process.env.FXORBIT_LOCAL_DIR || path.dirname(CACHE_DIR);
const waitingOrders = orderWatch(path.join(LOCAL_DIR, 'orders.json'));

// This machine's id, stamped on the trades it opens: a synced book also holds the
// other machine's open trades, and only the machine that opened one manages its
// exits (marketEngine.manages). Made once, kept here, never in git.
let machine = null;
function machineId() {
  if (machine) return machine;
  const file = path.join(LOCAL_DIR, 'machine-id');
  try { machine = readFileSync(file, 'utf8').trim(); } catch { /* first run */ }
  if (!/^[\w-]{8,64}$/.test(machine ?? '')) {
    machine = randomUUID();
    try { mkdirSync(LOCAL_DIR, { recursive: true }); writeFileSync(file, machine); } catch { /* kept for this run only */ }
  }
  return machine;
}

// A forex order book, when a cTrader demo account is set up in .env (read only).
const ENV_FILE = new URL('../.env', import.meta.url);

// X and Reddit posts (social.js), tagged with the desk's own impact and
// currency read and archived as they arrive.
const social = createSocial({
  config: socialConfig(process.env, ENV_FILE),
  classify: (text) => ({
    impact: RSS_HIGH.test(text) ? 'high' : RSS_MED.test(text) ? 'medium' : 'low',
    currencies: avCurrencies({ title: text, summary: '' }),
  }),
  save: saveNewsItems,
});
// The forward test of rules from Reddit and YouTube (rulesTrial.js).
const rulesTrial = createRulesTrial({ script: trialConfig(process.env, ENV_FILE) });
// TradingView's bars for one instrument, newest last (a built timeframe is folded from a finer one).
async function tvBars(symbol, tf, count, cap = MAX_CANDLES) {
  const built = hasOwn(BUILT_TF, tf) ? BUILT_TF[tf] : null;
  const raw = await getCandles({
    symbol: toTvSymbol(symbol), timeframe: TF_TO_TV[built?.from ?? tf], count: built ? Math.min(BACKTEST_MAX_CANDLES, count * 2 + 1) : count,
  });
  return built ? foldBars(normHistory(raw, BACKTEST_MAX_CANDLES), built.sec).slice(-count) : normHistory(raw, cap);
}

// The agent team (server/team.js): it decides here and writes its memory to the
// Context Nest vault named in .env; the page that holds the engine opens the trade.
const nestCfg = nestConfig(process.env, ENV_FILE);
const teamMemory = nestCfg ? createNest(nestCfg) : null;
const teamDesk = createDesk({
  team: createTeam({
    ask: askClaudeCode,
    memory: teamMemory,
    facts: createFacts({
      bars: tvBars,
      news: recentNews,
      trades: loadTrades,
      context: async () => {
        const [cot, real] = await Promise.all([cotReport().catch(() => null), realRateTable().catch(() => null)]);
        return { positioning: cot?.currencies, rates: real?.rates };
      },
      leaks: (trades) => leaksText(findLeaks(trades)),
    }),
  }),
  file: path.join(LOCAL_DIR, 'team.json'),
  radar: createRadar({ bars: tvBars }),
  quote: async (symbol, tf) => priceFacts(symbol, tf, await tvBars(symbol, tf, 220)),
  daily: (symbol) => tvBars(symbol, '1D', 60),
  ask: askClaudeCode,
  memory: teamMemory,
  trades: loadTrades,
  log: (m) => console.log(m),
});
const ctraderCfg = ctraderConfig(process.env, ENV_FILE);
const ctrader = ctraderCfg
  ? createCtrader(ctraderCfg, { store: tokenStore(path.join(LOCAL_DIR, 'ctrader-token.json'), ctraderCfg), log: (m) => console.log(m) }) : null;
const brokerBook = (symbol) => !!ctrader && !bookProduct(symbol) && /^[A-Z]{3}\/[A-Z]{3}$/.test(symbol);

// The recording of an instrument's book, or null where there is none.
function bookOf(symbol, opts = {}) {
  const product = bookProduct(symbol);
  if (product) return orderBook(symbol, { feed: (rec, onError) => coinbaseFeed(product, rec, onError), dir: LOCAL_DIR, ...opts });
  // A broker's forex depth spans a few pips: finer rows.
  if (brokerBook(symbol)) return orderBook(symbol, { feed: (rec, onError) => ctrader.follow(symbol, rec, onError), fraction: 1e-5, dir: LOCAL_DIR, ...opts });
  return null;
}

// Big-order alerts: instrument -> least size, set on the Liquidity page and kept
// on this machine, so they go on after a restart with the browser closed.
const WALL_ALERTS = path.join(LOCAL_DIR, 'liquidity-alerts.json');
let wallAlerts = {};
try { wallAlerts = JSON.parse(readFileSync(WALL_ALERTS, 'utf8')) ?? {}; } catch { /* none set */ }
let sendTelegram = null; // set when a bot is configured (startBridgeAlerts)
function armWallAlert(symbol, min) {
  bookOf(symbol, {
    alert: min > 0 ? {
      min,
      onEvent: (ev) => {
        const text = wallText(symbol, ev);
        for (const c of wss.clients) if (c.readyState === 1) c.send(JSON.stringify({ type: 'notice', text }));
        sendTelegram?.(`FX Orbit · ${text}`).catch((err) => console.log(`[alerts] Telegram failed: ${err.message}`));
      },
    } : null,
  });
}

const REFUSED = (res, why) => json(res, 403, { ok: false, error: why });

// One browser push is the whole visible book; anything bigger is not the app.
const MAX_SYNC_ROWS = 5000;
// Drawings are small JSON rows in the committed file.
const MAX_DRAWING_PUSH = 1000;
const MAX_DRAWINGS_TOTAL = 20_000;
// Screenshots live in the committed database: small and few.
const MAX_SHOT_CHARS = 200 * 1024;
const MAX_SHOTS_PER_TRADE = 3;
// ~200 KB each at most: 150 keeps the committed file well under GitHub's 100 MB limit.
const MAX_SHOTS_TOTAL = 150;

async function handle(req, res) {
  const url = requestUrl(req.url, req.headers.host);
  if (!url) return json(res, 400, { ok: false, error: 'bad request' });

  // The bind is '::' so both localhost names work, which also puts the bridge on
  // every interface of the machine. Loopback-only by default; TV_ALLOW_LAN=1
  // opens it deliberately.
  if (!ALLOW_LAN && !isLoopback(req.socket.remoteAddress)) {
    return REFUSED(res, 'bridge accepts local clients only (set TV_ALLOW_LAN=1 to share it)');
  }
  // DNS rebinding arrives from 127.0.0.1 with the attacker's Host header, so the
  // peer check above cannot catch it.
  if (!hostAllowed(req.headers.host, ALLOW_LAN)) {
    return REFUSED(res, 'Host header must be a loopback name');
  }
  if (foreignRequest(req.headers)) {
    return REFUSED(res, 'requests from other sites are refused');
  }
  applyCors(req, res);

  // The browser sends JSON bodies with a preflight; without this the POST
  // from the terminal is blocked before it reaches the trade routes.
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-News-Key',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  if (url.pathname === '/api/rules-trial') return json(res, 200, rulesTrial.state());
  // Rerun the job now (it reuses its own result under three hours old): a rule added outside shows without a restart.
  if (url.pathname === '/api/rules-trial/refresh' && req.method === 'POST') { await rulesTrial.refresh(); return json(res, 200, rulesTrial.state()); }
  // VIX over VIX3M by day, for the gold Friday rule (src/data/volCurve.js).
  if (url.pathname === '/api/vol') return json(res, 200, { ok: true, rows: await volCurve(getCandles) });
  // The strategy factory's pipeline (server/factory.js writes the file; a scheduled job runs it).
  if (url.pathname === '/api/factory') return json(res, 200, { ok: true, ...factorySummary(loadFactory()) });

  if (url.pathname === '/api/status') {
    return json(res, 200, {
      ok: true,
      service: 'fxorbit-tv-bridge',
      uptimeSec: Math.round(process.uptime()),
      sockets: wss.clients.size,
      db: dbStatus(),
      dbBackend: backend,
      sentiment: sentimentStatus(),
      social: social.status(),
      whisper: whisperStatus(),
      // The bridge sends line alerts itself (server/alerts.js): the page then does not.
      drawingAlerts: !!bridgeAlerts,
    });
  }

  if (url.pathname === '/api/candles') {
    const symbol = url.searchParams.get('symbol');
    const tf = url.searchParams.get('tf') || '1m';
    // hasOwn, not truthiness: TF_TO_TV['constructor'] is a function and would
    // otherwise sail through validation and be handed to TradingView as a tf.
    if (!symbol || symbol.length > 24 || !(hasOwn(TF_TO_TV, tf) || hasOwn(BUILT_TF, tf))) {
      return json(res, 400, { ok: false, error: 'missing/unknown symbol or tf' });
    }
    // backtest=1 lifts the cap for the Strategies page's backtest; the live
    // chart keeps MAX_CANDLES.
    const cap = url.searchParams.get('backtest') === '1' ? BACKTEST_MAX_CANDLES : MAX_CANDLES;
    const count = Math.min(cap, Math.max(1, Number(url.searchParams.get('count')) || HISTORY_COUNT));
    // deep=1 (backtests): years of FX/metal history from Dukascopy when it
    // carries the pair and timeframe; TradingView's bars otherwise, or when that
    // download fails — the reply says which in `source` and why in `warning`.
    let warning = null;
    if (cap === BACKTEST_MAX_CANDLES && url.searchParams.get('deep') === '1') {
      // The saved series first (historySync.js): the same bars every time, and
      // only the new ones are downloaded. A short Dukascopy series, or a store
      // that cannot be opened, falls through to the fetch below.
      try {
        const kept = await history()?.stored(symbol, tf);
        if (kept?.candles.length && (kept.source !== 'dukascopy' || kept.candles.length > count)) {
          return json(res, 200, { ok: true, symbol, tf, source: kept.source, saved: true, warning: kept.warning, candles: kept.candles });
        }
      } catch (err) {
        console.warn(`[history] ${symbol} ${tf}: ${String(err?.message ?? err).slice(0, 160)}`);
      }
      try {
        const fold = hasOwn(DEEP_BUILT, tf) ? DEEP_BUILT[tf] : null;
        const instrument = await deepInstrument(symbol, fold?.from ?? tf);
        if (instrument) {
          const bars = await deepCandles(symbol, fold?.from ?? tf, instrument);
          const candles = fold ? foldBars(bars, fold.sec) : bars;
          if (candles.length > count) return json(res, 200, { ok: true, symbol, tf, source: 'dukascopy', candles });
          warning = `Dukascopy returned only ${candles.length} bars`;
        }
      } catch (err) {
        warning = `Long history unavailable (${String(err?.message ?? err).slice(0, 160)})`;
      }
    }
    try {
      return json(res, 200, { ok: true, symbol, tvSymbol: toTvSymbol(symbol), tf, source: 'tradingview', warning, candles: await tvBars(symbol, tf, count, cap) });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err) });
    }
  }

  // What is saved (GET) and a download of the standard set or of the symbols
  // and timeframes named (POST, this machine only: it is minutes of downloads).
  if (url.pathname === '/api/history') {
    const h = history();
    if (!h) return json(res, 503, { ok: false, error: 'The history file could not be opened.' });
    if (req.method === 'POST') {
      const refusal = brokerRefusal(req);
      if (refusal) return json(res, 403, { ok: false, error: 'History downloads are local-only.' });
      const b = (await readJson(req)) ?? {};
      const symbols = Array.isArray(b.symbols) ? b.symbols.filter((x) => typeof x === 'string' && x.length <= 24).slice(0, 60) : HISTORY_SYMBOLS;
      const tfs = Array.isArray(b.tfs) ? b.tfs.filter((x) => STORE_TFS.includes(x)) : STORE_TFS;
      void h.backfill(symbols, tfs).then((r) => console.log(`[history] download finished: ${r.done} series, ${r.failed.length} failed`));
      return json(res, 202, { ok: true, progress: h.progress() });
    }
    return json(res, 200, { ok: true, file: HISTORY_DB_FILE, progress: h.progress(), series: candleStore.coverage() });
  }

  if (url.pathname === '/api/news') {
    const day = 86400000;
    const now = Date.now();
    const date = (offset) => new Date(now + offset * day).toISOString().slice(0, 10);
    const params = {
      sources: url.searchParams.get('sources') || 'calendar,news',
      // Header first (the app); ?token= still works for scripts and old tabs.
      token: String(req.headers['x-news-key'] ?? url.searchParams.get('token') ?? '').trim(),
      newsProvider: ['finnhub', 'rss'].includes(url.searchParams.get('newsProvider')) ? url.searchParams.get('newsProvider') : 'alphavantage',
      topics: url.searchParams.get('topics') || undefined,
      category: url.searchParams.get('category') || 'forex',
      from: url.searchParams.get('from') || date(-1),
      to: url.searchParams.get('to') || date(7),
    };
    try {
      const feed = await newsFeed(params);
      // Archive every pulled item into SQLite; the response never blocks on it.
      void saveNewsItems(feed.items)
        .then(() => {
          // ForexFactory ids carry the time, so a rescheduled event arrives as a
          // new row; drop archived FF rows in the pulled week it no longer lists.
          const ff = feed.items.filter((i) => String(i.id).startsWith('FF:'));
          return ff.length ? pruneCalendar('FF:', ff.map((i) => i.id), Math.min(...ff.map((i) => i.time)), Math.max(...ff.map((i) => i.time))) : 0;
        })
        .catch(() => { /* offline mode */ });
      return json(res, 200, {
        ok: true,
        fetchedAt: Math.floor(now / 1000),
        sources: params.sources,
        newsProvider: params.newsProvider,
        range: { from: params.from, to: params.to },
        ...feed,
      });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err) });
    }
  }

  // Local dictation (server/transcribe.js): raw 16 kHz mono float32 samples in, { text } out.
  if (url.pathname === '/api/transcribe' && req.method === 'POST') {
    const buf = await readRaw(req);
    if (!buf) return json(res, 413, { ok: false, error: 'audio too large' });
    try {
      const r = await transcribe(buf);
      return r.error ? json(res, r.code, { ok: false, error: r.error }) : json(res, 200, { ok: true, text: r.text });
    } catch (err) {
      return json(res, 500, { ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  }

  // The economic calendar for a calendar app: /api/calendar.ics?impact=high,medium&ccy=USD,EUR
  // (impact defaults to high; no ccy means every currency). Desktop calendar
  // apps on this machine can subscribe to it; the bridge stays local-only.
  if (url.pathname === '/api/calendar.ics' && req.method === 'GET') {
    const list = (k, d) => (url.searchParams.get(k) ?? d).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20);
    try {
      const feed = await newsFeed({ sources: 'calendar' });
      const events = pickEvents(feed.items, { impacts: list('impact', 'high'), currencies: list('ccy', '') });
      const body = eventsIcs(events);
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Content-Disposition': 'inline; filename="fx-orbit-calendar.ics"' });
      return res.end(body);
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  }

  // Tick footprints for 1-minute charts: /api/footprint?symbol=XAU/USD&step=0.1&hours=4.
  // FX and metals only (Dukascopy's ticks); rows sit on multiples of `step`.
  if (url.pathname === '/api/footprint' && req.method === 'GET') {
    const symbol = url.searchParams.get('symbol');
    const step = Number(url.searchParams.get('step'));
    const hours = Math.min(6, Math.max(0.5, Number(url.searchParams.get('hours')) || 4));
    // The window's end (ms): now, or the chart's last candle when the market is
    // shut, so a weekend still shows Friday's last hours. Within the past week.
    const nowMs = Date.now();
    const end = Math.min(nowMs, Math.max(nowMs - 7 * 86400e3, Number(url.searchParams.get('end')) || nowMs));
    if (!symbol || symbol.length > 24 || !(step > 0) || !Number.isFinite(step)) {
      return json(res, 400, { ok: false, error: 'missing symbol or step' });
    }
    try {
      const instrument = await deepInstrument(symbol, '1m');
      if (!instrument) return json(res, 404, { ok: false, error: `no tick data for ${symbol} (FX and metals only)` });
      const ticks = await recentTicks(instrument, hours, { now: end });
      const footprints = footprintFromTicks(ticks, 60, step);
      // A runaway step (too fine for the prices) would make huge rows lists.
      if (footprints.some((f) => f.rows.length > 400)) return json(res, 400, { ok: false, error: 'step too small for these prices' });
      return json(res, 200, { ok: true, source: 'dukascopy', ticks: ticks.length, footprints });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  }

  // Liquidity: /api/depth?symbol=BTC/USD&since=<t> gives the recorded order book
  // (crypto, or forex with cTrader; range=day for 24 hours in 30-second columns,
  // walls=1 for the biggest orders alone), /api/depth?symbol=EUR/USD the
  // size quoted at the best bid and ask over the last 6 hours (FX and metals).
  if (url.pathname === '/api/depth' && req.method === 'GET') {
    const symbol = url.searchParams.get('symbol');
    if (!symbol || symbol.length > 24) return json(res, 400, { ok: false, error: 'missing symbol' });
    const entry = bookOf(symbol);
    const crypto = !!bookProduct(symbol);
    // Forex: the broker's book once it streams, the quoted sizes until then.
    if (entry && (crypto || entry.rec.ready || entry.rec.columns.length)) {
      const { rec, error } = entry;
      const since = Number(url.searchParams.get('since')) || 0;
      const day = url.searchParams.get('range') === 'day';
      return json(res, 200, {
        ok: true, kind: 'book', source: crypto ? 'coinbase' : 'ctrader', step: rec.step, colSec: day ? LONG_SEC : COL_MS / 1000,
        ready: rec.ready, error, walls: rec.walls(), alert: wallAlerts[symbol] ?? null,
        ...(url.searchParams.get('walls') === '1' ? {} : { columns: (day ? rec.long : rec.columns).filter((c) => c.t > since) }),
      });
    }
    try {
      const instrument = await deepInstrument(symbol, '1m');
      if (!instrument) return json(res, 404, { ok: false, error: `${symbol} has no public order book or quoted sizes` });
      const nowMs = Date.now();
      const end = Math.min(nowMs, Math.max(nowMs - 7 * 86400e3, Number(url.searchParams.get('end')) || nowMs));
      // Dukascopy counts in millions of the base currency.
      const ticks = (await recentTicks(instrument, 6, { now: end })).map((x) => ({ ...x, bv: x.bv * 1e6, av: x.av * 1e6 }));
      let lo = Infinity;
      let hi = -Infinity;
      for (const x of ticks) { if (x.bid < lo) lo = x.bid; if (x.ask > hi) hi = x.ask; }
      const step = niceStep((hi - lo) / 60); // a price sits on a few rows, so cells have to be tall to read
      if (!step) return json(res, 502, { ok: false, error: `no quotes for ${symbol} in this window` });
      const columns = quoteColumns(ticks, 120, step);
      return json(res, 200, {
        ok: true, kind: 'quotes', source: 'dukascopy', step, colSec: 120, ready: true, walls: quotedWalls(columns, step),
        broker: entry ? entry.error ?? 'connecting to cTrader' : null,
        ...(url.searchParams.get('walls') === '1' ? {} : { columns }),
      });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  }

  // ── Market context (server/marketData.js), read only ───────────────────────
  // /api/cot: weekly speculator positioning per currency (CFTC).
  // /api/rates: central bank policy rates (BIS).
  // /api/context?symbol=: what the chart shows under it — crypto funding, open
  //   interest and long share (Bybit), or the pair's two COT lines and the
  //   share of OANDA clients long (forex, with an OANDA token).
  // /api/books?symbol=: OANDA's order and position books (local-only, like the broker routes).
  if (['/api/cot', '/api/rates', '/api/context', '/api/books'].includes(url.pathname) && req.method === 'GET') {
    const symbol = url.searchParams.get('symbol') ?? '';
    if (url.pathname !== '/api/cot' && url.pathname !== '/api/rates' && (!symbol || symbol.length > 24)) return json(res, 400, { ok: false, error: 'missing symbol' });
    const fail = (err) => json(res, err?.code === 'off' || err?.code === 'none' ? 200 : 502, { ok: false, off: err?.code === 'off', error: String(err?.message ?? err).slice(0, 200) });
    try {
      if (url.pathname === '/api/cot') return json(res, 200, { ok: true, ...(await cotReport()) });
      if (url.pathname === '/api/rates') return json(res, 200, { ok: true, ...(await policyRates()) });
      const local = !brokerRefusal(req);
      if (url.pathname === '/api/books') {
        if (!local) return json(res, 403, { ok: false, error: 'OANDA routes are local-only' });
        return json(res, 200, { ok: true, ...(await oandaBooks(symbol, { envFile: ENV_FILE })) });
      }
      const soft = (p) => p.then((v) => v, (err) => ({ error: String(err?.message ?? err).slice(0, 200), off: err?.code === 'off' || err?.code === 'none' }));
      const [base, quote] = symbol.split('/');
      const crypto = !!bookProduct(symbol);
      const [derivs, cot, books, real] = await Promise.all([
        crypto ? soft(cryptoDerivs(symbol)) : null,
        soft(cotReport()),
        !crypto && local ? soft(oandaBooks(symbol, { envFile: ENV_FILE })) : null,
        crypto ? null : soft(realRateTable()),
      ]);
      const realOf = (c) => (real?.rates?.[c] ? { ccy: c, ...real.rates[c] } : null);
      const pick = (c) => cot?.currencies?.[c] ? { ccy: c, ...cot.currencies[c], weeks: undefined } : null;
      return json(res, 200, {
        ok: true, symbol, derivs,
        cot: cot?.error ? { error: cot.error } : { base: pick(base), quote: crypto ? null : pick(quote) },
        real: real?.rates && realOf(base) && realOf(quote) ? { base: realOf(base), quote: realOf(quote) } : null,
        crowd: books && !books.error ? { longShare: books.positions?.longShare ?? null, time: books.positions?.time ?? null, source: 'OANDA' }
          : books?.off ? null : books ? { error: books.error } : null,
      });
    } catch (err) {
      return fail(err);
    }
  }

  // ── SQLite archives: trade history + saved news ────────────────────────────

  if (url.pathname === '/api/trades' && req.method === 'GET') {
    const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 500));
    const status = url.searchParams.get('status');
    const trades = await loadTrades({ limit, status: status || null });
    return json(res, 200, { ok: dbStatus() !== 'down', db: dbStatus(), trades, file: fileStamp(), machine: machineId() });
  }

  // Ids removed for good (here or on the other machine, through a merge).
  if (url.pathname === '/api/trades/deleted' && req.method === 'GET') {
    return json(res, 200, { ok: true, ids: await deletedTradeIds() });
  }

  // Outgoing alert: the page names the webhook (Settings → Telegram page) and
  // the bridge POSTs the JSON, which a browser cannot do to most webhook hosts.
  if (url.pathname === '/api/alert' && req.method === 'POST') {
    // This machine only, even with TV_ALLOW_LAN: otherwise a LAN client could
    // aim the bridge at its own routes and arrive as loopback with a JSON body.
    if (!isLoopback(req.socket.remoteAddress)) return json(res, 403, { ok: false, error: 'alerts are sent from this machine only' });
    const b = await readJson(req);
    const target = alertTarget(b?.url, PORT);
    if (!target) return json(res, 400, { ok: false, error: 'webhook URL must be https (or http on this machine, not the bridge itself)' });
    const payload = JSON.stringify(b?.payload ?? {});
    if (payload.length > 8 * 1024) return json(res, 413, { ok: false, error: 'alert too large' });
    try {
      const r = await fetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      return json(res, r.ok ? 200 : 502, { ok: r.ok, status: r.status });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  }

  // Comments and screenshots on one trade: /api/trades/<id>/comments|shots.
  const review = /^\/api\/trades\/([A-Za-z0-9_-]{1,64})\/(comments|shots)$/.exec(url.pathname);
  if (review) {
    const [, tradeId, kind] = review;
    if (req.method === 'GET') {
      const items = kind === 'comments' ? await loadComments(tradeId) : await loadShots(tradeId);
      return json(res, 200, { ok: dbStatus() !== 'down', items });
    }
    if (req.method === 'POST') {
      const b = await readJson(req);
      const id = `${kind === 'comments' ? 'C' : 'S'}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      if (kind === 'comments') {
        const body = String(b?.body ?? '').trim().slice(0, 2000);
        if (!body) return json(res, 400, { ok: false, error: 'empty comment' });
        const c = { id, tradeId, author: String(b?.author ?? '').trim().slice(0, 60) || 'Trader', body, createdAt: Date.now() };
        return json(res, (await saveComment(c)) == null ? 503 : 200, { ok: true, item: c });
      }
      const data = String(b?.data ?? '');
      // A downscaled JPEG only: the database is committed to git, so every
      // byte stays in the repo's history.
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) return json(res, 400, { ok: false, error: 'expected a JPEG data URL' });
      if (data.length > MAX_SHOT_CHARS) return json(res, 413, { ok: false, error: `screenshot over ${Math.round(MAX_SHOT_CHARS / 1024)} KB` });
      if ((await shotCount(tradeId)) >= MAX_SHOTS_PER_TRADE) return json(res, 409, { ok: false, error: `at most ${MAX_SHOTS_PER_TRADE} screenshots per trade` });
      if ((await shotCount(null)) >= MAX_SHOTS_TOTAL) return json(res, 409, { ok: false, error: `the archive holds its maximum of ${MAX_SHOTS_TOTAL} screenshots (it is committed to git)` });
      const sh = { id, tradeId, data, caption: String(b?.caption ?? '').slice(0, 200) || null, createdAt: Date.now() };
      return json(res, (await saveShot(sh)) == null ? 503 : 200, { ok: true, item: sh });
    }
  }

  // A message when an order of at least `min` appears in the book, is reached or
  // goes away; min 0 switches it off.
  if (url.pathname === '/api/depth/alert' && req.method === 'POST') {
    const b = await readJson(req);
    const symbol = String(b?.symbol ?? '');
    const min = Number(b?.min);
    if (!bookProduct(symbol) && !brokerBook(symbol)) return json(res, 400, { ok: false, error: 'that instrument has no live order book' });
    if (!(min >= 0) || !Number.isFinite(min)) return json(res, 400, { ok: false, error: 'the size must be a number' });
    wallAlerts = { ...wallAlerts };
    if (min > 0) wallAlerts[symbol] = min; else delete wallAlerts[symbol];
    armWallAlert(symbol, min);
    try {
      mkdirSync(LOCAL_DIR, { recursive: true });
      writeFileSync(WALL_ALERTS, JSON.stringify(wallAlerts));
    } catch (err) {
      return json(res, 500, { ok: false, error: `not saved: ${err.message}` });
    }
    return json(res, 200, { ok: true, alert: min > 0 ? min : null, telegram: !!sendTelegram });
  }

  // The page's waiting paper orders, so the bridge can send a Telegram message
  // when one is reached with the browser closed (server/alerts.js).
  if (url.pathname === '/api/orders' && req.method === 'POST') {
    const b = await readJson(req);
    if (!Array.isArray(b?.orders)) return json(res, 400, { ok: false, error: 'expected { orders: [...] }' });
    const n = waitingOrders.set(b.orders);
    void bridgeAlerts?.refresh();
    return json(res, 200, { ok: true, orders: n, telegram: !!bridgeAlerts });
  }

  // Chart drawings shared through the archive. GET ?since=<storedAt> returns
  // rows the archive took after it (a git pull's rows included); POST {drawings: [...]} stores the newer ones. A delete
  // arrives as a row with deleted: true (POST only: the preflight allows no DELETE).
  if (url.pathname === '/api/drawings' && req.method === 'GET') {
    const rows = await loadDrawings({ since: Number(url.searchParams.get('since')) || 0 });
    if (rows == null) return json(res, 503, { ok: false, db: dbStatus(), drawings: [] });
    const drawings = [];
    for (const r of rows) {
      try { drawings.push({ ...JSON.parse(r.data), deleted: r.deleted || undefined, updatedAt: r.updatedAt, storedAt: r.storedAt }); } catch { /* bad row */ }
    }
    // A full page means more rows wait: the client asks again from the last storedAt.
    return json(res, 200, { ok: true, db: dbStatus(), drawings, more: rows.length >= 5000 });
  }
  if (url.pathname === '/api/drawings' && req.method === 'POST') {
    const b = await readJson(req);
    if (!Array.isArray(b?.drawings)) return json(res, 400, { ok: false, error: 'expected { drawings: [...] }' });
    if (b.drawings.length > MAX_DRAWING_PUSH) return json(res, 413, { ok: false, error: `too many drawings in one push (max ${MAX_DRAWING_PUSH})` });
    const rows = b.drawings.map((d) => cleanDrawing(d)).filter(Boolean).map((d) => {
      const { deleted, updatedAt, ...rest } = d;
      return { id: d.id, symbol: d.symbol, data: JSON.stringify(rest), updatedAt: Math.min(updatedAt, Date.now() + 60_000), deleted: !!deleted };
    });
    if ((await drawingCount()) >= MAX_DRAWINGS_TOTAL && rows.some((r) => !r.deleted)) {
      return json(res, 409, { ok: false, error: `the archive holds its maximum of ${MAX_DRAWINGS_TOTAL} drawings` });
    }
    const stored = await saveDrawings(rows);
    return json(res, stored == null ? 503 : 200, { ok: stored != null, stored: stored ?? 0, received: b.drawings.length, accepted: rows.length });
  }

  // Day journal shared through the archive: GET returns every day (newest
  // first), POST {days: [{day, data}]} keeps the newer copy of each.
  if (url.pathname === '/api/days' && req.method === 'GET') {
    const rows = await loadDays();
    if (rows == null) return json(res, 503, { ok: false, db: dbStatus(), days: [] });
    const days = [];
    for (const r of rows) {
      try { days.push({ day: r.day, data: { ...JSON.parse(r.data), updatedAt: r.updatedAt } }); } catch { /* bad row */ }
    }
    return json(res, 200, { ok: true, days });
  }
  if (url.pathname === '/api/days' && req.method === 'POST') {
    const b = await readJson(req);
    if (!Array.isArray(b?.days)) return json(res, 400, { ok: false, error: 'expected { days: [...] }' });
    if (b.days.length > 1000) return json(res, 413, { ok: false, error: 'too many days in one push (max 1000)' });
    const rows = b.days.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x?.day ?? '')).map((x) => {
      const { updatedAt, ...data } = cleanDay(x.data);
      return { day: x.day, data: JSON.stringify(data), updatedAt };
    }).filter((r) => r.updatedAt > 0);
    const stored = await saveDays(rows);
    return json(res, stored == null ? 503 : 200, { ok: stored != null, stored: stored ?? 0, accepted: rows.length });
  }

  // Removes a trade for good (the trade window's Delete): the id is recorded so
  // no tab, and no merge from the other machine, can bring it back.
  if (url.pathname === '/api/trades/delete' && req.method === 'POST') {
    const body = await readJson(req);
    const id = typeof body?.id === 'string' ? body.id.trim().slice(0, 64) : '';
    if (!id) return json(res, 400, { ok: false, error: 'expected { id, reason }' });
    const reason = typeof body.reason === 'string' ? body.reason.slice(0, 200) : null;
    const removed = await deleteTrade(id, reason);
    return json(res, removed == null ? 503 : 200, { ok: removed != null, removed: !!removed });
  }

  if (url.pathname === '/api/trades' && req.method === 'POST') {
    const body = await readJson(req);
    const trades = Array.isArray(body?.trades) ? body.trades : null;
    if (!trades) return json(res, 400, { ok: false, error: 'expected { trades: [...] }' });
    if (trades.length > MAX_SYNC_ROWS) {
      return json(res, 413, { ok: false, error: `too many trades in one push (max ${MAX_SYNC_ROWS})` });
    }
    const stored = await saveTrades(trades);
    return json(res, stored == null ? 503 : 200, {
      ok: stored != null,
      db: dbStatus(),
      file: fileStamp(),
      stored: stored ?? 0,
      received: trades.length,
    });
  }

  // One question to Claude on this person's own plan (server/claudeCode.js):
  // this machine only, even with TV_ALLOW_LAN, like the broker routes.
  if (url.pathname === '/api/claude' && req.method === 'POST') {
    const refusal = brokerRefusal(req);
    if (refusal) return json(res, 403, { ok: false, error: refusal.replace(/broker (routes|orders)/, 'Claude $1') });
    const b = await readJson(req);
    const gone = new AbortController(); // the page gave up: stop spending the plan on it
    res.on('close', () => { if (!res.writableEnded) gone.abort(); });
    try {
      return json(res, 200, { ok: true, text: await askClaudeCode(b ?? {}, { signal: gone.signal }) });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err).slice(0, 300) });
    }
  }

  // The agent team (server/team.js). Reading is as open as the journal; anything
  // that spends the Claude plan or changes the schedule is this machine only.
  if (url.pathname === '/api/team' && req.method === 'GET') return json(res, 200, { ok: true, ...teamDesk.state() });
  // The radar reads bars and asks no model: ?symbols=XAU/USD,EUR/USD, or the schedule's own.
  if (url.pathname === '/api/team/radar' && req.method === 'GET') {
    try { return json(res, 200, { ok: true, min: teamDesk.state().radarMin, ...(await teamDesk.look((url.searchParams.get('symbols') ?? '').split(',').filter(Boolean))) }); }
    catch (err) { return json(res, 400, { ok: false, error: String(err?.message ?? err).slice(0, 300) }); }
  }
  if (url.pathname.startsWith('/api/team/') && req.method === 'POST') {
    const refusal = brokerRefusal(req);
    if (refusal) return json(res, 403, { ok: false, error: refusal.replace(/broker (routes|orders)/, 'team $1') });
    const b = (await readJson(req)) ?? {};
    if (url.pathname === '/api/team/run') {
      // A decision takes minutes: started here, read back from GET /api/team.
      if (teamDesk.state().running) return json(res, 409, { ok: false, error: `The team is still working on ${teamDesk.state().running.symbol}.` });
      teamDesk.start(b.symbol, b.tf, b.depth).catch(() => { /* kept in lastError */ });
      return json(res, 202, { ok: true, ...teamDesk.state() });
    }
    if (url.pathname === '/api/team/auto') return json(res, 200, { ok: true, auto: teamDesk.setAuto(b) });
    if (url.pathname === '/api/team/submit') {
      // A plan from Claude Code (MCP propose_trade): gated here, taken as a paper trade by the page.
      try { return json(res, 200, { ok: true, decision: await teamDesk.submit(b), trading: teamDesk.state().auto.trade }); }
      catch (err) { return json(res, 400, { ok: false, error: String(err?.message ?? err).slice(0, 300) }); }
    }
    if (url.pathname === '/api/team/armed') return json(res, 200, { ok: true, armed: teamDesk.setArmed(b.books)?.length ?? 0 });
    if (url.pathname === '/api/team/take') {
      const why = teamDesk.take(String(b.id ?? ''), b);
      return json(res, why ? 409 : 200, { ok: !why, error: why ?? undefined });
    }
    return json(res, 404, { ok: false, error: 'not found' });
  }

  // OANDA practice account (server/broker.js): off unless configured; every
  // order comes from a click in the trade view. Errors come back as 502.
  if (url.pathname.startsWith('/api/broker/')) {
    // Orders reach a brokerage account: this machine and a loopback Host only,
    // even with TV_ALLOW_LAN, and a JSON body (which a page on another site
    // cannot send without a preflight this bridge refuses).
    const refusal = brokerRefusal(req);
    if (refusal) return json(res, 403, { ok: false, error: refusal });
    try {
      if (url.pathname === '/api/broker/status' && req.method === 'GET') return json(res, 200, { ok: true, ...(await brokerStatus()) });
      if (url.pathname === '/api/broker/orders' && req.method === 'POST') {
        const b = await readJson(req);
        return json(res, 200, { ok: true, fill: await placeOrder({ symbol: b?.symbol, side: b?.side, units: b?.units, sl: b?.sl, tp: b?.tp }) });
      }
      return json(res, 404, { ok: false, error: 'not found' });
    } catch (err) {
      return json(res, 502, { ok: false, error: String(err?.message ?? err).slice(0, 300) });
    }
  }

  if (url.pathname === '/api/news/archive') {
    const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit')) || 100));
    const items = await recentNews({
      limit,
      feed: url.searchParams.get('feed') || null,
      currency: url.searchParams.get('currency') || null,
      impact: ['high', 'medium', 'low'].includes(url.searchParams.get('impact')) ? url.searchParams.get('impact') : null,
    });
    return json(res, 200, { ok: dbStatus() !== 'down', db: dbStatus(), count: await newsCount(), items });
  }

  return json(res, 404, { ok: false, error: 'not found' });
}

// A handler that throws must never take the process down: under `concurrently -k`
// a dead bridge also kills Vite, and the browser is left showing a half-rendered
// page that looks like an app bug.
const server = createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error('[tv-bridge] request failed:', err?.message ?? err);
    if (res.headersSent) return res.end();
    return json(res, 500, { ok: false, error: 'internal error' });
  });
});

// ── WebSocket feed ───────────────────────────────────────────────────────────
// Client → server: { type: 'subscribe', symbols: ['EUR/USD', ...], tfs: ['1m', ...] }
// Server → client: { type: 'history', symbol, tf, candles }
//                   { type: 'candle',  symbol, tf, candle }   (latest bar, on every update)
//                   { type: 'tick',    symbol, ...quote }
//                   { type: 'error',   symbol, tf?, message }

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

// ws re-emits the HTTP server's errors on the WebSocketServer, and an 'error'
// event with no listener kills the process — which under `concurrently -k` also
// takes the Vite dev server down with it.
wss.on('error', (err) => console.error('[tv-bridge] websocket:', err?.message ?? err));

wss.on('connection', (socket, request) => {
  // A websocket is not gated by CORS, so any page in the user's browser could
  // otherwise open a socket and make the bridge open TradingView sessions at
  // will. Same local-only rules as the REST side.
  if (
    (!ALLOW_LAN && !isLoopback(request.socket?.remoteAddress))
    || !hostAllowed(request.headers.host, ALLOW_LAN)
    || foreignRequest(request.headers)
  ) {
    socket.close(4003, 'bridge accepts local clients only');
    return;
  }

  const session = { candleWatchers: new Map(), quoteWatcher: null, subsKey: '' };

  const stopAll = async () => {
    for (const w of session.candleWatchers.values()) {
      try { await w.stop(); } catch { /* already stopped */ }
    }
    session.candleWatchers.clear();
    if (session.quoteWatcher) {
      try { await session.quoteWatcher.stop(); } catch { /* already stopped */ }
      session.quoteWatcher = null;
    }
  };

  const send = (msg) => {
    if (socket.readyState === 1) {
      try { socket.send(JSON.stringify(msg)); } catch { /* socket closed mid-send */ }
    }
  };

  // Subscriptions are applied one at a time: two messages arriving back to back
  // would otherwise both call stopAll() and both build watchers, so the first
  // set would be lost in the map and stream into a closed session forever.
  let queue = Promise.resolve();
  // A socket that closes while applySubscribe is still awaiting TradingView
  // would otherwise keep adding watchers after the close handler's stopAll()
  // ran, and those stream into a dead socket for the life of the process.
  let closed = false;

  // When TradingView drops a running watcher, rebuild the same subscription
  // after a backoff, so prices come back by themselves after a sleep.
  let current = { symbols: [], tfs: [] };
  const resub = createResubscriber(() => {
    if (closed) return;
    queue = queue.then(() => applySubscribe(current.symbols, current.tfs))
      .catch((err) => send({ type: 'error', message: String(err?.message ?? err) }));
  });
  // onError comes either as a warning from a watcher still running (one bad
  // symbol among the quotes) or once from a watcher that stopped itself.
  const watcherDied = (w) => { if (w && !w.isActive && !closed) resub.lost(); };

  const applySubscribe = async (symbols, tfs) => {
    current = { symbols, tfs };
    resub.cancel();
    await stopAll();
    let opened = 0;

    // Candle watchers: one per symbol × timeframe
    for (const symbol of symbols) {
      const tvSymbol = toTvSymbol(symbol);
      for (const tf of tfs) {
        try {
          let watcher = null;
          watcher = await watchCandles(
            { symbol: tvSymbol, timeframe: TF_TO_TV[tf], count: HISTORY_COUNT },
            {
              onData: (candles) => {
                const last = candles[candles.length - 1];
                if (!last) return;
                send({ type: 'candle', symbol, tf, candle: normCandle(last) });
              },
              onError: (err) => {
                send({ type: 'error', symbol, tf, message: String(err?.message ?? err) });
                watcherDied(watcher);
              },
            },
          );
          opened += 1;
          session.candleWatchers.set(`${symbol}:${tf}`, watcher);
          if (closed) return stopAll();
          send({ type: 'history', symbol, tf, candles: normHistory(watcher.latest) });
        } catch (err) {
          send({ type: 'error', symbol, tf, message: String(err?.message ?? err) });
        }
      }
    }

    // Quote watcher across all symbols
    if (symbols.length) {
      try {
        session.quoteWatcher = await watchQuotes(
          { symbols: symbols.map(toTvSymbol), fields: 'price' },
          {
            onData: (tvSymbol, quote) => {
              const symbol = symbols.find((s) => toTvSymbol(s) === tvSymbol) ?? tvSymbol;
              send({ type: 'tick', symbol, ...normQuote(quote) });
            },
            onError: (err) => {
              send({ type: 'error', message: String(err?.message ?? err) });
              watcherDied(session.quoteWatcher);
            },
          },
        );
        opened += 1;
        if (closed) return stopAll();
      } catch (err) {
        send({ type: 'error', message: String(err?.message ?? err) });
      }
    }

    // Nothing opened (TradingView unreachable right after a wake): try again
    // later rather than sitting on a dead feed. A partial success is kept.
    if (symbols.length && !opened) resub.lost();
    else resub.ok();
    send({ type: 'ready', symbols, tfs, tvSymbols: Object.fromEntries(symbols.map((s) => [s, toTvSymbol(s)])) });
  };

  socket.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || msg.type !== 'subscribe') return;

    const { symbols, tfs } = sanitizeSubscribe(msg, TF_TO_TV);
    const key = `${symbols.join(',')}|${tfs.join(',')}`;
    if (key === session.subsKey) return;
    session.subsKey = key;
    // Say which instruments the cap left out, instead of leaving them on the
    // simulated walk with no word.
    const dropped = [...new Set(Array.isArray(msg.symbols) ? msg.symbols : [])]
      .filter((x) => typeof x === 'string' && !symbols.includes(x.trim()));
    if (dropped.length) {
      send({ type: 'error', message: `Only ${MAX_SUBSCRIBE_SYMBOLS} instruments stream at once; simulated: ${dropped.slice(0, 20).join(', ')}${dropped.length > 20 ? '…' : ''}` });
    }

    queue = queue.then(() => applySubscribe(symbols, tfs))
      .catch((err) => send({ type: 'error', message: String(err?.message ?? err) }));
  });

  socket.on('error', () => { /* a broken socket is closed, not fatal */ });
  socket.on('close', () => {
    closed = true;
    resub.cancel();
    void stopAll();
  });
});

// A second `npm run dev` — or a stale terminal still holding the port — must not
// kill this process: `concurrently -k` would then take Vite down too and the app
// would die mid-render. Retry the bind instead until the port comes free.
let bound = false;
let waitingForPort = false;

server.on('error', (err) => {
  if (err?.code !== 'EADDRINUSE') {
    console.error('[tv-bridge]', err?.message ?? err);
    if (!waitingForPort) process.exit(1);
    return;
  }
  if (!waitingForPort) {
    waitingForPort = true;
    console.log(`[tv-bridge] :${PORT} is already served by another bridge — staying idle, retrying every 5s.`);
    console.log('[tv-bridge] The app keeps working against the bridge that owns the port.');
    console.log(`[tv-bridge] To run this one instead: close the other dev stack, or start with TV_PORT=5179 npm run dev`);
    console.log('[tv-bridge] If you do switch ports, point Settings → TradingView backend URL at it.');
  }
  setTimeout(() => { if (!bound) server.listen(PORT, HOST); }, 5000);
});

server.on('listening', () => {
  if (bound) return;
  bound = true;
  waitingForPort = false;
  console.log(`[tv-bridge] FxOrbit TradingView bridge listening on http://localhost:${PORT}`);
  console.log('[tv-bridge] REST: /api/status /api/candles /api/news');
  console.log('[tv-bridge] DB:   /api/trades (GET/POST) /api/days (GET/POST) /api/news/archive');
  console.log('[tv-bridge] WS: /ws  { type: "subscribe", symbols, tfs }');
  console.log(`[tv-bridge] Access: ${ALLOW_LAN ? 'LAN enabled (TV_ALLOW_LAN=1)' : 'loopback clients and the terminal page only'}`);
  void initDb();
  if (sentimentEnabled()) void scoreHeadlines([]); // start loading the model now, not on the first news request
  startBridgeAlerts();
  for (const [symbol, min] of Object.entries(wallAlerts)) armWallAlert(symbol, Number(min));
});

// Line alerts from the bridge when Telegram is set in .env (server/alerts.js).
let bridgeAlerts = null;
function startBridgeAlerts() {
  const cfg = alertsConfig(process.env, new URL('../.env', import.meta.url));
  if (!cfg) return;
  sendTelegram = telegramSender(cfg);
  bridgeAlerts = createBridgeAlerts({
    loadArmed: async () => (await loadDrawings({ since: 0, limit: MAX_DRAWINGS_TOTAL }) ?? [])
      .filter((r) => !r.deleted)
      .map((r) => { try { return cleanDrawing(JSON.parse(r.data), r.symbol); } catch { return null; } })
      .filter((d) => d?.alert?.armed),
    saveFired: (d) => saveDrawings([{ id: d.id, symbol: d.symbol, data: JSON.stringify(d), updatedAt: d.updatedAt, deleted: false }]),
    watch: async (symbols, onPrice, onLost) => {
      let w = null;
      w = await watchQuotes({ symbols: symbols.map(toTvSymbol), fields: 'price' }, {
        onData: (tvSymbol, quote) => {
          const symbol = symbols.find((s) => toTvSymbol(s) === tvSymbol);
          if (symbol) onPrice(symbol, Number(normQuote(quote).price));
        },
        onError: () => { if (w && !w.isActive) onLost(); },
      });
      return w;
    },
    orders: waitingOrders,
    send: sendTelegram,
    log: (m) => console.log(m),
  });
  bridgeAlerts.start();
  console.log('[tv-bridge] Line alerts: sent from the bridge to Telegram (set in .env), also with the browser closed');
}

// Release the port and the socket pool on the way out, so restarting the dev
// stack does not leave a half-open bridge holding :5178.
let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[tv-bridge] ${signal} — closing.`);
  for (const socket of wss.clients) {
    try { socket.close(1001, 'bridge shutting down'); } catch { /* already gone */ }
  }
  void bridgeAlerts?.stop();
  social.stop();
  rulesTrial.stop();
  teamDesk.stop();
  stopOrderBooks();
  ctrader?.stop();
  server.close(() => { void closeDb().finally(() => process.exit(0)); });
  setTimeout(() => process.exit(0), 3000).unref();
}

// The saved history's hourly pass: every series already kept, brought up to date.
setTimeout(() => {
  const pass = () => void history()?.refresh()
    .then((r) => { if (r.failed) console.warn(`[history] ${r.failed} of ${r.series} saved series could not be refreshed`); })
    .catch(() => {});
  pass();
  setInterval(pass, SYNC_MS).unref();
}, 60_000).unref();

social.start();
rulesTrial.start();
teamDesk.run();

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, HOST);
