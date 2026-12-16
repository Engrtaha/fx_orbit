// ── npm run db:sync: this machine's database and the other's, made the same ─
// 0. Backs it up to backups/ (the newest 10 are kept).
// 1. Commits data/fxorbit.db if it changed (that file only: other work, staged
//    or not, is left as it is).
// 2. Pulls. Git merges the two databases row by row (scripts/merge-db.mjs, the
//    merge driver npm install registers): nothing is lost, the newer row wins,
//    deletions travel.
// 3. Checks the result (npm run db:check) and pushes it, so the other machine
//    gets it on its next sync.
// Safe while the app runs: the bridge opens the file per call and reopens it
// when git replaces it.
// --auto (npm run dev runs it so): only with FXORBIT_AUTO_SYNC=1 in the
// environment or .env, and a failure is reported without stopping the start. Pushing uses MANSOOR_PAT from .env when it is there (as
// push.sh does, through git's environment so no command line shows it), else
// git's own credentials.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = 'data/fxorbit.db';
const git = (args, env) => spawnSync('git', args, { cwd: root, encoding: 'utf8', env: env ?? process.env });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const AUTO = process.argv.includes('--auto');
const fail = (msg) => { console.error(AUTO ? `[db:sync] skipped: ${msg}` : msg); process.exit(AUTO ? 0 : 1); };

// One key from .env (only the key asked for is read).
function envKey(key) {
  try {
    const line = readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
    return line ? line.slice(key.length + 1).replace(/["'\s]/g, '') : '';
  } catch {
    return '';
  }
}

// A snapshot taken in the middle of a write is a torn file: stage it only when
// SQLite says the staged bytes are whole.
function stagedIsWhole() {
  const blob = spawnSync('git', ['cat-file', 'blob', `:${DB}`], { cwd: root, maxBuffer: 1 << 30 });
  if (blob.status !== 0) return false;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fxorbit-sync-'));
  try {
    const file = path.join(dir, 'staged.db');
    writeFileSync(file, blob.stdout);
    const db = new DatabaseSync(file, { readOnly: true });
    try { return Object.values(db.prepare('PRAGMA integrity_check').get())[0] === 'ok'; } finally { db.close(); }
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A copy of this machine's book before anything is merged into it, in backups/
// (not committed); the newest KEEP stay. A bad merge is undone by copying one back.
const KEEP = 10;
function backup() {
  const dir = path.join(root, 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = path.join(dir, `fxorbit-before-sync-${stamp}.db`);
  if (!existsSync(file)) { // two syncs in one second share a copy
    const db = new DatabaseSync(path.join(root, DB), { readOnly: true });
    try { db.prepare('VACUUM INTO ?').run(file); } finally { db.close(); } // a consistent copy, even mid-write
  }
  const old = readdirSync(dir).filter((f) => /^fxorbit-before-sync-.*\.db$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) rmSync(path.join(dir, f), { force: true });
  return file;
}

function pushEnv() {
  const pat = envKey('MANSOOR_PAT'); // none: git's own credentials
  if (!pat) return process.env;
  const auth = Buffer.from(`x-access-token:${pat}`).toString('base64');
  return {
    ...process.env,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'http.extraHeader', GIT_CONFIG_VALUE_1: `Authorization: Basic ${auth}`,
  };
}

async function main() {
  if (AUTO && (process.env.FXORBIT_AUTO_SYNC ?? envKey('FXORBIT_AUTO_SYNC')) !== '1') return;
  if (AUTO) console.log('[db:sync] syncing the shared database (FXORBIT_AUTO_SYNC=1)…');
  if (!existsSync(path.join(root, DB))) fail(`${DB} not found: nothing to sync.`);
  const branch = git(['branch', '--show-current']).stdout.trim();
  if (!branch) fail('Not on a branch (detached HEAD): check out main first.');
  if (!git(['config', 'merge.fxorbit-db.driver']).stdout.trim()) {
    spawnSync(process.execPath, ['scripts/setup-git.mjs'], { cwd: root, stdio: 'inherit' });
  }

  const saved = backup();
  console.log(`Backup: ${path.relative(root, saved)}`);

  if (git(['diff', '--quiet', 'HEAD', '--', DB]).status === 1) {
    let whole = false;
    for (let attempt = 0; attempt < 5 && !whole; attempt++) {
      for (let k = 0; k < 50 && existsSync(path.join(root, `${DB}-journal`)); k++) await sleep(200); // a write in progress
      git(['add', '--', DB]);
      whole = stagedIsWhole();
      if (!whole) { git(['reset', '-q', '--', DB]); await sleep(500); }
    }
    if (!whole) fail(`${DB} kept changing mid-copy. Stop the app (npm run stop) and run npm run db:sync again.`);
    const c = git(['commit', '-q', '-m', 'Sync shared database', '--only', '--', DB]);
    if (c.status !== 0) fail(`Could not commit ${DB}:\n${c.stderr || c.stdout}`);
    console.log(`Committed this machine's ${DB}.`);
  }

  const before = git(['rev-parse', 'HEAD']).stdout.trim();
  const pull = git(['pull', '--no-rebase', '--no-edit', 'origin', branch]);
  if (pull.status !== 0) {
    fail(`git pull failed, so nothing was pushed:\n${(pull.stderr || pull.stdout).trim()}\nCommit or put away the other changes it names, then run npm run db:sync again.`);
  }
  const pulled = Number(git(['rev-list', '--count', `${before}..HEAD`]).stdout.trim()) || 0;
  console.log(pulled ? `Pulled ${pulled} commit(s); the databases were merged.` : 'Nothing new on the other side.');

  spawnSync(process.execPath, ['scripts/check-db.mjs', '--warn'], { cwd: root, stdio: 'inherit' });

  const ahead = Number(git(['rev-list', '--count', `origin/${branch}..HEAD`]).stdout.trim()) || 0;
  if (!ahead) { console.log('In sync: both machines have the same database.'); return; }
  const push = git(['push', 'origin', branch], pushEnv());
  if (push.status !== 0) {
    // Never echo git's output raw here: with the token header set, keep it out of the terminal.
    const why = (push.stderr || '').split('\n').filter((l) => !/authorization|token|ghp_|github_pat_/i.test(l)).join('\n').trim();
    fail(`Push failed (${ahead} commit(s) stay here):\n${why}\nWithout push access to the repository, send npm run db:export's file instead.`);
  }
  console.log(`Pushed. The other machine gets it with npm run db:sync (or git pull).`);
}

await main();
