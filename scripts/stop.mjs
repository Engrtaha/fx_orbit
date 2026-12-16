// ── npm run stop, and the check before npm run dev ──────────────────────────
// Two copies of the app cannot run at once (both need ports 5173 and 5178), and
// the second used to die with a page of errors. `npm run stop` ends the running
// copy; before `npm run dev` (--ask) it offers to, or, started by a tool with
// nobody to ask, says what is running and stops there.
//
// A port is only ever freed when FX Orbit itself answers on it: anything else
// listening there is named and left alone.

import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const WIN = process.platform === 'win32';
const run = (cmd, args) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); } catch { return ''; }
};

async function answers(url, test) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return test(await res.text());
  } catch {
    return null; // nothing there
  }
}

// pid -> { ppid, cmd } for every process.
function processes() {
  const out = new Map();
  if (WIN) {
    const text = run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress']);
    try { for (const p of JSON.parse(text)) out.set(p.ProcessId, { ppid: p.ParentProcessId, cmd: p.CommandLine ?? '' }); } catch { /* none */ }
  } else {
    for (const line of run('ps', ['-axo', 'pid=,ppid=,command=']).split('\n')) {
      const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
      if (m) out.set(Number(m[1]), { ppid: Number(m[2]), cmd: m[3] });
    }
  }
  return out;
}

function listeners(port) {
  if (WIN) {
    return [...new Set(run('netstat', ['-ano', '-p', 'TCP']).split('\n').concat(run('netstat', ['-ano', '-p', 'TCPv6']).split('\n'))
      .map((l) => l.trim().split(/\s+/)).filter((c) => c[3] === 'LISTENING' && c[1].endsWith(`:${port}`)).map((c) => Number(c[4])))];
  }
  const args = ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'];
  return [...new Set((run('lsof', args) || run('/usr/sbin/lsof', args)).split('\n').filter(Boolean).map(Number))];
}

// The process to end for a listener: up through the ones that would bring it
// back or were only started for it (node --watch, npm run dev:…, concurrently).
// Exported for its test.
export function topOf(pid, procs) {
  let top = pid;
  for (let p = procs.get(pid)?.ppid; procs.has(p); p = procs.get(p).ppid) {
    if (!/--watch\b.*server[\\/]index\.js|concurrently|npm(-cli\.js)?["']? (run|run-script) dev|npm run dev/.test(procs.get(p).cmd)) break;
    top = p;
  }
  return top;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const descendants = (pid, procs) => [...procs].filter(([, p]) => p.ppid === pid).flatMap(([c]) => [c, ...descendants(c, procs)]);

async function end(pid, procs) {
  if (WIN) { run('taskkill', ['/F', '/T', '/PID', String(pid)]); return; }
  // Parents first, so nothing is started again; politely, then not.
  const all = [pid, ...descendants(pid, procs)];
  for (const sig of ['SIGTERM', 'SIGKILL']) {
    for (const p of all) { try { process.kill(p, sig); } catch { /* gone */ } }
    for (let k = 0; k < 25 && all.some(alive); k++) await new Promise((r) => { setTimeout(r, 200); });
    if (!all.some(alive)) return;
  }
}

export async function findRunning({ web = Number(process.env.FXORBIT_WEB_PORT || 5173), bridge = Number(process.env.TV_PORT || 5178) } = {}) {
  const look = async (port, what, page, test) => {
    const pids = listeners(port);
    // Nothing listening: not asked, as Windows takes seconds to refuse. Elsewhere lsof may be missing, so ask anyway.
    const ours = WIN && !pids.length ? null : await answers(`http://127.0.0.1:${port}${page}`, test);
    return { port, what, pids, ours };
  };
  const found = await Promise.all([
    look(web, 'the page', '/', (t) => /<title>[^<]*FxOrbit/i.test(t)),
    look(bridge, 'the data bridge', '/api/status', (t) => t.includes('fxorbit-tv-bridge')),
  ]);
  return found.filter((c) => c.ours != null || c.pids.length);
}

async function main() {
  const ask = process.argv.includes('--ask');
  const found = await findRunning();
  const other = found.filter((c) => !c.ours);
  const ours = found.filter((c) => c.ours);
  for (const c of other) console.log(`Port ${c.port} (${c.what}) is used by another program (process ${c.pids.join(', ') || 'unknown'}). Close it first; it was left alone.`);
  if (!ours.length) {
    if (!ask && !other.length) console.log('FX Orbit is not running.');
    return ask && other.length ? 1 : 0;
  }
  if (ask) {
    console.log(`FX Orbit is already running (${ours.map((c) => `${c.what} on port ${c.port}`).join(', ')}).`);
    if (!process.stdin.isTTY) {
      console.log('Open http://127.0.0.1:5173 to use it, or run "npm run stop" first to start it again.');
      return 1;
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const reply = (await rl.question('Close it and start again? [Y/n] ')).trim().toLowerCase();
    rl.close();
    if (reply && !reply.startsWith('y')) return 1;
  }
  const procs = processes();
  for (const pid of new Set(ours.flatMap((c) => c.pids).map((p) => topOf(p, procs)))) await end(pid, procs);
  await new Promise((r) => { setTimeout(r, 500); });
  const left = (await findRunning()).filter((c) => c.ours);
  if (left.length) {
    console.log(`Could not stop ${left.map((c) => c.what).join(' and ')} (process ${left.flatMap((c) => c.pids).join(', ') || 'unknown'}). Restart the computer, or end it by hand.`);
    return 1;
  }
  console.log('FX Orbit stopped.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
