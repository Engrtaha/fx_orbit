// ── MetaTrader history import ────────────────────────────────────────────────
// Reads closed positions from a MetaTrader 5 "Trade History Report" (HTML),
// a MetaTrader 4 detailed statement (HTML) or a CSV with the same column
// names, into the app's trade shape. Imported trades carry source
// 'MT5 Import': journal and statistics material only, never the paper balance
// (settings.EXTERNAL_SOURCES). Report times are the broker's server time,
// read as UTC.

export const IMPORT_SOURCE = 'MT5 Import';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const cellText = (html) => html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, e) => ENT[e.toLowerCase()])
  .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch { return m; } })
  .replace(/\s+/g, ' ')
  .trim();

// Rows of cells from an HTML table dump or a delimited text file.
function rowsOf(text) {
  if (/<t[dr][\s>]/i.test(text)) {
    return [...text.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cellText(c[1])));
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const sep = [';', '\t', ','].find((d) => (lines[0] ?? '').includes(d)) ?? ',';
  return lines.map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim()));
}

const norm = (h) => h.toLowerCase().replace(/[^a-z]/g, '');

// Column positions from a header row; the first Time/Price are the open, the
// second the close (both reports repeat the names).
function headerMap(cells) {
  const names = cells.map(norm);
  const all = (n) => names.reduce((a, x, i) => (x === n ? [...a, i] : a), []);
  const one = (...n) => names.findIndex((x) => n.includes(x));
  const times = [...all('time'), ...all('opentime'), ...all('closetime')].sort((a, b) => a - b);
  const prices = all('price');
  const map = {
    id: one('position', 'ticket', 'order'),
    symbol: one('symbol', 'item'),
    type: one('type'),
    volume: one('volume', 'size', 'lots'),
    sl: one('sl'),
    tp: one('tp'),
    commission: one('commission'),
    swap: one('swap'),
    profit: one('profit'),
    openTime: times[0] ?? -1,
    closeTime: times[1] ?? -1,
    openPrice: prices[0] ?? -1,
    closePrice: prices[1] ?? -1,
  };
  return map.symbol >= 0 && map.type >= 0 && map.volume >= 0 && map.profit >= 0 && map.openPrice >= 0 ? map : null;
}

// "2026.12.01 10:15:30" (server time) as epoch ms, read as UTC.
const mtTime = (v) => {
  const m = /^(\d{4})[.-](\d{2})[.-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(v ?? '').trim());
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) : null;
};
const num = (v) => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(/,(?=\d{3}\b)/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// Broker symbol → app symbol: EURUSD.m → EUR/USD; anything matching a catalog
// symbol once punctuation is dropped (US100.cash → US100); else as written.
export function mtSymbol(raw, universe = []) {
  const s = String(raw ?? '').toUpperCase().trim();
  const bare = s.replace(/[^A-Z0-9]/g, '');
  const known = universe.find((d) => bare.startsWith(d.symbol.replace(/[^A-Z0-9]/g, '')));
  if (known) return known.symbol;
  const fx = /^([A-Z]{3})([A-Z]{3})/.exec(bare);
  return fx ? `${fx[1]}/${fx[2]}` : s;
}

export function parseMtHistory(text, { universe = [] } = {}) {
  const rows = rowsOf(String(text ?? ''));
  const trades = [];
  let map = null;
  let skipped = 0;
  for (const cells of rows) {
    const head = headerMap(cells);
    if (head) { map = head; continue; }
    if (!map) continue;
    // A section title ("Orders", "Deals") ends the positions table.
    if (cells.length <= 2) { if (trades.length) map = null; continue; }
    const type = String(cells[map.type] ?? '').toLowerCase();
    const side = type.startsWith('buy') ? 'BUY' : type.startsWith('sell') ? 'SELL' : null;
    const openedAt = mtTime(cells[map.openTime]);
    const closedAt = mtTime(cells[map.closeTime]);
    const entry = num(cells[map.openPrice]);
    const exit = map.closePrice >= 0 ? num(cells[map.closePrice]) : 0;
    if (!side || !openedAt || !closedAt || !(entry > 0) || !(exit > 0)) { skipped += 1; continue; }
    const symbol = mtSymbol(cells[map.symbol], universe);
    const id = String(cells[map.id] ?? '').replace(/\D/g, '') || `${openedAt.toString(36)}${symbol.replace(/\W/g, '')}`;
    trades.push({
      id: `MT-${id}`,
      symbol,
      side,
      status: 'closed',
      source: IMPORT_SOURCE,
      lots: num(cells[map.volume]),
      entry,
      sl: map.sl >= 0 ? num(cells[map.sl]) : 0,
      tp: map.tp >= 0 ? num(cells[map.tp]) : 0,
      exit,
      pips: 0,
      pnl: +(num(cells[map.profit]) + (map.commission >= 0 ? num(cells[map.commission]) : 0) + (map.swap >= 0 ? num(cells[map.swap]) : 0)).toFixed(2),
      exitReason: 'Imported',
      openedAt,
      closedAt,
      note: 'Imported from a MetaTrader statement (server time read as UTC).',
    });
  }
  return { trades, skipped };
}

// MT5 saves its HTML report as UTF-16 with a byte-order mark.
export function decodeReport(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  return new TextDecoder('utf-8').decode(b);
}
