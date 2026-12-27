// ── The agent team, from the app's side ──────────────────────────────────────
// The bridge's team decides (server/team.js); this turns an approved plan into
// a paper trade through engine.openTrade, so the position size, the daily loss
// stop, one trade per instrument and the news pause apply to it as to any other.

import { engine } from './marketEngine';
import { backtestCovers } from './backtest';
import { loadSettings } from './settings';
import { fetchJson } from '../utils/http';

export const TEAM_SOURCE = 'Agent Team';
// A plan Claude Code sent through the MCP server (server/team.js submit): its trades carry their own source.
export const CLAUDE_SOURCE = 'Claude Code';
// A plan is for the price it was made at: after this long it is left alone.
export const FRESH_MS = 10 * 60_000;
const POLL_MS = 20_000;

const bridgeUrl = () => (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
const post = (path, body) => fetchJson(`${bridgeUrl()}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export const teamState = () => fetchJson(`${bridgeUrl()}/api/team`);
export const askTeam = (symbol, tf, depth) => post('/api/team/run', { symbol, tf, depth });
export const setTeamAuto = (patch) => post('/api/team/auto', patch);

// The plan's levels as distances from the price now, or why it no longer holds.
export function teamOrder(d, mid, pip) {
  const dir = d.action === 'BUY' ? 1 : -1;
  const slPips = ((mid - d.sl) * dir) / pip;
  const tpPips = ((d.tp - mid) * dir) / pip;
  if (!(slPips > 0) || !(tpPips >= slPips)) return { refused: 'the price moved: the reward is now under 1x the risk' };
  return { slPips, tpPips };
}

// The armed strategy book that trades this instrument, if any. An instrument holds one
// position, so a team trade there would take fills from the book's forward test.
export const heldBy = (symbol, books) => (books ?? []).find((b) => b.armed && b.pair === symbol)?.title ?? null;

async function take(d) {
  const s = engine.states.get(d.symbol);
  // An instrument this window does not track never gets a price: say so instead of
  // leaving the plan to expire in silence.
  if (!s) {
    try { await post('/api/team/take', { id: d.id }); } catch { return; } // claim, then report
    await post('/api/team/take', { id: d.id, refused: `${d.symbol} is not switched on in the trading window (Settings, Instruments)` }).catch(() => {});
    return;
  }
  // A simulated tab never fills a trade, and a feed with no price yet cannot:
  // the plan is left for the window that can, or for the next pass.
  const mid = s?.tv ? engine.lastLivePrice(s) : null;
  if (mid == null) return;
  try { await post('/api/team/take', { id: d.id }); } catch { return; } // another window has it
  const order = teamOrder(d, mid, s.pip);
  const book = heldBy(d.symbol, engine.strategies);
  const why = (book ? `${d.symbol} is left to the armed strategy book "${book}"` : null)
    ?? engine.entryRefusal(d.symbol, d.action, TEAM_SOURCE) ?? order.refused;
  const trade = why ? null : engine.openTrade({
    symbol: d.symbol, side: d.action, source: d.by === CLAUDE_SOURCE ? CLAUDE_SOURCE : TEAM_SOURCE, slPips: order.slPips, tpPips: order.tpPips,
    note: d.rationale || null, context: { team: d.id, confidence: d.confidence }, maxHoldMs: d.holdMin ? d.holdMin * 60000 : null,
  });
  await post('/api/team/take', trade ? { id: d.id, tradeId: trade.id } : { id: d.id, refused: why ?? 'the engine refused the trade' }).catch(() => {});
}

// The armed books, and whether the engine will trade each, told to the bridge so
// the paper check (server/paperCheck.js) replays what this window really runs.
// Sent when the bridge's copy differs: after a change here or a bridge restart.
// ponytail: two live windows with different books would overwrite each other
// every pass; give the report a window id if a second trading window appears.
export const armedReport = (books) => (books ?? []).filter((b) => b.armed).map((b) => {
  // The book as the engine holds it, without its texts and the records that change with every trade.
  const { analysis: _a, parents: _p, backtest, forward: _f, backtestRuns: _r, sweepTrials: _s, ...book } = b;
  return { ...book, covered: backtestCovers(b), backtestAt: backtest?.at ?? null };
});
async function reportArmed(known) {
  if (!loadSettings().tvEnabled) return; // a simulated tab trades nothing
  const mine = armedReport(engine.strategies);
  if (JSON.stringify(known ?? null) !== JSON.stringify(mine)) await post('/api/team/armed', { books: mine }).catch(() => {});
}

// Only the tab that holds the engine runs this (App.startTrading). Returns a stop function.
export function startTeamDesk() {
  let busy = false;
  const pass = async () => {
    if (busy || !engine.bookReady) return;
    busy = true;
    try {
      const s = await teamState();
      await reportArmed(s.armed);
      if (!s.auto?.trade) return;
      for (const d of s.decisions ?? []) {
        if (d.action !== 'WAIT' && !d.taken && Date.now() - d.at < FRESH_MS) await take(d);
      }
    } catch { /* bridge offline: next pass */ } finally { busy = false; }
  };
  const timer = setInterval(pass, POLL_MS);
  return () => clearInterval(timer);
}
