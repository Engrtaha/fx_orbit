// ── npm run db:check: the shared database's health, run by CI on every push ─
// data/fxorbit.db travels between machines through git, so a bad row written on
// one reaches the other on the next pull. This fails (exit 1) on the shapes the
// phantom trades of Nov-Dec 2026 had, so they are caught the day they land:
//   - a close the engine flagged as suspect (marketEngine.exitSuspect);
//   - an exit more than 20% from the entry (gold closed at its 2384 seed
//     against ~3600);
//   - a result beyond ±20R on a trade this app booked (imports keep their own);
//   - a deleted id that is back in the book; a file SQLite calls damaged.
// Usage: node scripts/check-db.mjs [file] [--warn]   (default data/fxorbit.db)
// --warn (npm run dev runs it so): reports, but never stops the app starting.

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const IMPORTED = new Set(['MT5 Import', 'File Import', 'Replay']);
const MAX_MOVE = 0.2;
const MAX_R = 20;

// rows: trade_history rows (context as JSON text). Returns one line per problem.
export function findProblems(rows, deleted = new Set()) {
  const out = [];
  for (const t of rows) {
    if (deleted.has(t.id)) { out.push(`${t.id}: deleted, but back in the book`); continue; }
    if (t.status !== 'closed') continue;
    let ctx = {};
    try { ctx = t.context ? JSON.parse(t.context) : {}; } catch { /* unreadable context: judged without it */ }
    const entry = Number(t.entry);
    const exit = Number(t.exit);
    if (ctx.suspect) out.push(`${t.id} ${t.symbol}: flagged suspect (${ctx.suspect})`);
    else if (entry > 0 && exit > 0 && Math.abs(exit - entry) / entry > MAX_MOVE) {
      out.push(`${t.id} ${t.symbol}: exit ${exit} is ${(Math.abs(exit - entry) / entry * 100).toFixed(0)}% from entry ${entry}`);
    } else if (!IMPORTED.has(t.source)) {
      const risk = Math.abs(entry - Number(ctx.initialSl ?? t.sl));
      const r = risk > 0 && exit > 0 ? ((exit - entry) * (t.side === 'SELL' ? -1 : 1)) / risk : null;
      if (r != null && Math.abs(r) > MAX_R) out.push(`${t.id} ${t.symbol}: ${r.toFixed(1)}R (stop ${risk} from entry)`);
    }
  }
  return out;
}

function main() {
  const warn = process.argv.includes('--warn');
  const file = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'data/fxorbit.db';
  if (!existsSync(file)) { console.log(`${file}: no database, nothing to check.`); return 0; }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').get();
    if (Object.values(integrity)[0] !== 'ok') { console.log(`${file}: damaged (${Object.values(integrity)[0]})`); return warn ? 0 : 1; }
    const has = (name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    if (!has('trade_history')) { console.log(`${file}: no trades yet.`); return 0; }
    const rows = db.prepare('SELECT * FROM trade_history').all();
    const deleted = new Set(has('deleted_trades') ? db.prepare('SELECT id FROM deleted_trades').all().map((r) => r.id) : []);
    const problems = findProblems(rows, deleted);
    if (warn && !problems.length) return 0; // quiet on a healthy start
    for (const p of problems) console.log(p);
    console.log(problems.length
      ? `${problems.length} of ${rows.length} trades need a look. Delete one from its trade window (History), or npm run db:delete-trade -- <id> "<reason>".`
      : `${file}: ${rows.length} trades, all plausible.`);
    return problems.length && !warn ? 1 : 0;
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
