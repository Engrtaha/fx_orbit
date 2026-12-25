// ── News parsing helpers (pure) ──────────────────────────────────────────────
// Used by the bridge's news proxy (server/index.js) and its tests.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// A numeric entity outside Unicode (&#99999999;) makes fromCodePoint throw,
// which used to drop the whole RSS feed; it is left as written instead.
const codePoint = (m, n) => {
  try { return String.fromCodePoint(n); } catch { return m; }
};
export const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => codePoint(m, parseInt(h, 16)))
  .replace(/&#(\d+);/g, (m, d) => codePoint(m, Number(d)))
  .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => ENTITIES[e.toLowerCase()]);

// A calendar stamp with no zone ("2026-12-15 13:30:00") is UTC; Date.parse
// would read it in the bridge machine's local time.
export function utcUnix(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.floor(v * (v < 1e11 ? 1000 : 1) / 1000) : null;
  const str = String(v ?? '').trim();
  const zoneless = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(str);
  const n = Date.parse(zoneless ? `${str.replace(' ', 'T')}${str.length > 10 ? '' : 'T00:00:00'}Z` : str);
  return Number.isFinite(n) ? Math.floor(n / 1000) : null;
}

// Recent items first (newest first, at most `cap`), then every scheduled event
// soonest first. Capping the combined list cut Friday's events from Upcoming.
export function orderFeed(items, nowSec, cap = 200) {
  const past = items.filter((i) => i.time <= nowSec).sort((a, b) => b.time - a.time);
  const future = items.filter((i) => i.time > nowSec).sort((a, b) => a.time - b.time);
  return [...past.slice(0, cap), ...future];
}

// ── Released figures for the calendar (Myfxbook's public RSS, keyless) ───────
// ForexFactory's weekly file lists forecast and previous but never the actual,
// so the desk could not read a release as a beat or a miss. Myfxbook's feed
// covers the current day with the actual once it prints. Its titles and impact
// tiers are its own ("Inflation Rate MoM" for "CPI m/m"), so its events are not
// added: the actual is copied onto the ForexFactory event it belongs to.
const MYFX_CCY = {
  'united-states': 'USD', 'euro-area': 'EUR', germany: 'EUR', france: 'EUR', italy: 'EUR', spain: 'EUR',
  'united-kingdom': 'GBP', japan: 'JPY', switzerland: 'CHF', canada: 'CAD', australia: 'AUD',
  'new-zealand': 'NZD', china: 'CNY',
};

export function myfxEvents(xml) {
  const out = [];
  for (const chunk of String(xml ?? '').split(/<item[\s>]/i).slice(1)) {
    const tag = (name) => (new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(chunk) ?? [])[1]?.trim() ?? '';
    const slug = tag('link').split('/').at(-2) ?? '';
    const currency = MYFX_CCY[slug];
    const time = utcUnix(Date.parse(tag('pubDate')) / 1000);
    if (!currency || !time) continue;
    // Cells: time left, impact, previous, consensus, actual.
    const cells = [...decodeEntities(tag('description')).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)]
      .map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    out.push({
      time, currency,
      title: decodeEntities(tag('title')).split(' ').slice(slug.split('-').length).join(' '),
      previous: cells[2] || null, estimate: cells[3] || null, actual: cells[4] || null,
    });
  }
  return out;
}

const SCALE = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
const figure = (v) => {
  const m = /^\s*([-+]?\d[\d,]*(?:\.\d+)?)\s*([KMBT])?\s*%?\s*$/i.exec(String(v ?? ''));
  return m ? Number(m[1].replace(/,/g, '')) * (SCALE[m[2]?.toUpperCase()] ?? 1) : null;
};
// The two calendars round differently (1.297M and 1.30M).
const sameFigure = (a, b) => {
  const x = figure(a);
  const y = figure(b);
  return x != null && y != null && Math.abs(x - y) <= 0.02 * Math.max(Math.abs(x), Math.abs(y));
};
const words = (title) => new Set(String(title).toLowerCase()
  .replace(/\bmom\b/g, 'm/m').replace(/\byoy\b/g, 'y/y').replace(/\bqoq\b/g, 'q/q')
  .replace(/\binflation rate\b/g, 'cpi')
  .split(/[^a-z0-9/]+/).filter(Boolean));
const overlap = (a, b) => {
  const x = words(a);
  const y = words(b);
  let both = 0;
  for (const w of x) if (y.has(w)) both += 1;
  return both / (x.size + y.size - both || 1);
};

// Copies each printed actual onto the calendar event released for the same
// currency in the same minute. Several figures share a minute (CPI, core CPI),
// so a pair must also agree on a number, previous or forecast, and the best
// pairs are taken first, each event and each actual used once. A release that
// finds no such event is left out: a wrong actual is worse than none.
export function mergeActuals(events, printed) {
  const pairs = [];
  events.forEach((ev, i) => {
    if (ev.actual != null) return;
    printed.forEach((p, k) => {
      if (!p.actual || p.currency !== ev.currency || Math.abs(p.time - ev.time) > 60) return;
      const figures = (sameFigure(p.previous, ev.previous) ? 1 : 0) + (sameFigure(p.estimate, ev.estimate) ? 1 : 0);
      const alike = overlap(p.title, ev.title);
      // One shared number can be chance (two 0.3% previous in a minute): the titles must then share a word.
      if (figures === 2 || (figures && alike > 0)) pairs.push({ i, k, score: figures * 2 + alike });
    });
  });
  const out = [...events];
  const usedEvent = new Set();
  const usedPrint = new Set();
  for (const { i, k } of pairs.sort((a, b) => b.score - a.score)) {
    if (usedEvent.has(i) || usedPrint.has(k)) continue;
    usedEvent.add(i);
    usedPrint.add(k);
    out[i] = { ...out[i], actual: printed[k].actual, estimate: out[i].estimate ?? printed[k].estimate };
  }
  return out;
}
