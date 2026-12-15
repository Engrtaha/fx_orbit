import { beforeEach, describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';
import {
  DRAWINGS_KEY, addDrawing, applyTemplate, cloneDrawing, deleteTemplate, getTemplates, saveTemplate, allDrawings, clearDrawings, getDrawings, markSynced, mergeRemote, removeDrawing,
  redoDrawing, removeDrawings, resetDrawingsCache, setFibDefaults, subscribeDrawings, undoDrawing, unsynced, updateDrawing,
} from '../src/data/drawingsStore.js';

const pts = [{ time: 1, price: 2 }, { time: 3, price: 4 }];

beforeEach(() => {
  seedStorage({});
  resetDrawingsCache();
});

describe('drawings store', () => {
  it('reads drawings saved by the first version (no symbol, no timestamps)', () => {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({
      'EUR/USD': [{ id: 'D-old', type: 'ray', points: pts }, { id: 'bad', type: 'pentagram', points: [] }],
    }));
    resetDrawingsCache();
    expect(getDrawings('EUR/USD')).toEqual([{ id: 'D-old', symbol: 'EUR/USD', type: 'ray', points: pts, createdAt: 0, updatedAt: 0 }]);
  });

  it('adds, edits and deletes per symbol, telling subscribers each time', () => {
    let calls = 0;
    const stop = subscribeDrawings(() => { calls += 1; });
    const a = addDrawing('EUR/USD', { type: 'trendline', points: pts });
    addDrawing('XAU/USD', { type: 'hline', points: [pts[0]] });
    expect(getDrawings('EUR/USD').map((d) => d.id)).toEqual([a.id]);
    expect(allDrawings()).toHaveLength(2);
    updateDrawing('EUR/USD', a.id, { alert: { armed: true } });
    expect(getDrawings('EUR/USD')[0].alert).toEqual({ armed: true });
    expect(updateDrawing('EUR/USD', a.id, { points: [pts[0]] })).toBeNull(); // would break it: refused
    removeDrawing('EUR/USD', a.id);
    expect(getDrawings('EUR/USD')).toEqual([]);
    stop();
    expect(calls).toBe(4);
    // Saved for the next visit, the delete as a tombstone.
    const saved = JSON.parse(localStorage.getItem(DRAWINGS_KEY));
    expect(saved['EUR/USD'][0]).toMatchObject({ id: a.id, deleted: true });
  });

  it('undoes and redoes every kind of change, one step at a time', () => {
    const sym = 'UNDO/1';
    addDrawing(sym, { id: 'D-1', type: 'trendline', points: pts });
    addDrawing(sym, { id: 'D-2', type: 'rectangle', points: pts });
    updateDrawing(sym, 'D-1', { points: [pts[1], pts[0]] }); // a move is a step too
    const ids = () => getDrawings(sym).map((d) => d.id);
    expect(undoDrawing(sym)).toBe(true);
    expect(getDrawings(sym)[0].points).toEqual(pts); // the move is undone
    expect(undoDrawing(sym)).toBe(true);
    expect(ids()).toEqual(['D-1']); // the rectangle is gone
    expect(redoDrawing(sym)).toBe(true);
    expect(ids()).toEqual(['D-1', 'D-2']); // and back
    clearDrawings(sym);
    expect(ids()).toEqual([]);
    expect(undoDrawing(sym)).toBe(true);
    expect(ids()).toEqual(['D-1', 'D-2']); // a clear is undone in one step
    // A restored row is a new edit: the sync pushes it.
    expect(unsynced().some((d) => d.id === 'D-2' && !d.deleted)).toBe(true);
  });

  it('records many quick edits to one drawing as one step; alerts firing are not recorded', () => {
    const sym = 'UNDO/2';
    addDrawing(sym, { id: 'N-1', type: 'text', points: [pts[0]], text: '' });
    for (const text of ['a', 'ab', 'abc']) updateDrawing(sym, 'N-1', { text });
    updateDrawing(sym, 'N-1', { text: 'abc' }, { history: false });
    expect(undoDrawing(sym)).toBe(true);
    expect(getDrawings(sym)[0].text).toBe(''); // the typing undone together
    expect(undoDrawing(sym)).toBe(true);
    expect(getDrawings(sym)).toEqual([]);
    expect(undoDrawing(sym)).toBe(false);
  });

  it('moves and deletes a multi-selection in one step', () => {
    const sym = 'UNDO/3';
    addDrawing(sym, { id: 'M-1', type: 'hline', points: [pts[0]] });
    addDrawing(sym, { id: 'M-2', type: 'hline', points: [pts[1]] });
    removeDrawings(sym, ['M-1', 'M-2', 'gone']);
    expect(getDrawings(sym)).toEqual([]);
    expect(undoDrawing(sym)).toBe(true);
    expect(getDrawings(sym).map((d) => d.id)).toEqual(['M-1', 'M-2']);
  });

  it('merges rows from the archive: the newer copy wins, deletes included', () => {
    const mine = addDrawing('EUR/USD', { id: 'D-mine', type: 'trendline', points: pts });
    const n = mergeRemote([
      { id: 'D-new', symbol: 'GBP/USD', type: 'hline', points: [pts[0]], createdAt: 5, updatedAt: 5 },
      { ...mine, points: [pts[1], pts[0]], updatedAt: mine.updatedAt - 1 }, // older: ignored
      { id: 'junk', symbol: 'X', type: 'nope', points: [] },
    ]);
    expect(n).toBe(1);
    expect(getDrawings('GBP/USD').map((d) => d.id)).toEqual(['D-new']);
    expect(getDrawings('EUR/USD')[0].points).toEqual(pts);
    mergeRemote([{ ...mine, deleted: true, updatedAt: mine.updatedAt + 1 }]);
    expect(getDrawings('EUR/USD')).toEqual([]);
    expect(unsynced()).toEqual([]); // rows from the archive, the delete included, are not pushed back
  });

  it('knows what the archive lacks by a flag, not by clocks', () => {
    localStorage.setItem(DRAWINGS_KEY, JSON.stringify({ 'EUR/USD': [{ id: 'D-old', type: 'ray', points: pts }] }));
    resetDrawingsCache();
    expect(unsynced().map((d) => d.id)).toEqual(['D-old']); // saved before sync existed: goes up, updatedAt 0 or not
    const sent = unsynced();
    markSynced(sent);
    expect(unsynced()).toEqual([]);
    resetDrawingsCache(); // the flag survives a reload
    expect(unsynced()).toEqual([]);
    updateDrawing('EUR/USD', 'D-old', { points: [pts[1], pts[0]] });
    expect(unsynced().map((d) => d.id)).toEqual(['D-old']); // edited: up again
    // Edited again while a push was in flight: the newer version stays unsynced.
    const inFlight = unsynced();
    updateDrawing('EUR/USD', 'D-old', { points: pts, updatedAt: 0 });
    const newer = getDrawings('EUR/USD')[0];
    markSynced(inFlight.map((d) => ({ ...d, updatedAt: newer.updatedAt - 1 })));
    expect(unsynced().map((d) => d.id)).toEqual(['D-old']);
  });

  it('starts new Fib drawings on the saved default levels', () => {
    expect(addDrawing('EUR/USD', { type: 'fib', points: pts }).levels).toContain(0.618);
    setFibDefaults('fib', [0, 0.5, 1]);
    expect(addDrawing('EUR/USD', { type: 'fib', points: pts }).levels).toEqual([0, 0.5, 1]);
    expect(addDrawing('EUR/USD', { type: 'fibCircle', points: pts }).levels).toContain(2.618); // the other tool keeps its own
    expect(addDrawing('EUR/USD', { type: 'fib', points: pts, levels: [0.25] }).levels).toEqual([0.25]);
  });

  it('saves a drawing\'s look and settings as a named template, per tool, and applies it', () => {
    const fib = addDrawing('EUR/USD', { type: 'fib', points: pts, color: '#FF0000', width: 3, dash: 'dotted', levels: [0, 0.5, 1] });
    expect(fib).toMatchObject({ color: '#ff0000', width: 3, dash: 'dotted' });
    expect(saveTemplate(fib, '  Swing levels  ')).toBe('Swing levels');
    expect(getTemplates('fib')).toEqual({ 'Swing levels': { color: '#ff0000', width: 3, dash: 'dotted', levels: [0, 0.5, 1] } });
    expect(getTemplates('trendline')).toEqual({}); // per tool
    expect(saveTemplate(fib, '   ')).toBeNull();
    const plain = addDrawing('EUR/USD', { type: 'fib', points: pts });
    const applied = applyTemplate('EUR/USD', plain.id, getTemplates('fib')['Swing levels']);
    expect(applied).toMatchObject({ color: '#ff0000', width: 3, dash: 'dotted', levels: [0, 0.5, 1], points: pts });
    // A template without a style puts the tool's own look back.
    saveTemplate({ type: 'fib', levels: [0.5] }, 'Half only');
    expect(applyTemplate('EUR/USD', plain.id, getTemplates('fib')['Half only'])).not.toHaveProperty('color');
    deleteTemplate('fib', 'Swing levels');
    expect(Object.keys(getTemplates('fib'))).toEqual(['Half only']);
  });

  it('drops a bad colour, width or style instead of drawing it', () => {
    const d = addDrawing('EUR/USD', { type: 'trendline', points: pts, color: 'red', width: 9, dash: 'wavy' });
    expect(d).not.toHaveProperty('color');
    expect(d).not.toHaveProperty('width');
    expect(d).not.toHaveProperty('dash');
  });

  it('hides, locks and clones a drawing; a clone has its own id and no alert', () => {
    const d = addDrawing('EUR/USD', { type: 'hline', points: [{ time: 1, price: 2 }], color: '#ff0000', alert: { armed: true } });
    const h = updateDrawing('EUR/USD', d.id, { hidden: true, locked: true });
    expect(h).toMatchObject({ hidden: true, locked: true, alert: { armed: true } });
    expect(updateDrawing('EUR/USD', d.id, { hidden: false })).not.toHaveProperty('hidden');
    const c = cloneDrawing('EUR/USD', d.id);
    expect(c.id).not.toBe(d.id);
    expect(c).toMatchObject({ type: 'hline', color: '#ff0000', points: d.points });
    expect(c).not.toHaveProperty('alert');
    expect(c).not.toHaveProperty('locked');
    expect(getDrawings('EUR/USD')).toHaveLength(2);
    expect(cloneDrawing('EUR/USD', 'nope')).toBeNull();
  });
});
