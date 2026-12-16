import { spawn } from 'node:child_process';
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { topOf } from '../scripts/stop.mjs';

const run = (env, args = []) => new Promise((resolve) => {
  const p = spawn(process.execPath, ['scripts/stop.mjs', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.on('close', (code) => resolve({ code, out }));
});
const port = 5800 + Math.floor(Math.random() * 100);
const kids = [];
afterEach(() => { for (const k of kids.splice(0)) k.kill?.(); });

describe('npm run stop', () => {
  it('ends what would start it again, and not the terminal above it', () => {
    const procs = new Map(Object.entries({
      10: { ppid: 1, cmd: '-zsh' },
      20: { ppid: 10, cmd: 'npm run dev' },
      30: { ppid: 20, cmd: 'node node_modules/.bin/concurrently -k -n web,tv,ai' },
      40: { ppid: 30, cmd: 'npm run dev:tv' },
      50: { ppid: 40, cmd: 'node --watch --watch-preserve-output server/index.js' },
      60: { ppid: 50, cmd: '/usr/local/bin/node server/index.js' },
      70: { ppid: 10, cmd: 'node server/index.js' },
    }).map(([k, v]) => [Number(k), v]));
    expect(topOf(60, procs)).toBe(20);
    expect(topOf(70, procs)).toBe(70); // started by hand: only itself
  });

  it('stops a bridge, with the watcher that would restart it', async () => {
    // A stand-in that answers like the bridge (the real one needs its vendored build).
    const script = `require('http').createServer((q, r) => r.end('{"service":"fxorbit-tv-bridge"}')).listen(${port}, '127.0.0.1', () => console.log('up'))`;
    const p = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
    kids.push(p);
    await new Promise((r) => { p.stdout.once('data', r); });
    const env = { TV_PORT: String(port), FXORBIT_WEB_PORT: '5998' };
    const asked = await run(env, ['--ask']); // a tool started it: nobody to ask, so nothing is closed
    expect(asked.code).toBe(1);
    expect(asked.out).toContain('already running');
    expect(p.exitCode).toBeNull();
    const gone = new Promise((r) => { p.on('close', r); });
    const r = await run(env);
    expect(r.out).toContain('FX Orbit stopped');
    expect(r.code).toBe(0);
    await gone;
    expect((await run(env)).out).toContain('not running');
  }, 60_000);

  it('leaves another program on the port alone', async () => {
    const s = http.createServer((q, r) => r.end('something else'));
    await new Promise((r) => { s.listen(port + 1, '127.0.0.1', r); });
    kids.push({ kill: () => s.close() });
    const r = await run({ TV_PORT: String(port + 1), FXORBIT_WEB_PORT: '5998' }, ['--ask']);
    expect(r.out).toContain('another program');
    expect(r.code).toBe(1);
    expect(s.listening).toBe(true);
  }, 30_000);
});
