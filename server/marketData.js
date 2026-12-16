// ── Market context from public sources, read only ────────────────────────────
// - COT: the CFTC's weekly Commitments of Traders (legacy, futures only), how
//   large speculators ("non-commercial") are positioned in each currency future.
// - Crypto derivatives: Bybit's public funding rate, open interest and the
//   share of its accounts holding longs.
// - Policy rates: the BIS's daily central bank policy rates, and consumer
//   price inflation (BIS, year on year, monthly) for the real rate: policy
//   rate minus inflation.
// - OANDA order and position books: where OANDA clients' orders and stops sit,
//   and what share of their positions is long. Needs OANDA_PRACTICE_TOKEN (env
//   or .env); only the practice host is called.
// None of these needs or takes a login apart from the OANDA token, and none
// places anything. Answers are cached so a busy page costs a request a minute.

import { envValues } from './env.js';
import { PRACTICE_HOST, toInstrument } from './broker.js';

const HEADERS = { 'User-Agent': 'fx-orbit/1.0', Accept: 'application/json' };
const COT_URL = 'https://publicreporting.cftc.gov/resource/6dca-aqww.json';
const BYBIT = 'https://api.bybit.com/v5/market';
const BIS_URL = 'https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/';
const BIS_CPI_URL = 'https://stats.bis.org/api/v2/data/dataflow/BIS/WS_LONG_CPI/1.0/';

// CFTC contract codes. USD is the ICE dollar index; the rest are CME futures
// quoted in US dollars, so their positioning is against the dollar.
export const COT_CODES = {
  USD: '098662', EUR: '099741', JPY: '097741', GBP: '096742', CHF: '092741', CAD: '090741',
  AUD: '232741', NZD: '112741', MXN: '095741', XAU: '088691', XAG: '084691', BTC: '133741', ETH: '146021',
};
// BIS reference areas → currencies (XM is the euro area).
export const BIS_AREAS = {
  US: 'USD', XM: 'EUR', GB: 'GBP', JP: 'JPY', CH: 'CHF', AU: 'AUD', NZ: 'NZD', CA: 'CAD',
  MX: 'MXN', NO: 'NOK', SE: 'SEK', DK: 'DKK', PL: 'PLN', ZA: 'ZAR', TR: 'TRY', HK: 'HKD',
};

const cache = new Map();
// One request in flight per key; a failure is not cached.
export function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.promise;
  const promise = load();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key); });
  return promise;
}

async function getJson(url, { fetchFn = fetch, headers = {} } = {}) {
  const res = await fetchFn(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* CSV or an error page */ }
  if (!res.ok) throw new Error(data?.errorMessage || data?.message || `${new URL(url).host} answered ${res.status}`);
  return data ?? text;
}

// ── COT ──────────────────────────────────────────────────────────────────────

// Rows from the CFTC → per currency, oldest first: net speculator position,
// share of their contracts that are long, and the week's change.
export function cotSeries(rows) {
  const byCode = Object.fromEntries(Object.entries(COT_CODES).map(([c, code]) => [code, c]));
  const out = {};
  for (const r of rows) {
    const ccy = byCode[r.cftc_contract_market_code];
    const long = Number(r.noncomm_positions_long_all);
    const short = Number(r.noncomm_positions_short_all);
    if (!ccy || !Number.isFinite(long) || !Number.isFinite(short) || long + short <= 0) continue;
    (out[ccy] ??= []).push({ date: String(r.report_date_as_yyyy_mm_dd).slice(0, 10), net: long - short, longPct: long / (long + short), oi: Number(r.open_interest_all) || null });
  }
  return Object.fromEntries(Object.entries(out).map(([ccy, weeks]) => {
    weeks.sort((a, b) => a.date.localeCompare(b.date));
    const last = weeks.at(-1);
    const prev = weeks.at(-2);
    const nets = weeks.map((w) => w.net);
    const lo = Math.min(...nets);
    const hi = Math.max(...nets);
    return [ccy, {
      ...last, change: prev ? last.net - prev.net : null,
      // Where this week sits in the range shown (0 = most short, 1 = most long): extremes are what traders watch.
      rank: hi > lo ? (last.net - lo) / (hi - lo) : null,
      weeks: weeks.map(({ date, net }) => ({ date, net })),
    }];
  }));
}

