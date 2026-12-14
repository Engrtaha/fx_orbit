// Copies trade history and the news archive into the SQLite file the repo shares
// (data/fxorbit.db). Rows already there are updated by id, never duplicated, so
// running it twice is safe.
//
//   node scripts/import-to-sqlite.mjs
//       reads the snapshot in docker/init/01-fxorbit.sql
//   DATABASE_URL=postgres://user@host/fxorbit node scripts/import-to-sqlite.mjs
//       reads a live PostgreSQL database (e.g. the one the bridge used before)

import fs from 'node:fs';
import { saveTrades, saveNewsItems, tradeCount, newsCount, DB_FILE } from '../server/db/sqlite.js';
import { tradeShape } from '../server/db/tradeHistory.js';

const SNAPSHOT = new URL('../docker/init/01-fxorbit.sql', import.meta.url);

// PostgreSQL text timestamps ("2026-10-12 17:46:21.29+05") → epoch ms.
const pgTime = (v) => {
  if (v instanceof Date) return v.getTime();
  const ms = Date.parse(String(v ?? '').replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return Number.isFinite(ms) ? ms : undefined;
};

// COPY ... FROM stdin text format: tab-separated, \N is NULL, backslash escapes.
const unescape = (f) => (f === '\\N' ? null
  : f.replace(/\\(.)/g, (_, c) => ({ t: '\t', n: '\n', r: '\r', b: '\b', f: '\f', v: '\v' })[c] ?? c));

// Postgres array literal {USD,"NEW ZEALAND"} → ['USD', 'NEW ZEALAND'].
function pgArray(v) {
  if (v == null || Array.isArray(v)) return v ?? [];
  const out = [];
  for (const m of String(v).slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)) {
    out.push(m[1] != null ? m[1].replace(/\\(.)/g, '$1') : m[2]);
  }
  return out;
}

export function parseCopyBlocks(sql) {
  const tables = {};
  const re = /^COPY public\.(\w+) \(([^)]*)\) FROM stdin;\r?\n([\s\S]*?)^\\\.$/gm;
  for (const [, table, cols, body] of sql.matchAll(re)) {
    const names = cols.split(',').map((c) => c.trim().replace(/"/g, ''));
    tables[table] = body.split(/\r?\n/).filter(Boolean).map((line) => {
      const vals = line.split('\t').map(unescape);
      return Object.fromEntries(names.map((n, i) => [n, vals[i]]));
    });
  }
  return tables;
}

async function fromPostgres(url) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return {
      trade_history: (await client.query('SELECT * FROM trade_history')).rows,
      news_items: (await client.query('SELECT * FROM news_items')).rows,
    };
  } finally {
    await client.end();
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  const src = url ? await fromPostgres(url) : parseCopyBlocks(fs.readFileSync(SNAPSHOT, 'utf8'));
  const trades = (src.trade_history ?? []).map(tradeShape);
  const news = (src.news_items ?? []).map((r) => ({
    ...r,
    currencies: pgArray(r.currencies),
    topics: pgArray(r.topics),
    savedAt: pgTime(r.saved_at),
  }));
  const t = await saveTrades(trades);
  const n = await saveNewsItems(news);
  if (t == null || n == null) throw new Error(`could not write ${DB_FILE}`);
  console.log(`Imported ${t} trades and ${n} news items from ${url ? 'PostgreSQL' : 'the docker snapshot'}.`);
  console.log(`${DB_FILE} now holds ${await tradeCount()} trades and ${await newsCount()} news items.`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
