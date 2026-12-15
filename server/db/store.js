// ── Which archive the bridge keeps ───────────────────────────────────────────
// Default: SQLite in data/fxorbit.db, committed with the repo so collaborators
// share one history through git. Setting DATABASE_URL opts into PostgreSQL.

import * as pg from './index.js';
import * as pgNews from './news.js';
import * as pgTrades from './tradeHistory.js';

const usePg = !!process.env.DATABASE_URL;
// Loaded only when used: node:sqlite needs Node >= 22.13, PostgreSQL mode does not.
const sqlite = usePg ? null : await import('./sqlite.js');

export const backend = usePg ? 'postgres' : 'sqlite';
export const { initDb, closeDb, dbStatus } = usePg ? pg : sqlite;
export const { saveNewsItems, recentNews, newsCount, pruneCalendar } = usePg ? pgNews : sqlite;
export const { saveTrades, loadTrades, tradeCount } = usePg ? pgTrades : sqlite;
export const { loadComments, saveComment, loadShots, saveShot, shotCount } = usePg ? pgTrades : sqlite;
export const { saveDrawings, loadDrawings, drawingCount } = usePg ? pgTrades : sqlite;
