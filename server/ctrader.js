// ── Forex order book from a cTrader demo account (read only) ─────────────────
// Forex has no shared order book; a cTrader broker streams its own depth of
// market through the cTrader Open API. Off unless CTRADER_CLIENT_ID,
// CTRADER_CLIENT_SECRET and CTRADER_ACCESS_TOKEN are set (README). The token
// should have the view-only "accounts" scope, and this file can only send the
// message types listed in ASK: none of them places, changes or closes an order.
//
// JSON over a WebSocket: {clientMsgId, payloadType, payload}. Prices come in
// 1/100000, sizes in 1/100 of a unit (help.ctrader.com/open-api).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createResubscriber } from './feed.js';
import { envValues } from './env.js';

const URL = 'wss://demo.ctraderapi.com:5036'; // demo accounts only
export const ASK = { app: 2100, accounts: 2149, account: 2102, symbols: 2114, spots: 2127, unspots: 2129, depth: 2156, undepth: 2158, refresh: 2173, beat: 51 };
const GOT = { app: 2101, accounts: 2150, account: 2103, symbols: 2115, depth: 2155, refreshed: 2174, error: 2142, commonError: 50 };
const BEAT_MS = 10_000;
const SILENT_MS = 60_000;

export function ctraderConfig(env = process.env, envFile = null) {
  const v = envValues(['CTRADER_CLIENT_ID', 'CTRADER_CLIENT_SECRET', 'CTRADER_ACCESS_TOKEN', 'CTRADER_REFRESH_TOKEN', 'CTRADER_ACCOUNT'], env, envFile);
  if (!v.CTRADER_CLIENT_ID || !v.CTRADER_CLIENT_SECRET || !v.CTRADER_ACCESS_TOKEN) return null;
  return {
    clientId: v.CTRADER_CLIENT_ID, clientSecret: v.CTRADER_CLIENT_SECRET, accessToken: v.CTRADER_ACCESS_TOKEN,
    refreshToken: v.CTRADER_REFRESH_TOKEN, account: v.CTRADER_ACCOUNT,
  };
}

// A refreshed token replaces the one in .env, which is the user's file: the new
// pair is kept beside the bridge's other local files, and dropped when .env changes.
export function tokenStore(file, cfg) {
  return {
    load() {
      try {
        const s = JSON.parse(readFileSync(file, 'utf8'));
        if (s.from === cfg.accessToken && s.accessToken) return { ...cfg, accessToken: s.accessToken, refreshToken: s.refreshToken };
      } catch { /* none saved */ }
      return cfg;
    },
    save(t) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ from: cfg.accessToken, ...t }), { mode: 0o600 });
    },
  };
}

const plain = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// 'EUR/USD' among the broker's names ("EURUSD", "EUR/USD", "EURUSD.x").
export function matchSymbol(symbol, list) {
  const want = plain(symbol);
  return list.find((s) => plain(s.symbolName) === want) ?? list.find((s) => plain(s.symbolName).startsWith(want)) ?? null;
}

// One symbol's quotes by id → the recorder's book (price → size on each side).
export class DepthQuotes {
  constructor() { this.quotes = new Map(); }

  apply({ newQuotes = [], deletedQuotes = [] }) {
    for (const id of deletedQuotes) this.quotes.delete(String(id));
    for (const q of newQuotes) {
      const side = Number(q.bid) > 0 ? 'bid' : Number(q.ask) > 0 ? 'ask' : null;
      if (side) this.quotes.set(String(q.id), { side, price: Number(q[side]) / 1e5, size: Number(q.size) / 100 });
    }
  }

  book() {
    const out = { bids: new Map(), asks: new Map() };
    for (const { side, price, size } of this.quotes.values()) {
      const m = side === 'bid' ? out.bids : out.asks;
      m.set(price, (m.get(price) ?? 0) + size);
    }
    return out;
  }
}

