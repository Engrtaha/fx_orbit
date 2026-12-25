// ── News watch ───────────────────────────────────────────────────────────────
// Keeps the economic calendar and recent headlines in memory for every page,
// not only while the News page is open, and feeds two things into the engine:
//   • entryBlock — no new trade or signal on an instrument from N minutes before
//     to N minutes after a high-impact release on either of its currencies
//     (Settings → newsBlackoutMin, 0 turns it off);
//   • newsBiasFor — a -1…+1 read of recent headlines for the instrument, stored
//     with each trade's entry context. It is RECORDED, not traded on: the
//     History page shows whether trades with the news actually did better.
//     Measured 2026-12-23 on 1,156 archived headlines: a read agrees with the
//     four hours before it 68% of the time and with the four hours after 53%
//     (t 1.0). Headlines report moves, so the bias is no entry rule.
//   • socialBiasFor — the same read of X and Reddit posts (feed 'social', the
//     bridge's social.js), kept apart from the news bias and also only RECORDED.
//     Measured 2026-12-23: r/Gold activity against the next XAU/USD daily bar,
//     232 bars, every |t| under 1.2.

import { engine } from './marketEngine';
import { loadSettings } from './settings';
import { deskAnalysis, fetchNewsFeed, pairDirectionOf } from './newsEngine';
import { fetchJson } from '../utils/http';

const REFRESH_MS = 5 * 60_000;
const BIAS_WINDOW_S = 6 * 3600;
const BIAS_HALF_LIFE_S = 3 * 3600;
const IMPACT_WEIGHT = { high: 3, medium: 2, low: 1 };

// Calendar and headlines are kept apart: the combined feed lists past items
// first and stops at 200, so a busy headline source can push every upcoming
// release out of it — exactly the events the pause needs.
let calendar = [];
let headlines = [];
const reads = new Map(); // item id -> { actual, read }, so an item is analysed once per printed figure
const listeners = new Set();

const valid = (list) => (Array.isArray(list) ? list.filter((i) => i?.id && Number.isFinite(i.time)) : []);
const items = () => [...calendar, ...headlines];

function changed() {
  const ids = new Set(items().map((i) => i.id));
  for (const id of reads.keys()) if (!ids.has(id)) reads.delete(id);
  listeners.forEach((fn) => fn());
}

// A full feed (the News page's): its headlines replace ours, its calendar
// items are merged into the calendar pulled on its own.
export function ingestNews(list) {
  const all = valid(list);
  headlines = all.filter((i) => i.feed !== 'calendar');
  const byId = new Map(calendar.map((i) => [i.id, i]));
  for (const i of all) if (i.feed === 'calendar') byId.set(i.id, i);
  calendar = [...byId.values()];
  changed();
}

// The calendar as last pulled, for the chart's news lines.
export const calendarItems = () => calendar;

export function ingestCalendar(list) {
  calendar = valid(list).filter((i) => i.feed === 'calendar');
  changed();
}


const ccysOf = (symbol) => {
  const s = engine.getState(symbol);
  return [s?.base, s?.quote].map((c) => String(c ?? '').toUpperCase()).filter((c) => /^[A-Z]{3}$/.test(c));
};

// The high-impact release that pauses entries on `symbol`, or null.
export function blackoutFor(symbol, at = Date.now(), minutes = Number(loadSettings().newsBlackoutMin) || 0) {
  if (minutes <= 0) return null;
  const ccys = ccysOf(symbol);
  if (!ccys.length) return null;
  const now = at / 1000;
  const window = minutes * 60;
  const ev = calendar
    .filter((i) => i.feed === 'calendar' && i.impact === 'high'
      && ccys.includes(String(i.currency ?? '').toUpperCase()) && Math.abs(i.time - now) <= window)
    .sort((a, b) => Math.abs(a.time - now) - Math.abs(b.time - now))[0];
  return ev ? { title: ev.title, currency: String(ev.currency).toUpperCase(), time: ev.time, minutes: Math.round((ev.time - now) / 60) } : null;
}

export const blackoutText = (b) => (b.minutes >= 0
  ? `${b.currency} ${b.title} in ${b.minutes} min`
  : `${b.currency} ${b.title} ${-b.minutes} min ago`);

// A release is read again once its figure prints: before that it has no
// direction, and the cached read would keep it neutral for good.
const readOf = (item) => {
  const hit = reads.get(item.id);
  if (hit && hit.actual === (item.actual ?? null)) return hit.read;
  const read = deskAnalysis(item);
  reads.set(item.id, { actual: item.actual ?? null, read });
  return read;
};

// The items of the last six hours that say something about `symbol`, each with
// the direction it reads for it (a bearish-USD story is bullish XAU/USD).
function* readsFor(symbol, now, social = false) {
  for (const item of items()) {
    if ((item.feed === 'social') !== social) continue;
    const age = now - item.time;
    if (age < 0 || age > BIAS_WINDOW_S) continue;
    const read = readOf(item);
    if (read.sentiment === 'neutral') continue;
    // A headline about no identifiable currency or instrument says nothing
    // about this one; counting it would push every pair the same way.
    if (!read.subject?.ccy && !read.subject?.symbol) continue;
    const { direction } = pairDirectionOf(read.sentiment, item, symbol, read.subject);
    if (direction !== 'neutral') yield { item, read, direction, age };
  }
}

