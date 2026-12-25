// ── Rules on trial: the forward test of rules taken from Reddit and YouTube ──
// The rules, as coded for the seventh study (rules.js), live outside this repo
// with the scrapers. `.env` names the job:
//   FXORBIT_RULES_TRIAL  a script that prints, as its last line, one JSON object
//                        { at, since, through, rules: [{ id, source, name, claim,
//                        n, win, avgR, sumR, backtest, rows }] }
// It runs every rule on the real market's bars from a fixed date on, the day
// after the backtests end, so its record is one no rule was fitted to. The
// bridge only runs it (own process, bare environment, like the social
// collectors) and serves the last good result to the Strategies page.

import { envValues } from './env.js';
import { runFile } from './social.js';

const EVERY_MS = 3 * 3600_000; // the job itself reuses a result under three hours old
const TIMEOUT_MS = 20 * 60_000;

export const trialConfig = (env = process.env, envFile = null) => envValues(['FXORBIT_RULES_TRIAL'], env, envFile).FXORBIT_RULES_TRIAL || null;

export function createRulesTrial({ script, run = runFile, log = console.warn }) {
  let result = null;
  let error = null;
  const timers = [];

  async function refresh() {
    try {
      const line = String(await run(process.execPath, [script], TIMEOUT_MS)).trim().split(/\r?\n/).pop();
      const got = JSON.parse(line);
      if (!Array.isArray(got?.rules)) throw new Error('the job printed no rules');
      result = got;
      error = null;
    } catch (err) { // the last good result stays
      error = String(err?.message ?? err).split('\n')[0].slice(0, 200);
      log(`[rules-trial] ${error}`);
    }
    return result;
  }

  return {
    enabled: !!script,
    refresh,
    state: () => ({ enabled: !!script, error, result }),
    start() {
      if (!script) return;
      timers.push(setTimeout(refresh, 90_000), setInterval(refresh, EVERY_MS));
      timers.forEach((t) => t.unref());
    },
    stop() { timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); },
  };
}
