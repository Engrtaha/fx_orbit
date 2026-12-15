import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';
import { addDrawing, getDrawings, resetDrawingsCache, unsynced } from '../src/data/drawingsStore.js';
import { resetDrawingSync, syncDrawings } from '../src/data/drawingSync.js';

const pts = [{ time: 1, price: 2 }, { time: 3, price: 4 }];

// A stand-in bridge: rows with the archive's stored time, the newer edit wins.
function fakeBridge() {
  const rows = new Map();
  let clock = 1_000;
  const api = {
    rows, down: false, pushes: [],
    put(d) { rows.set(d.id, { ...d, storedAt: ++clock }); },
  };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (api.down) throw new TypeError('Failed to fetch');
    const u = new URL(String(url));
    if (init?.method === 'POST') {
      const { drawings } = JSON.parse(init.body);
      api.pushes.push(drawings.map((d) => d.id));
      for (const d of drawings) if (!rows.has(d.id) || rows.get(d.id).updatedAt < d.updatedAt) api.put(d);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    const since = Number(u.searchParams.get('since'));
    const out = [...rows.values()].filter((r) => r.storedAt > since).sort((a, b) => a.storedAt - b.storedAt);
    return new Response(JSON.stringify({ ok: true, drawings: out, more: false }), { status: 200 });
  }));
  return api;
}

beforeEach(() => {
  seedStorage({});
  resetDrawingsCache();
  resetDrawingSync();
});
afterEach(() => vi.unstubAllGlobals());

describe('drawing sync', () => {
  it('pushes local drawings once, and pulls a collaborator\'s rows that keep older edit times', async () => {
    const bridge = fakeBridge();
    addDrawing('EUR/USD', { id: 'D-mine', type: 'trendline', points: pts });
    await syncDrawings();
    expect(bridge.pushes).toEqual([['D-mine']]);
    await syncDrawings();
    expect(bridge.pushes).toHaveLength(1); // nothing new: nothing sent
    // A git pull brings the student's line, edited long before this session.
    bridge.put({ id: 'D-student', symbol: 'GBP/USD', type: 'hline', points: [pts[0]], createdAt: 5, updatedAt: 5 });
    await syncDrawings();
    expect(getDrawings('GBP/USD').map((d) => d.id)).toEqual(['D-student']);
    expect(unsynced()).toEqual([]);
  });

  it('keeps everything local while the bridge is down, and sends it when it is back', async () => {
    const bridge = fakeBridge();
    bridge.down = true;
    addDrawing('EUR/USD', { id: 'D-offline', type: 'hline', points: [pts[0]] });
    await syncDrawings();
    expect(getDrawings('EUR/USD')).toHaveLength(1);
    expect(unsynced()).toHaveLength(1);
    bridge.down = false;
    await syncDrawings();
    expect(bridge.rows.has('D-offline')).toBe(true);
    expect(unsynced()).toEqual([]);
  });
});
