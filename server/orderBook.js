// ── Live order book recorder ─────────────────────────────────────────────────
// Crypto: Coinbase publishes every resting order on its exchange, free and
// without a key. Forex: a cTrader broker's own depth, when an account is set up
// (ctrader.js). While someone looks at a book, or an alert is set on it, the
// bridge keeps it in memory and samples it every COL_MS into a heatmap column.
// Past books are not published, so the map starts when the recording does: the
// last hour in full, and the last 24 hours in 30-second columns, which are also
// written to this machine's own files so a restart keeps them. A recording
// nobody looks at stops after IDLE_MS.

import { appendFileSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createResubscriber, toTvSymbol } from './feed.js';
import { bookColumn, bookStep, columnMean, createWallWatch, restingWalls, size3, tickOf } from '../src/utils/depth.js';

const URL = 'wss://ws-feed.exchange.coinbase.com';
export const COL_MS = 2000;
const MAX_COLS = 1800; // one hour
export const LONG_SEC = 30;
const LONG_HOURS = 24;
const IDLE_MS = 5 * 60_000;
const SILENT_MS = 15_000; // the heartbeat channel speaks every second

// 'BTC/USD' → 'BTC-USD' for the instruments the chart reads from Coinbase, else null.
export const bookProduct = (symbol) => (toTvSymbol(symbol).startsWith('COINBASE:') ? String(symbol).replace('/', '-') : null);

// The 30-second columns on disk: one file per instrument and UTC day, two days kept.
export function bookFiles(dir, symbol) {
  const folder = path.join(dir, 'book', symbol.replace(/[^A-Za-z0-9]/g, '-'));
  const day = (ms) => `${new Date(ms).toISOString().slice(0, 10)}.jsonl`;
  return {
    load(now = Date.now()) {
      const out = [];
      for (const name of [day(now - 86400e3), day(now)]) {
        let text = '';
        try { text = readFileSync(path.join(folder, name), 'utf8'); } catch { continue; }
        for (const line of text.split('\n')) {
          if (!line) continue;
          try {
            const c = JSON.parse(line);
            if (c.t >= now / 1000 - LONG_HOURS * 3600 && c.t > (out.at(-1)?.t ?? 0)) out.push(c);
          } catch { /* half a line: the machine stopped mid-write */ }
        }
      }
      return out;
    },
    add(col, now = Date.now()) {
      try {
        mkdirSync(folder, { recursive: true });
        appendFileSync(path.join(folder, day(now)), `${JSON.stringify(col)}\n`);
        for (const f of readdirSync(folder)) {
          if (f.endsWith('.jsonl') && f !== day(now) && f !== day(now - 86400e3)) unlinkSync(path.join(folder, f));
        }
      } catch { /* disk full or read-only: memory only */ }
    },
  };
}

// The book and its columns. No network here.
export class BookRecorder {
  // fraction: the row height as a share of the price. files: bookFiles, or none.
  constructor({ fraction = 1e-4, files = null, now = Date.now() } = {}) {
    this.fraction = fraction;
    this.files = files;
    this.columns = [];
    this.long = files?.load(now) ?? [];
    this.step = null;
    this.batch = []; // columns of the 30 seconds being filled
    this.reset();
  }

  // A dropped connection: the old book is stale, the columns so far are kept.
  reset() {
    this.bids = new Map();
    this.asks = new Map();
    this.ready = false;
    this.trades = null;
  }

  // Set once: every column must share the same rows. The saved columns' height
  // is kept while it still suits the price, so the day stays in one piece.
  setStep(price, tick) {
    if (this.step) return;
    const want = bookStep(price, tick, this.fraction);
    const saved = this.long.at(-1)?.step;
    this.step = saved > want / 2.6 && saved < want * 2.6 ? saved : want;
    this.long = this.long.filter((c) => c.step === this.step);
  }

  onMessage(m) {
    if (m.type === 'snapshot') {
      this.reset();
      for (const [p, q] of m.bids) this.bids.set(Number(p), Number(q));
      for (const [p, q] of m.asks) this.asks.set(Number(p), Number(q));
      const near = [...m.bids.slice(0, 50), ...m.asks.slice(0, 50)].map(([p]) => p);
      if (near.length) this.setStep(Number(near[0]), tickOf(near));
      this.ready = true;
    } else if (m.type === 'l2update' && this.ready) {
      for (const [side, p, q] of m.changes) {
        const book = side === 'buy' ? this.bids : this.asks;
        if (Number(q) > 0) book.set(Number(p), Number(q)); else book.delete(Number(p));
      }
    } else if (m.type === 'match') {
      // `side` is the resting order's: a resting sell was hit by a buyer.
      const t = (this.trades ??= { buy: 0, buyPx: 0, sell: 0, sellPx: 0 });
      const k = m.side === 'sell' ? 'buy' : 'sell';
      const q = Number(m.size);
      t[k] += q;
      t[`${k}Px`] += q * Number(m.price);
    }
  }

