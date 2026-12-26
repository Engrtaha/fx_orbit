// VIX over VIX3M by day, for the gold Friday rule (src/data/rules.js fridaySignals):
// the feed's daily bars of the two CBOE indices, kept 20 minutes, and saved so
// the tools that run without the bridge (factory.loadApp) read the same figures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const VOL_FILE = path.join(os.homedir(), '.cache', 'fxorbit', 'vol.json');
const day = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

// [[day, VIX / VIX3M]] for every day both indices have a close.
export function volRows(vix, vix3m) {
  const far = new Map(vix3m.map((b) => [day(b.time), b.close]));
  return vix.filter((b) => far.get(day(b.time)) > 0)
    .map((b) => [day(b.time), +(b.close / far.get(day(b.time))).toFixed(4)])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export function savedVolCurve(file = VOL_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
}

let cache = null;
export async function volCurve(getCandles, { file = VOL_FILE, maxAgeMs = 20 * 60_000, now = Date.now } = {}) {
  if (cache && now() - cache.at < maxAgeMs) return cache.rows;
  try {
    const [vix, vix3m] = await Promise.all(['CBOE:VIX', 'CBOE:VIX3M'].map(async (symbol) => {
      const raw = await getCandles({ symbol, timeframe: '1D', count: 5000 });
      return (raw.candles ?? raw).map((x) => ({ time: Math.floor(x.time), close: +x.close }));
    }));
    const rows = volRows(vix, vix3m);
    if (rows.length < 1000) throw new Error(`only ${rows.length} days`);
    cache = { at: now(), rows };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(rows));
  } catch {
    // ponytail: the feed failed, so the last copy is served; a copy taken before
    // Thursday's close carries that day's unfinished figure. Drop today's row here if that ever bites.
    cache ??= { at: 0, rows: savedVolCurve(file) };
  }
  return cache.rows;
}
