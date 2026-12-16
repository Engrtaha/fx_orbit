// ── Live order book recorder (Coinbase, crypto only) ─────────────────────────
// Coinbase publishes every resting order on its exchange, free and without a
// key. While someone looks at a crypto book the bridge follows that one
// product, keeps the book in memory and samples it every COL_MS into a heatmap
// column. Nobody serves past books for free, so the heatmap starts when the
// recording does. It stops IDLE_MS after the last request for it.

import WebSocket from 'ws';
import { createResubscriber, toTvSymbol } from './feed.js';
import { bookColumn, bookStep, restingWalls, size3, tickOf } from '../src/utils/depth.js';

const URL = 'wss://ws-feed.exchange.coinbase.com';
export const COL_MS = 2000;
const MAX_COLS = 1800; // one hour
const IDLE_MS = 5 * 60_000;
const SILENT_MS = 15_000; // the heartbeat channel speaks every second

// 'BTC/USD' → 'BTC-USD' for the instruments the chart reads from Coinbase, else null.
export const bookProduct = (symbol) => (toTvSymbol(symbol).startsWith('COINBASE:') ? String(symbol).replace('/', '-') : null);

// The book and its columns, fed with Coinbase's messages. No network here.
export class BookRecorder {
  constructor() {
    this.columns = [];
    this.step = null;
    this.reset();
  }

  // A dropped connection: the old book is stale, the columns so far are kept.
  reset() {
    this.bids = new Map();
    this.asks = new Map();
    this.ready = false;
    this.trades = null;
  }

  onMessage(m) {
    if (m.type === 'snapshot') {
      this.reset();
      for (const [p, q] of m.bids) this.bids.set(Number(p), Number(q));
      for (const [p, q] of m.asks) this.asks.set(Number(p), Number(q));
      const near = [...m.bids.slice(0, 50), ...m.asks.slice(0, 50)].map(([p]) => p);
      // Set once: every column must share the same rows.
      if (near.length) this.step ??= bookStep(Number(near[0]), tickOf(near));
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
    return true;
  }

  walls() { return this.ready ? restingWalls(this.bids, this.asks) : []; }
}

const live = new Map(); // product -> { rec, stop, usedAt, error }

function follow(product, connect) {
  const entry = { rec: new BookRecorder(), usedAt: Date.now(), error: null, stop: null };
  let ws = null;
  let heardAt = Date.now();
  let bad = 0;
  const open = () => {
    entry.rec.reset();
    heardAt = Date.now();
    bad = 0;
    const sock = connect(URL);
    ws = sock;
    sock.on('open', () => sock.send(JSON.stringify({ type: 'subscribe', product_ids: [product], channels: ['level2_batch', 'matches', 'heartbeat'] })));
    sock.on('message', (raw) => {
      heardAt = Date.now();
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.type === 'error') entry.error = String(m.message ?? 'Coinbase refused the request').slice(0, 200);
      else if (m.type === 'snapshot') { entry.error = null; retry.ok(); }
      entry.rec.onMessage(m);
    });
    sock.on('error', (err) => { entry.error = String(err?.message ?? err).slice(0, 200); });
    sock.on('close', () => { if (ws === sock) { entry.rec.reset(); retry.lost(); } });
  };
  const retry = createResubscriber(open);
  const timer = setInterval(() => {
    if (Date.now() - entry.usedAt > IDLE_MS) { entry.stop(); return; }
    bad = entry.rec.sample() || !entry.rec.ready ? 0 : bad + 1;
    // Silent (laptop slept) or crossed for 10 s: drop it, the close handler reconnects.
    if ((Date.now() - heardAt > SILENT_MS || bad >= 5) && ws?.readyState === 1) ws.terminate();
  }, COL_MS);
  entry.stop = () => {
    clearInterval(timer);
    retry.cancel();
    const sock = ws;
    ws = null;
    sock?.terminate();
    live.delete(product);
  };
  open();
  return entry;
}

// The recording for a product, started on first use.
export function orderBook(product, { connect = (url) => new WebSocket(url, { maxPayload: 32 * 1024 * 1024, handshakeTimeout: 10_000 }) } = {}) {
  let entry = live.get(product);
  if (!entry) { entry = follow(product, connect); live.set(product, entry); }
  entry.usedAt = Date.now();
  return entry;
}

export const stopOrderBooks = () => { for (const e of [...live.values()]) e.stop(); };
