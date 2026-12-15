// ── Drawings through the bridge's archive ────────────────────────────────────
// Every 10 s: pull the rows the archive took since the last pull, then push the
// local rows it does not have. The archive is the committed database, so a
// collaborator's drawings arrive with a git pull; the pull cursor is the
// archive's own stored time, so those rows (which keep the collaborator's
// older edit times) are still picked up. A bridge that is down changes nothing
// here: the drawings stay in this browser and go up on a later pass.

import { markSynced, mergeRemote, unsynced } from './drawingsStore';
import { loadSettings } from './settings';
import { fetchJson } from '../utils/http';

const SYNC_MS = 10_000;
const PUSH_CHUNK = 500;
const MAX_PAGES = 10; // a first pull of a big archive spreads over passes

const bridgeUrl = () => (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');

// The archive's stored time of the last row pulled. From 0 each session: a pull
// only ever replaces a local copy with a newer one.
let pulledUpTo = 0;
let busy = false;

export async function syncDrawings() {
  if (busy) return;
  busy = true;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await fetchJson(`${bridgeUrl()}/api/drawings?since=${pulledUpTo}`);
      if (!r?.ok || !Array.isArray(r.drawings)) return;
      mergeRemote(r.drawings);
      for (const d of r.drawings) pulledUpTo = Math.max(pulledUpTo, Number(d.storedAt) || 0);
      if (!r.more) break;
    }
    const mine = unsynced();
    for (let i = 0; i < mine.length; i += PUSH_CHUNK) {
      const chunk = mine.slice(i, i + PUSH_CHUNK);
      const w = await fetchJson(`${bridgeUrl()}/api/drawings`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ drawings: chunk }),
      });
      if (!w?.ok) return;
      markSynced(chunk);
    }
  } catch {
    /* bridge offline: retried on the next pass */
  } finally {
    busy = false;
  }
}

export function startDrawingSync() {
  void syncDrawings();
  const id = setInterval(() => { void syncDrawings(); }, SYNC_MS);
  return () => clearInterval(id);
}

// Tests only.
export const resetDrawingSync = () => { pulledUpTo = 0; busy = false; };
