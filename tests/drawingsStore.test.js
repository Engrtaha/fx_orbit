import { beforeEach, describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';
import {
  DRAWINGS_KEY, addDrawing, allDrawings, clearDrawings, getDrawings, markSynced, mergeRemote, removeDrawing,
  resetDrawingsCache, setFibDefaults, subscribeDrawings, undoDrawing, unsynced, updateDrawing,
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

  it('undoes the newest drawing and clears a symbol', () => {
    addDrawing('EUR/USD', { id: 'D-1', type: 'trendline', points: pts });
    addDrawing('EUR/USD', { id: 'D-2', type: 'rectangle', points: pts });
    updateDrawing('EUR/USD', 'D-1', { points: [pts[1], pts[0]] }); // an edit does not make it the newest
    expect(undoDrawing('EUR/USD').id).toBe('D-2');
    expect(getDrawings('EUR/USD').map((d) => d.id)).toEqual(['D-1']);
    clearDrawings('EUR/USD');
    expect(getDrawings('EUR/USD')).toEqual([]);
    expect(undoDrawing('EUR/USD')).toBeNull();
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
});
