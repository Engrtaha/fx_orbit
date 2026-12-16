// ── Trade file import (beyond MetaTrader) ───────────────────────────────────
// One entry point for the History page's Import button. Tries, in order:
//   1. MetaTrader 4/5 statements (./mtImport.js, unchanged behaviour)
//   2. TradingView Strategy Tester "List of trades" CSV: two rows per trade
//      ("Entry long" / "Exit long") sharing a trade number; the file has no
//      symbol column, so the instrument comes from the file name
//      (TradingView names it <strategy>_<EXCHANGE>_<SYMBOL>_<date>.csv)
//   3. TradingView Paper Trading order history: filled orders paired into
//      flat-to-flat round trips per symbol
//   4. Any one-row-per-trade CSV (cTrader history, FX Replay, a spreadsheet)
//      read by column names: symbol, side, open/close time and price, and
//      optionally stop, target, volume and profit.
// Imported trades carry source 'File Import': journal and statistics material
// only, never the paper balance (settings.EXTERNAL_SOURCES). Without a stop in
// the file there is no R, so R-based numbers skip those trades.

import { IMPORT_SOURCE, mtSymbol, parseMtHistory } from './mtImport.js';

export const FILE_SOURCE = 'File Import';

const norm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z]/g, '');

// CSV with quoted fields ("1,234.5" stays one cell).
export function csvRows(text) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = [';', '\t', ','].find((d) => (lines[0] ?? '').includes(d)) ?? ',';
  return lines.map((line) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
      } else if (c === '"') q = true;
      else if (c === sep) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim());
    return out;
  });
}

// `comma`: the file writes decimals with a comma ("1.234,56", "1,0790").
const num = (v, comma = false) => {
  const s = String(v ?? '').replace(/[\s$€£]/g, '').replace(/[−–]/g, '-').replace(/[a-z]+$/i, '');
  const n = Number(comma ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : NaN;
};
// Semicolon files from comma-decimal locales: a price cell like "1,0790".
const commaDecimals = (rows, col) => col >= 0 && rows.slice(1, 50).some((r) => /^-?\d+,\d+$/.test(String(r[col] ?? '').trim()))
  && !rows.slice(1, 50).some((r) => /^-?\d+\.\d+$/.test(String(r[col] ?? '').trim()));

// Day-first or month-first, decided once per file from the dates themselves.
function dateOrder(values) {
  for (const v of values) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/.exec(String(v).trim());
    if (m && +m[1] > 12) return 'dmy';
    if (m && +m[2] > 12) return 'mdy';
  }
  return 'dmy';
}

