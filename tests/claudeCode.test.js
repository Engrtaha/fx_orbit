import { describe, expect, it } from 'vitest';
import { askClaudeCode, claudeArgs, claudeEnv, claudeResult } from '../server/claudeCode.js';

describe('Claude Code bridge', () => {
  it('keeps API keys and session variables away from the plan login', () => {
    expect(claudeEnv({
      PATH: 'p', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 't', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'o',
    })).toEqual({ PATH: 'p', CLAUDE_CODE_OAUTH_TOKEN: 'o' });
  });

  it('gives the model no tools', () => {
    const args = claudeArgs('claude-haiku-5-5', '--evil');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--system-prompt=--evil'); // text, never a flag of its own
  });

  it('reads the final result and reports failures', () => {
    const line = (o) => JSON.stringify({ type: 'result', subtype: 'success', ...o });
    expect(claudeResult(`{"type":"system"}\n${line({ result: 'OK' })}\n`)).toBe('OK');
    expect(claudeResult('noise')).toBeNull();
    expect(() => claudeResult(line({ is_error: true, result: 'usage limit reached' }))).toThrow('usage limit');
    expect(() => claudeResult(line({ stop_reason: 'refusal', result: '' }))).toThrow('declined');
  });

  it('refuses a model name that is not one, before running anything', async () => {
    const run = () => { throw new Error('ran'); };
    await expect(askClaudeCode({ model: '--mcp-config', content: 'x' }, { run })).rejects.toThrow('Not a Claude model');
    await expect(askClaudeCode({ model: 'claude-haiku-5-5' }, { run })).rejects.toThrow('No question');
  });
});