export function cotReport({ fetchFn, weeks = 26 } = {}) {
  return cached(`cot:${weeks}`, 6 * 3600e3, async () => {
    const since = new Date(Date.now() - weeks * 7 * 86400e3).toISOString().slice(0, 10);
    const q = new URLSearchParams({
      $select: 'report_date_as_yyyy_mm_dd,cftc_contract_market_code,noncomm_positions_long_all,noncomm_positions_short_all,open_interest_all',
      $where: `cftc_contract_market_code in(${Object.values(COT_CODES).map((c) => `'${c}'`).join(',')}) AND report_date_as_yyyy_mm_dd >= '${since}'`,
      $order: 'report_date_as_yyyy_mm_dd',
      $limit: '2000',
    });
    const rows = await getJson(`${COT_URL}?${q}`, { fetchFn });
    if (!Array.isArray(rows)) throw new Error('the CFTC sent no report');
    return { source: 'CFTC', currencies: cotSeries(rows) };
  });
}

// ── Crypto derivatives (Bybit) ───────────────────────────────────────────────

export function bybitSymbol(symbol) {
  const m = /^([A-Z0-9]{2,10})\/(USD|USDT)$/.exec(String(symbol ?? ''));
  return m ? `${m[1]}USDT` : null;
}

export function derivsFrom({ ticker, oi, ratio }) {
  if (!ticker) return null;
  const rate = Number(ticker.fundingRate);
  const hours = Number(ticker.fundingIntervalHour) || 8;
  const mark = Number(ticker.markPrice);
  const list = oi ?? []; // newest first, hourly
  const nowOi = Number(list[0]?.openInterest);
  const dayOi = Number(list.at(-1)?.openInterest);
  return {
    source: 'Bybit',
    funding: Number.isFinite(rate) ? rate : null,
    fundingHours: hours,
    fundingYear: Number.isFinite(rate) ? rate * (24 / hours) * 365 : null,
    nextFunding: Number(ticker.nextFundingTime) || null,
    oiValue: Number(ticker.openInterestValue) || (nowOi && mark ? nowOi * mark : null),
    oiChange: nowOi > 0 && dayOi > 0 && list.length >= 24 ? nowOi / dayOi - 1 : null,
    longShare: ratio && Number.isFinite(Number(ratio.buyRatio)) ? Number(ratio.buyRatio) : null,
  };
}

export function cryptoDerivs(symbol, { fetchFn } = {}) {
  const sym = bybitSymbol(symbol);
  if (!sym) return Promise.resolve(null);
  return cached(`bybit:${sym}`, 60e3, async () => {
    const get = (path) => getJson(`${BYBIT}/${path}`, { fetchFn }).then((d) => {
      if (d?.retCode !== 0) throw new Error(d?.retMsg || 'Bybit refused the request');
      return d.result?.list ?? [];
    });
    const [tickers, oi, ratio] = await Promise.all([
      get(`tickers?category=linear&symbol=${sym}`),
      get(`open-interest?category=linear&symbol=${sym}&intervalTime=1h&limit=25`).catch(() => []),
      get(`account-ratio?category=linear&symbol=${sym}&period=1h&limit=1`).catch(() => []),
    ]);
    return derivsFrom({ ticker: tickers[0], oi, ratio: ratio[0] });
  });
}

// ── Policy rates (BIS) ───────────────────────────────────────────────────────

// "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE" rows → { USD: { rate, date } }.
export function bisRates(csv) {
  const out = {};
  const lines = String(csv).trim().split(/\r?\n/);
  const head = lines.shift()?.split(',') ?? [];
  const [ai, ti, vi] = ['REF_AREA', 'TIME_PERIOD', 'OBS_VALUE'].map((k) => head.indexOf(k));
  if (ai < 0 || ti < 0 || vi < 0) throw new Error('the BIS answer has an unknown layout');
  for (const line of lines) {
    const f = line.split(',');
    const ccy = BIS_AREAS[f[ai]];
    const rate = Number(f[vi]);
    if (ccy && f[vi] !== '' && Number.isFinite(rate) && !(out[ccy]?.date > f[ti])) out[ccy] = { rate, date: f[ti] };
  }
  return out;
}

