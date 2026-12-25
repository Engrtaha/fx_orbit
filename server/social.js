// ── Social feed: X and Reddit posts as desk items ────────────────────────────
// Off unless .env names where the scrapers live; neither is a dependency of
// this app:
//   FXORBIT_SOCIAL_XACTIONS  the installed `xactions` npm package (X, no login)
//   FXORBIT_SOCIAL_PYTHON    a Python that has `reddrix` (Reddit, no login)
// Each runs as its own short process (server/social/) with a bare environment,
// so third-party scraping code never shares the bridge's memory or its keys.
//
// Posts become headline items with feed 'social'. The desk lists them and the
// client records a separate social bias with each trade (newsWatch.js); nothing
// trades on them. Measured 2026-12-23: r/Gold activity against the next XAU/USD
// daily bar, 232 bars, every |t| under 1.2. The archive (news.db) is what a
// fairer hourly test needs, so the bridge collects whether or not a page is open.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { envValues } from './env.js';

// Accounts X served a current timeline for without a login on 2026-12-23. For
// most others (FirstSquawk, financialjuice, zerohedge) the logged-out tier
// returns an all-time greatest-hits list, which is no feed.
export const X_ACCOUNTS = ['KobeissiLetter', 'KitcoNewsNOW', 'Barchart', 'WatcherGuru', 'spectatorindex'];
// r/Gold is left out: its posts are about coins and jewellery, not the price.
export const SUBREDDITS = ['Forex', 'Forexstrategy', 'Daytrading', 'FuturesTrading'];
const X_EVERY_MS = 10 * 60_000;
const REDDIT_EVERY_MS = 20 * 60_000; // each pass starts a browser
const KEEP_S = 3 * 86400; // what the desk is served; the archive keeps more
const PER_SOURCE = 25;

const SCRIPT = (name) => fileURLToPath(new URL(`./social/${name}`, import.meta.url));

export function socialConfig(env = process.env, envFile = null) {
  const v = envValues(['FXORBIT_SOCIAL_XACTIONS', 'FXORBIT_SOCIAL_PYTHON'], env, envFile);
  return { xactions: v.FXORBIT_SOCIAL_XACTIONS || null, python: v.FXORBIT_SOCIAL_PYTHON || null };
}

const flat = (s) => String(s ?? '').replace(/https?:\/\/t\.co\/\S+/g, '').replace(/\s+/g, ' ').trim();
const count = (n, word) => (Number.isFinite(Number(n)) && n != null ? [`${Number(n)} ${word}`] : []);
const seconds = (v) => {
  const n = typeof v === 'number' ? v : Date.parse(String(v ?? '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(n) ? Math.floor(n / 1000) : null;
};

// `classify(text)` is the desk's own impact and currency read (index.js), so a
// post is tagged exactly as a wire headline with the same words would be.
function item(id, time, text, rest, classify) {
  if (!id || !time || !text) return null;
  const title = text.length > 240 ? `${text.slice(0, 237)}...` : text;
  const { impact, currencies } = classify(text);
  return {
    kind: 'headline', feed: 'social', id, time, title, summary: text.slice(0, 400),
    impact, sentiment: 'neutral', sentimentScore: null, confidence: 40, currencies, ...rest,
  };
}

// How far a post travelled goes in `topics` (a saved column the desk does not
// draw), so the archive can weigh posts later without a schema change.
export function tweetItem(t, classify) {
  return item(t?.id && `X:${t.id}`, seconds(t?.timestamp), flat(t?.text), {
    url: t?.url ?? null, source: `X @${t?.username}`,
    topics: [...count(t?.likes, 'likes'), ...count(t?.replies, 'replies'), ...count(t?.reposts, 'reposts'), ...count(t?.views, 'views')],
  }, classify);
}

export function redditItem(p, classify) {
  const body = flat(p?.bodyText);
  return item(p?.submissionId && `RD:${p.submissionId}`, seconds(p?.submittedAt), flat(p?.title), {
    summary: (body || flat(p?.title)).slice(0, 400),
    url: p?.submissionUrl ?? null, source: `Reddit ${p?.subreddit ?? ''}`.trim(),
    topics: [...count(p?.score, 'points'), ...count(p?.numComments, 'comments'), ...(p?.postFlair ? [String(p.postFlair)] : [])],
  }, classify);
}

// A collector's stdout: one JSON object per line. A line that is not JSON (a
// library's own chatter) is skipped, not fatal.
export function parseLines(stdout, map) {
  const out = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    try {
      const it = map(JSON.parse(line));
      if (it) out.push(it);
    } catch { /* not a post */ }
  }
  return out;
}

// Only what a process needs to start and find its own caches: none of the
// bridge's keys, whether they came from the environment or .env.
const BARE_ENV = Object.fromEntries(
  ['PATH', 'Path', 'SystemRoot', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']
    .filter((k) => process.env[k] != null).map((k) => [k, process.env[k]]),
);
export const runFile = (file, args, timeout) => new Promise((resolve, reject) => {
  execFile(file, args, { env: BARE_ENV, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
    (err, stdout) => (err && !stdout ? reject(err) : resolve(stdout)));
});

export function createSocial({ config, classify, save, run = runFile, log = console.warn }) {
  const kept = new Map(); // id -> item, the last three days
  const status = { x: null, reddit: null }; // { at, items } | { at, error }
  const timers = [];

  async function collect(name, file, args, map, timeout) {
    try {
      const got = parseLines(await run(file, args, timeout), (o) => map(o, classify));
      const oldest = Date.now() / 1000 - KEEP_S;
      for (const it of got) if (it.time >= oldest) kept.set(it.id, it);
      for (const [id, it] of kept) if (it.time < oldest) kept.delete(id);
      status[name] = { at: Date.now(), items: got.length };
      if (got.length) await save(got);
      return got.length;
    } catch (err) {
      status[name] = { at: Date.now(), error: String(err?.message ?? err).split('\n')[0].slice(0, 200) };
      log(`[social] ${name}: ${status[name].error}`);
      return 0;
    }
  }

  const collectX = () => (config.xactions
    ? collect('x', process.execPath, [SCRIPT('xFeed.mjs'), config.xactions, String(PER_SOURCE), ...X_ACCOUNTS], tweetItem, 90_000)
    : Promise.resolve(0));
  const collectReddit = () => (config.python
    ? collect('reddit', config.python, [SCRIPT('redditFeed.py'), String(PER_SOURCE), ...SUBREDDITS], redditItem, 240_000)
    : Promise.resolve(0));

  return {
    enabled: !!(config.xactions || config.python),
    items: () => [...kept.values()].sort((a, b) => b.time - a.time),
    status: () => ({ x: config.xactions ? status.x : 'off', reddit: config.python ? status.reddit : 'off' }),
    collectX,
    collectReddit,
    start() {
      if (config.xactions) timers.push(setTimeout(collectX, 20_000), setInterval(collectX, X_EVERY_MS));
      if (config.python) timers.push(setTimeout(collectReddit, 40_000), setInterval(collectReddit, REDDIT_EVERY_MS));
      timers.forEach((t) => t.unref());
    },
    stop() { timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); },
  };
}
