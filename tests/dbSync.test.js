// npm run db:sync end to end: a bare "GitHub" and two machines' clones, each
// saving its own trades, synced in turn until both hold every trade.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-dbsync-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const sh = (cwd, cmd, args) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr || r.stdout}`);
  return r.stdout;
};
const git = (cwd, ...args) => sh(cwd, 'git', args);
const sqliteUrl = pathToFileURL(path.join(repo, 'server/db/sqlite.js')).href;
// Saves trades the way the bridge does (its schema, its upsert).
const save = (dir, ids) => {
  const code = `const db = await import(${JSON.stringify(sqliteUrl)}); await db.initDb();
    await db.saveTrades(${JSON.stringify(ids)}.map((id, i) => ({ id, symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.01, entry: 3000, sl: 2990, exit: 3010, pnl: 1, openedAt: i + 1, closedAt: i + 2 })));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8', env: { ...process.env, FXORBIT_DB_FILE: path.join(dir, 'data/fxorbit.db') },
  });
  if (r.status !== 0) throw new Error(r.stderr);
};
const ids = (dir) => {
  const db = new DatabaseSync(path.join(dir, 'data/fxorbit.db'), { readOnly: true });
  try { return db.prepare('SELECT id FROM trade_history ORDER BY id').all().map((r) => r.id); } finally { db.close(); }
};
const sync = (dir) => {
  const r = spawnSync(process.execPath, ['scripts/db-sync.mjs'], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};

describe('npm run db:sync', () => {
  it('commits, merges and pushes each side until both machines hold every trade', () => {
    const remote = path.join(tmp, 'remote.git');
    git(tmp, 'init', '-q', '--bare', '-b', 'main', remote);
    const a = path.join(tmp, 'a');
    git(tmp, 'init', '-q', '-b', 'main', a);
    for (const f of ['scripts/db-sync.mjs', 'scripts/merge-db.mjs', 'scripts/check-db.mjs', 'scripts/setup-git.mjs', '.gitattributes']) {
      fs.mkdirSync(path.dirname(path.join(a, f)), { recursive: true });
      fs.copyFileSync(path.join(repo, f), path.join(a, f));
    }
    fs.mkdirSync(path.join(a, 'data'));
    save(a, ['T-A1']);
    for (const dir of [a]) { git(dir, 'config', 'user.name', 'A'); git(dir, 'config', 'user.email', 'a@example.invalid'); }
    git(a, 'add', '.');
    git(a, 'commit', '-q', '-m', 'start');
    git(a, 'remote', 'add', 'origin', remote);
    git(a, 'push', '-q', '-u', 'origin', 'main');

    const b = path.join(tmp, 'b');
    git(tmp, 'clone', '-q', remote, b);
    git(b, 'config', 'user.name', 'B');
    git(b, 'config', 'user.email', 'b@example.invalid');

    save(a, ['T-A2']); // both machines trade before either syncs
    save(b, ['T-B1']);
    expect(sync(a).code).toBe(0);
    const rb = sync(b); // pulls A's commit: the merge driver joins both books
    expect(rb.code, rb.out).toBe(0);
    expect(ids(b)).toEqual(['T-A1', 'T-A2', 'T-B1']);
    expect(sync(a).code).toBe(0);
    expect(ids(a)).toEqual(['T-A1', 'T-A2', 'T-B1']);
    expect(sync(a).out).toMatch(/In sync/);
    // A copy before every sync, the newest 10 kept.
    const backups = path.join(a, 'backups');
    for (let k = 0; k < 12; k++) fs.writeFileSync(path.join(backups, `fxorbit-before-sync-20000101-0000${String(k).padStart(2, '0')}.db`), '');
    expect(sync(a).code).toBe(0);
    const kept = fs.readdirSync(backups).filter((f) => f.startsWith('fxorbit-before-sync-'));
    expect(kept).toHaveLength(10);
    expect(kept.some((f) => !f.startsWith('fxorbit-before-sync-2000'))).toBe(true); // today's is among them
    expect(ids(a)).toEqual(['T-A1', 'T-A2', 'T-B1']);

    // npm run dev's --auto: nothing unless FXORBIT_AUTO_SYNC=1.
    const head = (dir) => git(dir, 'rev-parse', 'HEAD').trim();
    const auto = (dir, on) => spawnSync(process.execPath, ['scripts/db-sync.mjs', '--auto'], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, FXORBIT_AUTO_SYNC: on ? '1' : '0' },
    });
    save(a, ['T-A3']);
    const before = head(a);
    expect(auto(a, false).status).toBe(0);
    expect(head(a)).toBe(before);
    expect(auto(a, true).status).toBe(0);
    expect(head(a)).not.toBe(before);
    expect(git(a, 'status', '--porcelain', '--', 'data/fxorbit.db').trim()).toBe('');
  }, 120_000);
});