export function policyRates({ fetchFn } = {}) {
  return cached('bis', 12 * 3600e3, async () => {
    const url = `${BIS_URL}D.${Object.keys(BIS_AREAS).join('+')}?lastNObservations=1&format=csv&detail=dataonly`;
    const rates = bisRates(await getJson(url, { fetchFn, headers: { Accept: 'text/csv' } }));
    if (!Object.keys(rates).length) throw new Error('the BIS sent no rates');
    return { source: 'BIS', rates };
  });
}

// Consumer prices, % change on a year earlier (unit 771), latest month with a
// number: a country's newest month is sometimes published as NaN.
export function inflationRates({ fetchFn } = {}) {
  return cached('bis-cpi', 12 * 3600e3, async () => {
    const url = `${BIS_CPI_URL}M.${Object.keys(BIS_AREAS).join('+')}.771?lastNObservations=3&format=csv&detail=dataonly`;
    const cpi = bisRates(await getJson(url, { fetchFn, headers: { Accept: 'text/csv' } }));
    if (!Object.keys(cpi).length) throw new Error('the BIS sent no inflation figures');
    return { source: 'BIS', cpi };
  });
}

// { USD: { rate, date } } x2 → { USD: { policy, inflation, real, month } }, per
// currency with both numbers. Real rate = policy rate - inflation, rounded to 0.01.
export function realRates(policy, cpi) {
  const out = {};
  for (const [ccy, p] of Object.entries(policy ?? {})) {
    const c = cpi?.[ccy];
    if (!c) continue;
    out[ccy] = { policy: p.rate, inflation: +c.rate.toFixed(2), real: +(p.rate - c.rate).toFixed(2), month: c.date };
  }
  return out;
}

export async function realRateTable({ fetchFn } = {}) {
  const [p, c] = await Promise.all([policyRates({ fetchFn }), inflationRates({ fetchFn })]);
  return { source: 'BIS', rates: realRates(p.rates, c.cpi) };
}

// ── OANDA order and position books ───────────────────────────────────────────

export function oandaToken(env = process.env, envFile = null) {
  return envValues(['OANDA_PRACTICE_TOKEN'], env, envFile).OANDA_PRACTICE_TOKEN || null;
}

// Buckets within `span` (a fraction) of the price, and the share of all
// orders or positions that are long.
export function bookSummary(book, span = 0.02) {
  if (!book?.buckets) return null;
  const price = Number(book.price);
  let long = 0;
  let short = 0;
  const buckets = [];
  for (const b of book.buckets) {
    const p = Number(b.price);
    const l = Number(b.longCountPercent) || 0;
    const s = Number(b.shortCountPercent) || 0;
    long += l;
    short += s;
    if (Math.abs(p / price - 1) <= span && (l || s)) buckets.push({ price: p, long: l, short: s });
  }
  return {
    time: Number(book.time) * 1000 || Date.parse(book.time) || null, price, width: Number(book.bucketWidth),
    longShare: long + short > 0 ? long / (long + short) : null, buckets,
  };
}

export function oandaBooks(symbol, { env, envFile, fetchFn = fetch } = {}) {
  const token = oandaToken(env, envFile);
  if (!token) return Promise.reject(Object.assign(new Error('OANDA_PRACTICE_TOKEN is not set'), { code: 'off' }));
  const instrument = toInstrument(symbol);
  if (!instrument) return Promise.reject(Object.assign(new Error(`OANDA has no book for ${symbol}`), { code: 'none' }));
  // OANDA refreshes the books every 20 minutes.
  return cached(`oanda:${instrument}`, 5 * 60e3, async () => {
    const get = (kind) => getJson(`${PRACTICE_HOST}/v3/instruments/${instrument}/${kind}`, {
      fetchFn, headers: { Authorization: `Bearer ${token}`, 'Accept-Datetime-Format': 'UNIX' },
    });
    const [o, p] = await Promise.all([get('orderBook'), get('positionBook')]);
    return { source: 'OANDA', instrument, orders: bookSummary(o.orderBook), positions: bookSummary(p.positionBook) };
  });
}