// The connection, shared by every symbol being watched. follow(symbol, rec,
// onError) feeds a BookRecorder and returns {stop()}.
export function createCtrader(cfg, {
  store = null, connect = (url) => new WebSocket(url, { handshakeTimeout: 10_000 }), log = () => {},
} = {}) {
  let creds = store?.load() ?? cfg;
  const wanted = new Map(); // symbol -> { rec, onError, quotes, id }
  let ws = null;
  let beat = null;
  let heardAt = 0;
  let account = null;
  let symbols = null;
  let refreshed = false;
  let blocked = null; // a refusal that trying again will not fix
  const send = (kind, payload = {}) => {
    if (ws?.readyState === 1) ws.send(JSON.stringify({ clientMsgId: kind, payloadType: ASK[kind], payload }));
  };
  const fail = (text) => { for (const w of wanted.values()) w.onError(text); };

  const subscribe = (symbol, w) => {
    const s = matchSymbol(symbol, symbols);
    if (!s) { w.onError(`the cTrader account has no ${symbol}`); return; }
    w.id = s.symbolId;
    const payload = { ctidTraderAccountId: account, symbolId: [s.symbolId] };
    send('spots', payload);
    send('depth', payload);
  };

  const onMessage = (m) => {
    const p = m.payload ?? {};
    switch (m.payloadType) {
      case GOT.app: send('accounts', { accessToken: creds.accessToken }); break;
      case GOT.accounts: {
        const demo = (p.ctidTraderAccount ?? []).filter((a) => !a.isLive);
        const pick = cfg.account ? demo.find((a) => [a.ctidTraderAccountId, a.traderLogin].map(String).includes(cfg.account)) : demo[0];
        if (!pick) { blocked = 'the cTrader token has no demo account: create one, then get a new token'; fail(blocked); return; }
        account = pick.ctidTraderAccountId;
        send('account', { ctidTraderAccountId: account, accessToken: creds.accessToken });
        break;
      }
      case GOT.account: send('symbols', { ctidTraderAccountId: account }); break;
      case GOT.symbols:
        symbols = p.symbol ?? [];
        refreshed = false;
        retry.ok();
        for (const [symbol, w] of wanted) subscribe(symbol, w);
        break;
      case GOT.depth:
        for (const w of wanted.values()) {
          if (String(w.id) !== String(p.symbolId)) continue;
          w.quotes.apply(p);
          w.rec.setBook(w.quotes.book());
          w.onError(null);
        }
        break;
      case GOT.refreshed:
        creds = { ...creds, accessToken: p.accessToken, refreshToken: p.refreshToken ?? creds.refreshToken };
        store?.save({ accessToken: creds.accessToken, refreshToken: creds.refreshToken });
        log('[ctrader] access token renewed');
        send('accounts', { accessToken: creds.accessToken });
        break;
      case GOT.error:
      case GOT.commonError: {
        const code = String(p.errorCode ?? '');
        const text = `cTrader: ${p.description || code || 'refused'}`.slice(0, 200);
        // An expired token is renewed once; a second refusal is final.
        if (/TOKEN/i.test(code) && creds.refreshToken && !refreshed) {
          refreshed = true;
          send('refresh', { refreshToken: creds.refreshToken });
          return;
        }
        if (/TOKEN|CLIENT_AUTH/i.test(code)) blocked = text;
        fail(text);
        break;
      }
      default:
    }
  };

  const open = () => {
    if (!wanted.size || blocked) return;
    account = null;
    symbols = null;
    for (const w of wanted.values()) { w.quotes = new DepthQuotes(); w.rec.reset(); }
    heardAt = Date.now();
    const sock = connect(URL);
    ws = sock;
    sock.on('open', () => send('app', { clientId: creds.clientId, clientSecret: creds.clientSecret }));
    sock.on('message', (raw) => {
      heardAt = Date.now();
      try { onMessage(JSON.parse(raw.toString())); } catch (err) { log(`[ctrader] unreadable message: ${err.message}`); }
    });
    sock.on('error', (err) => fail(`cTrader: ${String(err?.message ?? err).slice(0, 160)}`));
    sock.on('close', () => {
      if (ws !== sock) return;
      ws = null;
      for (const w of wanted.values()) w.rec.reset();
      if (wanted.size && !blocked) retry.lost();
    });
    clearInterval(beat);
    beat = setInterval(() => {
      if (Date.now() - heardAt > SILENT_MS) ws?.terminate(); else send('beat');
    }, BEAT_MS);
  };
  const retry = createResubscriber(open, { min: 5000 });
  const close = () => {
    clearInterval(beat);
    retry.cancel();
    const sock = ws;
    ws = null;
    sock?.terminate();
  };

  return {
    follow(symbol, rec, onError) {
      const w = { rec, onError, quotes: new DepthQuotes(), id: null };
      wanted.set(symbol, w);
      if (blocked) onError(blocked);
      else if (!ws && !retry.pending) open();
      else if (symbols) subscribe(symbol, w);
      return {
        stop() {
          if (wanted.get(symbol) !== w) return;
          wanted.delete(symbol);
          if (!wanted.size) { close(); return; }
          if (w.id != null) for (const k of ['undepth', 'unspots']) send(k, { ctidTraderAccountId: account, symbolId: [w.id] });
        },
      };
    },
    stop: close,
  };
}
