// ── Chart drawings: one store for every chart, alert and the bridge sync ────
// Drawings live here, not inside a chart: two charts on one symbol see the same
// drawings, the alert watcher reads them with no chart open, and the bridge
// sync (drawingSync.js) shares them through the archive. A delete is kept as a
// tombstone ({deleted: true}) so the sync can pass it on instead of the other
// side bringing the drawing back. `synced: true` marks a row the archive
// already has; any local edit drops it (cleanDrawing does not keep it), which
// is how the sync knows what to push, whatever the clocks say.

import { FIB_DEFAULTS, TOOLS, cleanDrawing, cleanLevels, templateOf } from '../utils/drawings';

export const DRAWINGS_KEY = 'fxorbit-drawings';
const MAX_PER_SYMBOL = 200;
const TOMBSTONE_MS = 30 * 86400_000;

let all = null; // { symbol: [drawing, tombstones included] }
const listeners = new Set();

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAWINGS_KEY)) ?? {};
    const out = {};
    for (const [sym, list] of Object.entries(raw)) {
      if (!Array.isArray(list)) continue;
      out[sym] = list.map((d) => {
        const c = cleanDrawing(d, sym);
        if (c && d.synced) c.synced = true;
        return c;
      }).filter(Boolean);
    }
    return out;
  } catch {
    return {};
  }
}

const store = () => (all ??= read());

function write() {
  const cutoff = Date.now() - TOMBSTONE_MS;
  for (const sym of Object.keys(all)) {
    const kept = all[sym].filter((d) => !d.deleted || d.updatedAt > cutoff);
    const live = kept.filter((d) => !d.deleted);
    // The cap counts drawings, not tombstones; the oldest drawings go first.
    const drop = new Set(live.slice(0, Math.max(0, live.length - MAX_PER_SYMBOL)).map((d) => d.id));
    all[sym] = kept.filter((d) => !drop.has(d.id));
  }
  try {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify(all));
  } catch { /* storage full or blocked: drawings stay for this session */ }
  for (const fn of listeners) fn();
}

// Another tab changed them.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== DRAWINGS_KEY) return;
    all = null;
    for (const fn of listeners) fn();
  });
}

export function subscribeDrawings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The drawings on one symbol, oldest first (tombstones left out).
export const getDrawings = (symbol) => (store()[symbol] ?? []).filter((d) => !d.deleted);

// Every drawing on every symbol (tombstones left out).
export const allDrawings = () => Object.values(store()).flat().filter((d) => !d.deleted);