// Epoch ms, read as UTC; null when it is not a date.
export function parseTime(v, order = 'dmy') {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^\d{10,13}$/.test(s)) return s.length === 10 ? Number(s) * 1000 : Number(s);
  let m = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(s);
  if (m) {
    const [d, mo] = order === 'mdy' ? [+m[2], +m[1]] : [+m[1], +m[2]];
    let h = +(m[4] ?? 0);
    if (m[7]) h = (h % 12) + (/pm/i.test(m[7]) ? 12 : 0);
    return Date.UTC(+m[3], mo - 1, d, h, +(m[5] ?? 0), +(m[6] ?? 0));
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

const appSymbol = (raw, universe) => mtSymbol(String(raw ?? '').replace(/^[A-Z0-9_]+:/i, ''), universe);

// The instrument from a file name: the first token naming a catalog symbol.
export function symbolFromName(fileName, universe = []) {
  const tokens = String(fileName ?? '').toUpperCase().replace(/\.[A-Z]+$/, '').split(/[^A-Z0-9]+/);
  for (const tok of tokens) {
    const hit = universe.find((d) => d.symbol.replace(/[^A-Z0-9]/g, '') === tok);
    if (hit) return hit.symbol;
  }
  return null;
}

const idOf = (prefix, symbol, openedAt, entry) => `${prefix}-${symbol.replace(/\W/g, '')}-${openedAt.toString(36)}-${String(entry).replace(/\W/g, '')}`;

function trade({ id, symbol, side, entry, exit, openedAt, closedAt, lots = 0, sl = 0, tp = 0, pnl = 0, note }) {
  return {
    id, symbol, side, status: 'closed', source: FILE_SOURCE, lots, entry, sl, tp, exit, pips: 0,
    pnl: +(Number(pnl) || 0).toFixed(2), exitReason: 'Imported', openedAt, closedAt, note,
  };
}

// ── TradingView Strategy Tester "List of trades" ─────────────────────────────
function tvStrategy(rows, { universe, fileName }) {
  const head = rows[0].map(norm);
  const find = (...n) => head.findIndex((h) => n.includes(h));
  const pre = (p) => head.findIndex((h) => h.startsWith(p) && !h.endsWith('pct'));
  const col = {
    no: find('trade', 'tradenumber', 'tradeno'),
    type: find('type'),
    time: find('dateandtime', 'datetime', 'date', 'time'),
    price: pre('price'),
    qty: find('contracts', 'sizeqty', 'positionsizeqty', 'quantity', 'qty'),
    pnl: pre('netpnl') >= 0 ? pre('netpnl') : pre('profit'),
  };
  if (col.no < 0 || col.type < 0 || col.time < 0 || col.price < 0) return null;
  if (!rows.slice(1, 6).some((r) => /^(entry|exit)\s+(long|short)$/i.test(r[col.type] ?? ''))) return null;
  const symbol = symbolFromName(fileName, universe);
  if (!symbol) return { trades: [], skipped: 0, format: 'TradingView strategy', needsSymbol: true };
  const order = dateOrder(rows.slice(1).map((r) => r[col.time]));
  const byNo = new Map();
  for (const r of rows.slice(1)) {
    const m = /^(entry|exit)\s+(long|short)$/i.exec(r[col.type] ?? '');
    if (!m) continue;
    const g = byNo.get(r[col.no]) ?? {};
    g[m[1].toLowerCase()] = { side: m[2].toLowerCase() === 'short' ? 'SELL' : 'BUY', time: parseTime(r[col.time], order), price: num(r[col.price]), qty: num(r[col.qty]), pnl: num(r[col.pnl]) };
    byNo.set(r[col.no], g);
  }
  const trades = [];
  let skipped = 0;
  for (const [no, g] of byNo) {
    const { entry: e, exit: x } = g;
    if (!e || !x || !e.time || !x.time || !(e.price > 0) || !(x.price > 0)) { skipped += 1; continue; }
    trades.push(trade({
      id: idOf('TV', symbol, e.time, `${no}${e.price}`), symbol, side: e.side, entry: e.price, exit: x.price,
      openedAt: e.time, closedAt: x.time, lots: Number.isFinite(e.qty) ? e.qty : 0, pnl: Number.isFinite(x.pnl) ? x.pnl : 0,
      note: 'Imported from a TradingView Strategy Tester list of trades (no stop in the file, so no R).',
    }));
  }
  return { trades, skipped, format: 'TradingView strategy' };
}

// ── TradingView Paper Trading order history ──────────────────────────────────
// P&L is worked out from fill prices: in USD when the quote currency is USD,
// converted at the exit price when the base is USD (USD/JPY), else left at 0.
function usdPnl(symbol, side, entry, exit, qty) {
  const move = (exit - entry) * (side === 'SELL' ? -1 : 1) * qty;
  const [base, quote] = symbol.split('/');
  if (!quote || quote === 'USD' || quote === 'USDT' || quote === 'USDC') return move;
  if (base === 'USD') return move / exit;
  return 0;
}

function tvPaper(rows, { universe }) {
  const head = rows[0].map(norm);
  const find = (...n) => head.findIndex((h) => n.includes(h));
  const col = {
    symbol: find('symbol'), side: find('side'), qty: find('qty', 'quantity'), fill: find('fillprice', 'avgfillprice'),
    status: find('status'), time: find('closingtime', 'filltime', 'time', 'placingtime'),
    commission: find('commission'),
  };
  if (col.symbol < 0 || col.side < 0 || col.qty < 0 || col.fill < 0 || col.time < 0) return null;
  const order = dateOrder(rows.slice(1).map((r) => r[col.time]));
  const fills = rows.slice(1)
    .filter((r) => col.status < 0 || /fill/i.test(r[col.status] ?? ''))
    .map((r) => ({
      symbol: appSymbol(r[col.symbol], universe), buy: /^buy/i.test(r[col.side] ?? ''), qty: Math.abs(num(r[col.qty])),
      price: num(r[col.fill]), time: parseTime(r[col.time], order), fee: col.commission >= 0 ? Math.abs(num(r[col.commission])) || 0 : 0,
    }))
    .filter((f) => f.qty > 0 && f.price > 0 && f.time)
    .sort((a, b) => a.time - b.time);
  const open = new Map(); // symbol → { pos, side, cost, qtyIn, valueIn, qtyOut, valueOut, max, fees, openedAt }
  const trades = [];
  for (const f of fills) {
    let p = open.get(f.symbol);
    let left = f.qty;
    while (left > 1e-12) {
      if (!p) {
        p = { pos: 0, side: f.buy ? 'BUY' : 'SELL', qtyIn: 0, valueIn: 0, qtyOut: 0, valueOut: 0, fees: 0, openedAt: f.time };
        open.set(f.symbol, p);
      }
      const adds = (p.side === 'BUY') === f.buy;
      if (adds) {
        p.pos += left; p.qtyIn += left; p.valueIn += left * f.price; p.fees += f.fee; left = 0;
      } else {
        const take = Math.min(left, p.pos);
        p.pos -= take; p.qtyOut += take; p.valueOut += take * f.price; p.fees += f.fee * (take / f.qty); left -= take;
        if (p.pos <= 1e-12) {
          const entry = p.valueIn / p.qtyIn;
          const exit = p.valueOut / p.qtyOut;
          trades.push(trade({
            id: idOf('TVP', f.symbol, p.openedAt, entry.toFixed(6)), symbol: f.symbol, side: p.side, entry: +entry.toPrecision(10), exit: +exit.toPrecision(10),
            openedAt: p.openedAt, closedAt: f.time, lots: p.qtyIn, pnl: usdPnl(f.symbol, p.side, entry, exit, p.qtyIn) - p.fees,
            note: 'Imported from TradingView Paper Trading (fills paired flat to flat; no stop in the file, so no R).',
          }));
          open.delete(f.symbol);
          p = null;
        }
      }
    }
  }
  return { trades, skipped: [...open.values()].length, format: 'TradingView paper trading' };
}

// ── One row per trade (cTrader, FX Replay, spreadsheets) ─────────────────────
const ALIASES = {
  symbol: ['symbol', 'pair', 'instrument', 'ticker', 'market', 'asset'],
  side: ['side', 'direction', 'openingdirection', 'type', 'tradetype', 'action', 'position', 'buysell'],
  openTime: ['opentime', 'openingtime', 'opentimeutc', 'openingtimeutc', 'entrytime', 'entrydate', 'opendate', 'entrydatetime', 'timeopened', 'opened'],
  closeTime: ['closetime', 'closingtime', 'closetimeutc', 'closingtimeutc', 'exittime', 'exitdate', 'closedate', 'exitdatetime', 'timeclosed', 'closed'],
  entry: ['entryprice', 'openprice', 'openingprice', 'entry', 'priceopen', 'open'],
  exit: ['closingprice', 'closeprice', 'exitprice', 'exit', 'priceclose', 'close'],
  sl: ['sl', 'stoploss', 'stop', 'stopprice'],
  tp: ['tp', 'takeprofit', 'target', 'targetprice'],
  volume: ['volume', 'lots', 'lotsize', 'lot', 'quantity', 'qty', 'closingquantity', 'size', 'units'],
  pnl: ['net', 'netusd', 'netprofit', 'netpnl', 'pnl', 'profit', 'profitusd', 'result', 'gross', 'grossusd', 'realizedpnl'],
};

function oneRowPerTrade(rows, { universe }) {
  const head = rows[0].map(norm);
  const col = Object.fromEntries(Object.entries(ALIASES).map(([k, names]) => [k, names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1]));
  if (['symbol', 'side', 'openTime', 'closeTime', 'entry', 'exit'].some((k) => col[k] < 0)) return null;
  const order = dateOrder(rows.slice(1).flatMap((r) => [r[col.openTime], r[col.closeTime]]));
  const comma = commaDecimals(rows, col.entry);
  const trades = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const sideText = String(r[col.side] ?? '').toLowerCase();
    const side = /^(buy|long)/.test(sideText) ? 'BUY' : /^(sell|short)/.test(sideText) ? 'SELL' : null;
    const openedAt = parseTime(r[col.openTime], order);
    const closedAt = parseTime(r[col.closeTime], order);
    const entry = num(r[col.entry], comma);
    const exit = num(r[col.exit], comma);
    if (!side || !openedAt || !closedAt || !(entry > 0) || !(exit > 0)) { skipped += 1; continue; }
    const symbol = appSymbol(r[col.symbol], universe);
    const opt = (k) => (col[k] >= 0 && Number.isFinite(num(r[col[k]], comma)) ? num(r[col[k]], comma) : 0);
    trades.push(trade({
      id: idOf('FI', symbol, openedAt, entry), symbol, side, entry, exit, openedAt, closedAt,
      lots: opt('volume'), sl: Math.abs(opt('sl')), tp: Math.abs(opt('tp')),
      pnl: col.pnl >= 0 ? opt('pnl') : usdPnl(symbol, side, entry, exit, opt('volume')),
      note: 'Imported from a trade file (times read as UTC).',
    }));
  }
  return { trades, skipped, format: 'trade list' };
}

// → { trades, skipped, format, needsSymbol? }; format null when nothing matched.
export function parseTradeFile(text, { universe = [], fileName = '' } = {}) {
  const mt = parseMtHistory(text, { universe });
  if (mt.trades.length) return { ...mt, format: 'MetaTrader' };
  const rows = csvRows(text);
  if (rows.length < 2) return { trades: [], skipped: 0, format: null };
  for (const parse of [tvStrategy, tvPaper, oneRowPerTrade]) {
    const out = parse(rows, { universe, fileName });
    if (out && (out.trades.length || out.needsSymbol)) return out;
  }
  return { trades: [], skipped: 0, format: null };
}

export const IMPORTED_SOURCES = [IMPORT_SOURCE, FILE_SOURCE];
