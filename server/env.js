// The bridge's own keys: from the environment, else from .env. Only the names
// asked for are read from the file (it holds other secrets the bridge has no
// use for); the process environment wins.
import { readFileSync } from 'node:fs';

export function envValues(names, env = process.env, envFile = null) {
  const file = {};
  if (envFile) {
    try {
      for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
        if (m && names.includes(m[1])) file[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2').trim();
      }
    } catch { /* no .env */ }
  }
  return Object.fromEntries(names.map((n) => [n, String(env[n] ?? file[n] ?? '').trim()]));
}