// Recent headlines and released figures, each read for THIS instrument (a
// bearish-USD story is bullish XAU/USD), weighted by impact and halving every
// three hours. null when no feed has been read yet, 0 when nothing relevant.
const biasOf = (symbol, at, social) => {
  let sum = 0;
  for (const { read, direction, age } of readsFor(symbol, at / 1000, social)) {
    const w = (IMPACT_WEIGHT[read.impact] ?? 1) * 0.5 ** (age / BIAS_HALF_LIFE_S);
    sum += direction === 'bullish' ? w : -w;
  }
  return Math.tanh(sum / 3);
};

export function newsBias(symbol, at = Date.now()) {
  if (!calendar.length && !headlines.length) return null;
  return biasOf(symbol, at, false);
}

// The same read of X and Reddit posts only. null until the bridge has served
// one (social collection is off, or nothing collected yet), 0 when none is relevant.
export function socialBias(symbol, at = Date.now()) {
  if (!headlines.some((i) => i.feed === 'social')) return null;
  return biasOf(symbol, at, true);
}

// What the news says about `symbol` right now, for a signal's review and its
// card: the high-impact releases due on its currencies within `aheadSec`, and
// the newest items that read one way for it. null before any feed has loaded.
export function newsContext(symbol, aheadSec, at = Date.now()) {
  if (!calendar.length && !headlines.length) return null;
  const now = at / 1000;
  const ccys = ccysOf(symbol);
  const upcoming = calendar
    .filter((i) => i.impact === 'high' && ccys.includes(String(i.currency ?? '').toUpperCase()) && i.time > now && i.time <= now + aheadSec)
    .sort((a, b) => a.time - b.time).slice(0, 4)
    .map((i) => ({ currency: String(i.currency).toUpperCase(), title: i.title, inMinutes: Math.round((i.time - now) / 60) }));
  const recent = [...readsFor(symbol, now)].sort((a, b) => a.age - b.age).slice(0, 6)
    .map(({ item, read, direction, age }) => ({
      title: item.title, source: item.source ?? null, impact: read.impact, readsForInstrument: direction, minutesAgo: Math.round(age / 60),
    }));
  const posts = [...readsFor(symbol, now, true)].sort((a, b) => a.age - b.age).slice(0, 4)
    .map(({ item, direction, age }) => ({
      title: item.title, source: item.source ?? null, readsForInstrument: direction, minutesAgo: Math.round(age / 60),
    }));
  return {
    bias: +newsBias(symbol, at).toFixed(2), upcoming, recent,
    ...(posts.length ? { social: { bias: +socialBias(symbol, at).toFixed(2), recent: posts } } : {}),
  };
}

// One line for the signal card; '' when the news says nothing about the instrument.
export function newsContextText(ctx) {
  if (!ctx) return '';
  const parts = [];
  for (const e of ctx.upcoming) parts.push(`${e.currency} ${e.title} due in ${e.inMinutes >= 90 ? `${(e.inMinutes / 60).toFixed(1)} h` : `${e.inMinutes} min`}`);
  const up = ctx.recent.filter((r) => r.readsForInstrument === 'bullish').length;
  const down = ctx.recent.length - up;
  if (ctx.recent.length) parts.push(`last six hours: ${up} headline${up === 1 ? '' : 's'} read bullish, ${down} bearish (bias ${ctx.bias > 0 ? '+' : ''}${ctx.bias})`);
  if (ctx.social) {
    const bull = ctx.social.recent.filter((r) => r.readsForInstrument === 'bullish').length;
    parts.push(`X and Reddit posts: ${bull} read bullish, ${ctx.social.recent.length - bull} bearish (bias ${ctx.social.bias > 0 ? '+' : ''}${ctx.social.bias}, recorded only)`);
  }
  return parts.length ? `News: ${parts.join(' · ')}.` : '';
}

// `at`: the moment an order filled while the app was closed (engine.replayMissed).
engine.entryBlock = (symbol, at) => !!blackoutFor(symbol, at);
engine.entryBlockReason = (symbol, at) => {
  const b = blackoutFor(symbol, at);
  return b ? `entries on ${symbol} pause around high-impact news — ${blackoutText(b)}` : null;
};
engine.newsBiasFor = (symbol) => newsBias(symbol);
engine.socialBiasFor = (symbol) => socialBias(symbol);
engine.newsContextFor = (symbol, aheadSec) => newsContext(symbol, aheadSec);

// Polls the bridge so the calendar is current on every page. Headlines are
// polled only from the keyless RSS source: the keyed providers are quota-limited
// (Alpha Vantage: 25 requests a day), so with those the bias reads whatever the
// News page last pulled. A failed pull keeps the last good list.
export function startNewsWatch() {
  let stopped = false;
  const pull = async () => {
    const base = (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
    try {
      const body = await fetchJson(`${base}/api/news?sources=calendar`);
      // An empty answer is a failed upstream (the bridge only warns), not an
      // empty week: keep the calendar we have rather than switch the pause off.
      if (!stopped && body.ok && body.items?.length) ingestCalendar(body.items);
    } catch { /* bridge offline — keep the last calendar */ }
    if ((loadSettings().newsProvider || 'rss') !== 'rss') return;
    try {
      const feed = await fetchNewsFeed();
      if (!stopped) ingestNews(feed.items);
    } catch { /* keep the last headlines */ }
  };
  void pull();
  const id = setInterval(() => { void pull(); }, REFRESH_MS);
  return () => { stopped = true; clearInterval(id); };
}
