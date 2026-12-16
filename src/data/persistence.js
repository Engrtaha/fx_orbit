// ── FxOrbit archive sync (SQLite, via the bridge) ───────────────────────────
// Trading stays in memory in the browser; this module mirrors the trade book to
// the bridge's archive and restores it on boot, so trade history
// survives reloads instead of being regenerated. Every call degrades silently:
// an offline bridge or a stopped database must never block trading.

import { engine } from './marketEngine';
import { loadSettings } from './settings';
import { fetchJson } from '../utils/http';

const SYNC_MS = 10_000;
// The balance sums every closed trade since the account start, so the whole
// book is read back (the bridge's cap), not just the newest 500.
const LOAD_ROWS = 5000;
// Rows re-sent every pass: the newest ones plus every open trade, however old,
// so an open trade past the newest 500 is still saved when it closes.
const SYNC_ROWS = 500;
const SYNC_CHUNK = 1000;

let archiveLoaded = false;
// True once the archived book was read back this session. Pages say so while it
// is false, so a bridge that is down never looks like an empty account.
export const isArchiveLoaded = () => archiveLoaded;

const bridgeUrl = () => (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');

// What this tab can change on a trade. A trade's updatedAt (its archive
// version) moves only when one of these did, so a tab left open across a git
// pull or a script's fix re-sends the old version, and the archive refuses it.
const CHANGEABLE = ['status', 'lots', 'entry', 'sl', 'tp', 'exit', 'pips', 'pnl', 'exitReason', 'note', 'closedAt', 'maxHoldMs', 'context', 'journal'];
const signature = (t) => JSON.stringify(CHANGEABLE.map((k) => t[k] ?? null));

// Restore the archived book. Returns the row count, or null when the archive
// could not be read — a bridge that is merely down must never be told the
// browser's (possibly simulated) book is the truth.
export async function hydrateTrades() {
  try {
    const [all, open] = await Promise.all([
      fetchJson(`${bridgeUrl()}/api/trades?limit=${LOAD_ROWS}`),
      fetchJson(`${bridgeUrl()}/api/trades?status=open&limit=${LOAD_ROWS}`),
    ]);
    if (!all.ok || !Array.isArray(all.trades)) return null;
    if (all.machine) engine.machine = all.machine; // stamped on the trades this machine opens
    archiveFile = all.file ?? null;
    const rows = new Map(all.trades.map((t) => [t.id, t]));
    if (open.ok && Array.isArray(open.trades)) for (const t of open.trades) rows.set(t.id, t);
    const n = engine.loadTrades([...rows.values()]);
    for (const t of engine.getTrades()) if (rows.has(t.id)) t.syncSig = signature(t);
    // Open trades from before trades carried an owner: nothing says which machine
    // opened them, so the first to load them after updating takes them (the
    // stamp syncs; a signal's trade goes to the machine holding the signal,
    // signalEngine.tickSignals).
    if (engine.machine) {
      for (const t of engine.getTrades()) {
        if (t.status === 'open' && !t.context?.machine && t.source !== 'Trade Signal') t.context = { ...t.context, machine: engine.machine };
      }
    }
    archiveLoaded = true;
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('fxorbit-archive'));
    return n;
  } catch {
    return null;
  }
}

// The archive file this tab read (sqlite.fileStamp). A new one means git put the
// other machine's merged book in place (a pull, npm run db:sync).
let archiveFile = null;

// Takes what changed in the archive without a reload: rows newer than this tab's
// copy (a trade the other machine opened or closed) and trades deleted there.
// Returns how many trades changed, or null when the bridge could not be read.
export async function refreshFromArchive() {
  try {
    const [all, gone] = await Promise.all([
      fetchJson(`${bridgeUrl()}/api/trades?limit=${LOAD_ROWS}`),
      fetchJson(`${bridgeUrl()}/api/trades/deleted`),
    ]);
    if (!Array.isArray(all.trades)) return null;
    archiveFile = all.file ?? archiveFile;
    const mine = new Map(engine.getTrades().map((t) => [t.id, t]));
    // A closed copy beats an open one whatever the versions, as in the merge and
    // the archive's own guard (a trade never reopens).
    const newer = all.trades.filter((r) => (Number(r.updatedAt) || 0) > (Number(mine.get(r.id)?.updatedAt) || 0)
      || (r.status === 'closed' && mine.get(r.id)?.status === 'open'));
    const dropped = new Set((gone.ids ?? []).filter((id) => mine.has(id)));
    if (dropped.size) engine.trades = engine.trades.filter((t) => !dropped.has(t.id));
    if (newer.length) {
      engine.loadTrades(newer);
      const ids = new Set(newer.map((r) => r.id));
      for (const t of engine.getTrades()) if (ids.has(t.id)) t.syncSig = signature(t);
    } else if (dropped.size) {
      engine.tradesVersion += 1;
      engine.emit();
    }
    return newer.length + dropped.size;
  } catch {
    return null;
  }
}

// Removes a closed trade for good: the bridge records the id (deleted_trades)
// so no tab or merge brings it back, then this tab drops it. Throws on failure.
export async function deleteTradeForGood(id, reason) {
  const t = engine.getTrades().find((x) => x.id === id);
  if (!t || t.status !== 'closed') throw new Error('only a closed trade can be deleted');
  await fetchJson(`${bridgeUrl()}/api/trades/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, reason }),
  });
  engine.trades = engine.trades.filter((x) => x.id !== id);
  engine.tradesVersion += 1;
  engine.emit();
}

let syncing = false;

export async function syncTrades() {
  if (syncing) return;
  syncing = true;
  try {
    const book = engine.getTrades();
    // Plus any trade whose journal was edited or that was imported, however old.
    const dirty = book.filter((t) => t.syncDirty);
    const trades = [...new Map([...book.slice(0, SYNC_ROWS), ...book.filter((t) => t.status === 'open'), ...dirty]
      .map((t) => [t.id, t])).values()];
    if (!trades.length) return;
    for (const t of trades) {
      const sig = signature(t);
      if (sig !== t.syncSig) { t.syncSig = sig; t.updatedAt = Date.now(); }
    }
    // In chunks: a big MetaTrader import is more rows than one push may carry
    // (the bridge caps at 5000), and a refused push stopped all syncing.
    for (let i = 0; i < trades.length; i += SYNC_CHUNK) {
      const chunk = trades.slice(i, i + SYNC_CHUNK);
      const r = await fetchJson(`${bridgeUrl()}/api/trades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trades: chunk.map(({ syncDirty: _d, syncSig: _s, ...t }) => t) }),
      });
      for (const t of chunk) t.syncDirty = false;
      if (r?.file && archiveFile && r.file !== archiveFile) await refreshFromArchive();
      else if (r?.file) archiveFile = r.file;
    }
  } catch {
    /* bridge offline — the book stays in memory and retries on the next tick */
  } finally {
    syncing = false;
  }
}

// Read the archive back first, then keep it in step. Returns a stop function.
export function startTradeSync() {
  let timer = null;
  let hydrated = false;
  let failed = 0;
  engine.bookReady = false; // no order may fill before the open trades are known

  const tick = async () => {
    if (!hydrated) {
      if ((await hydrateTrades()) === null) {
        failed += 1;
        if (failed >= 3) engine.bookReady = true; // the archive is down: trade on without it
        return;
      }
      hydrated = true;
      engine.bookReady = true;
    }
    await syncTrades();
  };

  void tick();
  timer = setInterval(() => { void tick(); }, SYNC_MS);
  return () => {
    if (timer) clearInterval(timer);
    engine.bookReady = true;
  };
}
