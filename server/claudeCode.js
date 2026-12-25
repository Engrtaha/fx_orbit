// ── Claude through this machine's own Claude Code login ──────────────────────
// Runs the installed, unmodified `claude` command once per question, so the call
// counts against the signed-in person's Claude plan instead of an API key. The
// bridge never reads or forwards that login. For the person at this machine only:
// Anthropic does not allow serving other people through your subscription, so the
// route is loopback-only even with TV_ALLOW_LAN (server/index.js).

import os from 'node:os';
import { spawn } from 'node:child_process';

const TIMEOUT_MS = 120_000;
const MAX_RUNNING = 3;
const MAX_SYSTEM = 20_000; // goes on the command line, which Windows caps at 32k characters
let running = 0;

// An API key or another provider's switch in the bridge's environment would make
// Claude Code bill that instead of the plan; a session's own variables do not
// belong to this call either. A plan token made by `claude setup-token` stays.
export function claudeEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => (
    /^CLAUDE_CODE_OAUTH_TOKEN$/i.test(k) || !/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$)/i.test(k)
  )));
}

// No tools, settings, plugins or MCP servers: a headline or a chart can only ever
// produce text, never an action on this machine.
export const claudeArgs = (model, system) => [
  '-p', '--model', model, '--effort', 'low',
  '--tools', '', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
  '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  `--system-prompt=${system || 'Answer the question directly.'}`,
];

// The last `result` line of the stream → the answer, or a thrown reason.
export function claudeResult(stdout) {
  for (const line of String(stdout).trim().split('\n').reverse()) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row?.type !== 'result') continue;
    if (row.is_error || row.subtype !== 'success') throw new Error(String(row.result || row.subtype || 'Claude Code failed').slice(0, 300));
    if (row.stop_reason === 'refusal') throw new Error('Claude declined to answer this request.');
    return String(row.result ?? '');
  }
  return null;
}

export async function askClaudeCode({ model, system = '', content } = {}, { signal, run = spawn } = {}) {
  if (!/^claude-[a-z0-9-]{1,60}$/.test(String(model))) throw new Error('Not a Claude model id.');
  if (typeof system !== 'string' || system.length > MAX_SYSTEM) throw new Error('The instructions are too long.');
  if (!content || (typeof content !== 'string' && !Array.isArray(content))) throw new Error('No question was sent.');
  if (running >= MAX_RUNNING) throw new Error('Claude Code is still answering earlier questions. Try again in a moment.');
  running += 1;
  try {
    return await new Promise((resolve, reject) => {
      const child = run('claude', claudeArgs(model, system), {
        cwd: os.tmpdir(), env: claudeEnv(), windowsHide: true, timeout: TIMEOUT_MS, signal,
      });
      let out = '';
      let err = '';
      child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
      child.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
      child.on('error', (e) => reject(e.code === 'ENOENT'
        ? new Error('Claude Code is not installed on this machine, or `claude` is not on the PATH.') : e));
      child.on('close', () => {
        try {
          const text = claudeResult(out);
          if (text == null) throw new Error(err.trim().slice(0, 300) || 'Claude Code gave no answer. Run `claude` once and sign in.');
          resolve(text);
        } catch (e) { reject(e); }
      });
      child.stdin.on('error', () => { /* it exited first: 'close' reports why */ });
      child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    });
  } finally {
    running -= 1;
  }
}
