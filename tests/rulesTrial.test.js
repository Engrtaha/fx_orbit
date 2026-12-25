import { describe, expect, it } from 'vitest';
import { createRulesTrial, trialConfig } from '../server/rulesTrial.js';

const RESULT = { at: 1, since: '2026-12-23', through: '2026-12-24', rules: [{ id: 'a', n: 3, avgR: -0.1 }] };

describe('rules on trial', () => {
  it('is off without a script', () => {
    expect(trialConfig({}, null)).toBe(null);
    expect(createRulesTrial({ script: null }).state()).toEqual({ enabled: false, error: null, result: null });
  });

  it('reads the last line the job prints, and runs it as its own node process', async () => {
    const calls = [];
    const trial = createRulesTrial({ script: 'job.mjs', run: async (file, args) => { calls.push([file, args]); return `a library's chatter\n${JSON.stringify(RESULT)}\n`; } });
    expect(await trial.refresh()).toEqual(RESULT);
    expect(calls).toEqual([[process.execPath, ['job.mjs']]]);
    expect(trial.state()).toEqual({ enabled: true, error: null, result: RESULT });
  });

  it('keeps the last good result when a later run fails', async () => {
    let out = JSON.stringify(RESULT);
    const trial = createRulesTrial({ script: 'job.mjs', run: async () => out, log: () => {} });
    await trial.refresh();
    out = 'Error: no network';
    await trial.refresh();
    expect(trial.state().result).toEqual(RESULT);
    expect(trial.state().error).toMatch(/JSON|Unexpected/);
    out = '{"at":2}';
    await trial.refresh();
    expect(trial.state().error).toBe('the job printed no rules');
  });
});