export const newDrawingId = () => `D-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// The levels a new Fib drawing starts with: the trader's saved default, else
// the standard set.
const FIB_KEY = 'fxorbit-fib-defaults';
export function getFibDefaults(type) {
  try {
    return cleanLevels(JSON.parse(localStorage.getItem(FIB_KEY))?.[type]) ?? FIB_DEFAULTS[type];
  } catch {
    return FIB_DEFAULTS[type];
  }
}
export function setFibDefaults(type, levels) {
  try {
    const all = JSON.parse(localStorage.getItem(FIB_KEY)) ?? {};
    all[type] = cleanLevels(levels) ?? undefined;
    localStorage.setItem(FIB_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the standard levels stay */ }
}

// ── Templates: a drawing's look and settings saved under a name, per tool ───
const TEMPLATES_KEY = 'fxorbit-drawing-templates';
const MAX_TEMPLATES = 30;
const readTemplates = () => {
  try { return JSON.parse(localStorage.getItem(TEMPLATES_KEY)) ?? {}; } catch { return {}; }
};

// { name: settings } for one tool, names in the order saved.
export function getTemplates(type) {
  const t = readTemplates()[type];
  return t && typeof t === 'object' && !Array.isArray(t) ? t : {};
}

// Saves (or overwrites) the template `name` from drawing `d`. Returns the
// cleaned name, or null for an empty name or a full list.
export function saveTemplate(d, name) {
  const n = String(name ?? '').trim().slice(0, 40);
  if (!n || !TOOLS[d?.type]) return null;
  const all = readTemplates();
  const mine = { ...(all[d.type] ?? {}) };
  if (!(n in mine) && Object.keys(mine).length >= MAX_TEMPLATES) return null;
  mine[n] = templateOf(d);
  all[d.type] = mine;
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(all)); } catch { return null; }
  return n;
}

export function deleteTemplate(type, name) {
  const all = readTemplates();
  if (!all[type]) return;
  delete all[type][name];
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}

// Puts a template onto a drawing (through cleanDrawing, so a bad saved value
// is dropped, not drawn). A style the template does not set goes back to the
// tool's own.
export function applyTemplate(symbol, id, settings) {
  return updateDrawing(symbol, id, { color: undefined, width: undefined, dash: undefined, ...settings });
}

// ── Undo / redo ─────────────────────────────────────────────────────────────
// Per symbol, the drawings as they were before each change made here (adding,
// moving, styling, deleting, clearing). Undo puts them back by writing them
// again with a new updatedAt, so the bridge sync carries an undo to the
// archive like any other edit. An alert firing is not a change of yours and is
// not recorded. Quick repeats of the same edit (typing a note, nudging the same
// line) count as one step. Memory only: a reload starts a new history.
const HISTORY_STEPS = 50;
const COALESCE_MS = 1500;
const past = new Map(); // symbol -> [snapshot]
const future = new Map();
let lastStep = { key: '', at: 0 };

const snapshot = (symbol) => (store()[symbol] ?? []).filter((d) => !d.deleted);
const same = (a, b) => JSON.stringify({ ...a, updatedAt: 0, synced: 0 }) === JSON.stringify({ ...b, updatedAt: 0, synced: 0 });

function remember(symbol, key = '') {
  const now = Date.now();
  if (key && key === lastStep.key && now - lastStep.at < COALESCE_MS) { lastStep.at = now; return; }
  lastStep = { key, at: now };
  const steps = past.get(symbol) ?? [];
  steps.push(snapshot(symbol));
  if (steps.length > HISTORY_STEPS) steps.shift();
  past.set(symbol, steps);
  future.set(symbol, []);
}

// Make the symbol's drawings what they were in `snap`.
function restore(symbol, snap) {
  const now = Date.now();
  const s = store();
  const want = new Map(snap.map((d) => [d.id, d]));
  const out = (s[symbol] ?? []).map((d) => {
    const w = want.get(d.id);
    want.delete(d.id);
    if (w) return !d.deleted && same(d, w) ? d : cleanDrawing({ ...w, updatedAt: now }, symbol);
    return d.deleted ? d : { ...d, deleted: true, alert: undefined, updatedAt: now, synced: undefined };
  });
  for (const w of want.values()) out.push(cleanDrawing({ ...w, updatedAt: now }, symbol));
  s[symbol] = out.filter(Boolean);
  write();
}

const step = (from, to) => (symbol) => {
  const steps = from.get(symbol);
  if (!steps?.length) return false;
  to.set(symbol, [...(to.get(symbol) ?? []), snapshot(symbol)]);
  restore(symbol, steps.pop());
  lastStep = { key: '', at: 0 };
  return true;
};
// Undo the last change on the symbol / redo the last undo. false when none.
export const undoDrawing = step(past, future);
export const redoDrawing = step(future, past);
export const canUndo = (symbol) => !!past.get(symbol)?.length;
export const canRedo = (symbol) => !!future.get(symbol)?.length;

export function addDrawing(symbol, d) {
  const now = Date.now();
  const levels = FIB_DEFAULTS[d.type] && !d.levels ? { levels: getFibDefaults(d.type) } : {};
  const clean = cleanDrawing({ ...d, ...levels, id: d.id ?? newDrawingId(), symbol, createdAt: now, updatedAt: now }, symbol);
  if (!clean) return null;
  remember(symbol);
  const s = store();
  s[symbol] = [...(s[symbol] ?? []), clean];
  write();
  return clean;
}

// A copy of a drawing on top of it, with its own id, no alert, and unlocked
// (a locked copy on top of the original could never be dragged off it).
export function cloneDrawing(symbol, id) {
  const d = getDrawings(symbol).find((x) => x.id === id);
  if (!d) return null;
  const { id: _id, alert: _alert, hidden: _hidden, locked: _locked, createdAt: _c, updatedAt: _u, synced: _s, ...rest } = d;
  return addDrawing(symbol, rest);
}

// history: false for changes that are not the user's (an alert firing).
export function updateDrawing(symbol, id, patch, { history = true } = {}) {
  return updateDrawings(symbol, [{ id, patch }], { history })[0] ?? null;
}

// Several drawings in one step (moving or deleting a multi-selection).
// Returns the updated drawings; ids that are gone or edits that would break a
// drawing are skipped.
export function updateDrawings(symbol, edits, { history = true } = {}) {
  const s = store();
  const list = s[symbol] ?? [];
  const now = Date.now();
  const next = new Map();
  for (const { id, patch } of edits) {
    const d = list.find((x) => x.id === id && !x.deleted);
    const c = d ? cleanDrawing({ ...d, ...patch, id, symbol, updatedAt: now }, symbol) : null;
    if (c) next.set(id, c);
  }
  if (!next.size) return [];
  if (history) remember(symbol, edits.length === 1 ? `${edits[0].id}:${Object.keys(edits[0].patch).sort().join()}` : '');
  s[symbol] = list.map((d) => next.get(d.id) ?? d);
  write();
  return [...next.values()];
}

export const removeDrawing = (symbol, id) => updateDrawing(symbol, id, { deleted: true, alert: null });
export const removeDrawings = (symbol, ids) => updateDrawings(symbol, ids.map((id) => ({ id, patch: { deleted: true, alert: null } })));

export function clearDrawings(symbol) {
  const now = Date.now();
  if (snapshot(symbol).length) remember(symbol);
  const s = store();
  s[symbol] = (s[symbol] ?? []).map((d) => (d.deleted ? d : { ...d, deleted: true, alert: undefined, updatedAt: now }));
  write();
}

// ── For the bridge sync ─────────────────────────────────────────────────────
// Rows the archive does not have yet: edits, new drawings and deletes made here.
export const unsynced = () => Object.values(store()).flat().filter((d) => !d.synced);

// The archive took these rows. One edited again during the push keeps its new
// version unsynced (its updatedAt no longer matches).
export function markSynced(rows) {
  const s = store();
  const sent = new Map(rows.map((r) => [r.id, r.updatedAt]));
  let n = 0;
  for (const sym of Object.keys(s)) {
    s[sym] = s[sym].map((d) => {
      if (d.synced || sent.get(d.id) !== d.updatedAt) return d;
      n += 1;
      return { ...d, synced: true };
    });
  }
  if (n) write();
}

// Rows from the archive: each replaces the local copy only when it is newer, so
// an edit made here while the bridge was down is not overwritten. Returns how
// many changed.
export function mergeRemote(rows) {
  const s = store();
  let changed = 0;
  for (const row of rows ?? []) {
    const d = cleanDrawing(row);
    if (!d) continue;
    d.synced = true;
    const list = s[d.symbol] ?? [];
    const k = list.findIndex((x) => x.id === d.id);
    if (k >= 0 && list[k].updatedAt >= d.updatedAt) continue;
    s[d.symbol] = k >= 0 ? list.map((x, i) => (i === k ? d : x)) : [...list, d];
    changed += 1;
  }
  if (changed) write();
  return changed;
}

// Tests only: forget the in-memory copy so the next read comes from storage.
export const resetDrawingsCache = () => { all = null; };
