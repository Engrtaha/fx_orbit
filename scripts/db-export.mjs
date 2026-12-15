#!/usr/bin/env node
// Backup and hand-over of the shared archive without git:
//   npm run db:export [file]   a consistent copy of data/fxorbit.db (default
//                              backups/fxorbit-YYYYMMDD-HHMM.db), safe while
//                              the bridge is running;
//   npm run db:merge-file <file>  merges such a copy into data/fxorbit.db with
//                              the git merge driver's rules (scripts/merge-db.mjs):
//                              nothing is lost, the newer copy of a row wins.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeDb } from './merge-db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DB = process.env.FXORBIT_DB_FILE || path.join(ROOT, 'data', 'fxorbit.db');

const stamp = (d = new Date()) => d.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

// VACUUM INTO writes a complete, consistent copy even while another process
// has the database open.
export function exportDb(src, dest) {
  if (existsSync(dest)) throw new Error(`${dest} already exists`);
  mkdirSync(path.dirname(dest), { recursive: true });
  const db = new DatabaseSync(src, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }
  return dest;
}

const isSqlite = (file) => readFileSync(file).subarray(0, 16).toString('latin1') === 'SQLite format 3\u0000';

export function mergeFile(target, file) {
  if (!existsSync(file)) throw new Error(`${file} not found`);
  if (!isSqlite(file)) throw new Error(`${file} is not an SQLite database`);
  if (path.resolve(file) === path.resolve(target)) throw new Error('that is the archive itself');
  mergeDb(target, file);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , cmd, arg] = process.argv;
  try {
    if (cmd === 'export') {
      const dest = path.resolve(arg || path.join(ROOT, 'backups', `fxorbit-${stamp()}.db`));
      console.log(`Exported ${DB} to ${exportDb(DB, dest)}`);
    } else if (cmd === 'merge') {
      if (!arg) throw new Error('usage: npm run db:merge-file -- <file.db>');
      mergeFile(DB, path.resolve(arg));
      console.log(`Merged ${path.resolve(arg)} into ${DB}`);
    } else {
      throw new Error('usage: db-export.mjs export [file] | merge <file>');
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