  // The whole book at once (cTrader): Map price → size on each side.
  setBook({ bids, asks }) {
    this.bids = bids;
    this.asks = asks;
    const first = bids.keys().next().value ?? asks.keys().next().value;
    if (first) this.setStep(first, 0);
    this.ready = bids.size > 0 && asks.size > 0;
  }

  // Adds the column for now; false when the book is not usable.
  sample(now = Date.now()) {
    if (!this.ready || !this.step) return false;
    const t = this.trades;
    this.trades = null;
    const tr = t ? [size3(t.buy), t.buy ? t.buyPx / t.buy : 0, size3(t.sell), t.sell ? t.sellPx / t.sell : 0] : null;
    const col = bookColumn(this.bids, this.asks, this.step, Math.floor(now / COL_MS) * (COL_MS / 1000), tr);
    if (!col) return false;
    if (this.columns.at(-1)?.t === col.t) return true;
    this.columns.push(col);
    if (this.columns.length > MAX_COLS) this.columns.shift();
    if (this.batch.length && Math.floor(this.batch[0].t / LONG_SEC) !== Math.floor(col.t / LONG_SEC)) this.flush(now);
    this.batch.push(col);
    return true;
  }

  // The 30 seconds just filled, as one column of the day.
  flush(now = Date.now()) {
    if (!this.batch.length) return;
    const c = { ...columnMean(this.batch), t: Math.floor(this.batch[0].t / LONG_SEC) * LONG_SEC, step: this.step };
    this.batch = [];
    if (c.t <= (this.long.at(-1)?.t ?? 0)) return; // a restart within the same half minute
    this.long.push(c);
    while (this.long[0].t < now / 1000 - LONG_HOURS * 3600) this.long.shift();
    this.files?.add(c, now);
  }

  walls() { return this.ready ? restingWalls(this.bids, this.asks, { fraction: this.fraction * 5 }) : []; }
}

// Coinbase's feed for one product into a recorder.
export function coinbaseFeed(product, rec, onError, {
  connect = (url) => new WebSocket(url, { maxPayload: 32 * 1024 * 1024, handshakeTimeout: 10_000 }),
} = {}) {
  let ws = null;
  let heardAt = Date.now();
  const open = () => {
    rec.reset();
    heardAt = Date.now();
    const sock = connect(URL);
    ws = sock;
    sock.on('open', () => sock.send(JSON.stringify({ type: 'subscribe', product_ids: [product], channels: ['level2_batch', 'matches', 'heartbeat'] })));
    sock.on('message', (raw) => {
      heardAt = Date.now();
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.type === 'error') onError(String(m.message ?? 'Coinbase refused the request').slice(0, 200));
      else if (m.type === 'snapshot') { onError(null); retry.ok(); }
      rec.onMessage(m);
    });
    sock.on('error', (err) => onError(String(err?.message ?? err).slice(0, 200)));
    sock.on('close', () => { if (ws === sock) { rec.reset(); retry.lost(); } });
  };
  const retry = createResubscriber(open);
  open();
  return {
    // Silent (laptop slept) or crossed for 10 s: dropped, the close handler reconnects.
    check(bad) { if ((Date.now() - heardAt > SILENT_MS || bad >= 5) && ws?.readyState === 1) ws.terminate(); },
    stop() {
      retry.cancel();
      const sock = ws;
      ws = null;
      sock?.terminate();
    },
  };
}

const live = new Map(); // symbol -> entry

// The recording for an instrument, started on first use. feed(rec, onError) →
// {stop(), check?(badSamples)}. alert: {min, onEvent} keeps it running and
// reports big orders; null switches the alert off, left out it stays as it is.
export function orderBook(symbol, { feed, fraction, dir = null, alert } = {}) {
  let entry = live.get(symbol);
  if (!entry) {
    entry = { rec: new BookRecorder({ fraction, files: dir ? bookFiles(dir, symbol) : null }), usedAt: Date.now(), error: null, alert: null };
    live.set(symbol, entry);
    const e = entry;
    const source = feed(e.rec, (text) => { e.error = text; });
    let bad = 0;
    const timer = setInterval(() => {
      if (!e.alert && Date.now() - e.usedAt > IDLE_MS) { e.stop(); return; }
      bad = e.rec.sample() || !e.rec.ready ? 0 : bad + 1;
      source.check?.(bad);
      if (e.alert && e.rec.ready) for (const ev of e.watch(e.rec.bids, e.rec.asks, e.alert.min)) e.alert.onEvent(ev);
    }, COL_MS);
    e.stop = () => {
      clearInterval(timer);
      source.stop();
      e.rec.flush();
      live.delete(symbol);
    };
  }
  entry.usedAt = Date.now();
  if (alert !== undefined) {
    if (alert?.min !== entry.alert?.min) entry.watch = createWallWatch({ fraction: (fraction ?? 1e-4) * 5 });
    entry.alert = alert;
  }
  return entry;
}

export const stopOrderBooks = () => { for (const e of [...live.values()]) e.stop(); };
