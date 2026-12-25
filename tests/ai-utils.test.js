import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseJsonLoose, aiProviderOf, aiReady, aiAuthHeaders, aiSupportsVision, modelSupportsVision,
  fileKind, clipText, attachmentContent, unloadOtherOllamaModels, aiTimeoutMs, aiChat,
} from '../src/utils/ai.js';
import { AI_PROVIDERS } from '../src/data/settings.js';

describe('parseJsonLoose', () => {
  it('parses a plain JSON object', () => {
    expect(parseJsonLoose('{"a":1,"b":"x"}')).toEqual({ a: 1, b: 'x' });
  });

  it('survives a chatty local model reply', () => {
    // prose whose closing brace sits AFTER the object is what used to break the
    // greedy first-{ to last-} span.
    expect(parseJsonLoose('Here is it: {"title":"T","rules":[]} — hope that helps! }')
      ).toEqual({ title: 'T', rules: [] });
    expect(parseJsonLoose('Sure! {"a":1}\nOr maybe {"b":2} instead').a).toBe(1);
    expect(parseJsonLoose('no json at all, just } braces {')).toBeNull();
  });

  it('parses JSON fenced in a markdown block', () => {
    const text = 'Here is the result:\n```json\n{"impact":"high","confidence":80}\n```\nHope that helps.';
    expect(parseJsonLoose(text)).toEqual({ impact: 'high', confidence: 80 });
  });

  it('parses JSON embedded in surrounding prose', () => {
    expect(parseJsonLoose('Sure! {"side":"SELL"} — done.')).toEqual({ side: 'SELL' });
  });

  it('returns null when no object is present', () => {
    expect(parseJsonLoose('no structure here')).toBeNull();
  });

  it('returns null for malformed JSON inside braces', () => {
    expect(parseJsonLoose('{side: SELL}')).toBeNull();
    expect(parseJsonLoose('{"a": }')).toBeNull();
  });
});

describe('ai provider helpers', () => {
  it('resolves the provider with openai as the default', () => {
    expect(aiProviderOf({ aiProvider: 'ollama' })).toBe('ollama');
    expect(aiProviderOf({ aiProvider: 'bogus' })).toBe('openai');
    expect(aiProviderOf({})).toBe('openai');
  });

  it('requires a key only for the openai provider', () => {
    expect(aiReady({ aiProvider: 'openai', aiApiKey: 'sk-1' })).toBe(true);
    expect(aiReady({ aiProvider: 'openai', aiApiKey: '' })).toBe(false);
    expect(aiReady({ aiProvider: 'ollama', aiApiKey: '' })).toBe(true);
  });

  it('sends an Authorization header only when a key is required and set', () => {
    expect(aiAuthHeaders({ aiProvider: 'openai', aiApiKey: 'sk-1' }))
      .toEqual({ Authorization: 'Bearer sk-1' });
    expect(aiAuthHeaders({ aiProvider: 'openai', aiApiKey: '' })).toEqual({});
    expect(aiAuthHeaders({ aiProvider: 'ollama', aiApiKey: '' })).toEqual({});
    expect(aiAuthHeaders({ aiProvider: 'ollama', aiApiKey: 'ignored' })).toEqual({});
  });

  it('marks ollama as text-only and keeps openai vision-capable', () => {
    expect(aiSupportsVision({ aiProvider: 'ollama' })).toBe(false);
    expect(aiSupportsVision({ aiProvider: 'openai' })).toBe(true);
    expect(aiSupportsVision({ aiProvider: 'bogus' })).toBe(true);
    expect(aiSupportsVision({})).toBe(true);
  });

  it('opens the image path only for local models that carry a projector', () => {
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'moondream:latest' })).toBe(true);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'qwen3-vl:8b' })).toBe(true);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'minicpm-v:8b-2.6-q2_K' })).toBe(true);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'qwen2.5vl:7b' })).toBe(true);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'gemma3:4b' })).toBe(true);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'llama3.2:latest' })).toBe(false);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'gemma3:1b' })).toBe(false);
    expect(aiSupportsVision({ aiProvider: 'ollama', aiModel: 'deepseek-r1:8b' })).toBe(false);
  });

  it('keeps the preset catalog honest about what it can see', () => {
    // A pill promising "reads chart screenshots" must be one the matcher really
    // sends image parts for, or the vision flows silently stay simulated.
    for (const m of AI_PROVIDERS.ollama.models) {
      expect(modelSupportsVision(m.model)).toBe(m.vision);
    }
    expect(AI_PROVIDERS.ollama.model).toBe('llama3.2:latest'); // text model stays the default
  });
});

describe('unloadOtherOllamaModels', () => {
  const settings = { aiProvider: 'ollama', aiModel: 'moondream:latest', aiBaseUrl: 'http://localhost:11434/v1' };
  afterEach(() => vi.unstubAllGlobals());

  it('stops every loaded model except the selected one, on the native API', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      calls.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null });
      if (String(url).endsWith('/api/ps')) {
        return { ok: true, json: async () => ({ models: [{ name: 'llama3.2:latest' }, { name: 'moondream:latest' }] }) };
      }
      return { ok: true, json: async () => ({ done: true }) };
    }));
    const stopped = await unloadOtherOllamaModels(settings);
    expect(stopped).toEqual(['llama3.2:latest']);
    const unload = calls.find((c) => c.url.endsWith('/api/generate'));
    expect(unload.url).toBe('http://localhost:11434/api/generate'); // /v1 stripped
    expect(unload.body).toEqual({ model: 'llama3.2:latest', keep_alive: 0 });
    expect(calls.filter((c) => c.url.endsWith('/api/generate'))).toHaveLength(1);
  });

  it('does not touch the network for other providers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not be called'); }));
    expect(await unloadOtherOllamaModels({ aiProvider: 'openai', aiModel: 'gpt-4o-mini', aiBaseUrl: 'https://api.openai.com/v1' })).toEqual([]);
  });

  it('stays silent when the daemon is unreachable or has nothing loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await unloadOtherOllamaModels(settings)).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ models: [] }) })));
    expect(await unloadOtherOllamaModels(settings)).toEqual([]);
  });
});

describe('fileKind', () => {
  it('classifies by mime type first', () => {
    expect(fileKind({ name: 'chart.png', type: 'image/png' })).toBe('image');
    expect(fileKind({ name: 'setup.mp4', type: 'video/mp4' })).toBe('video');
    expect(fileKind({ name: 'notes.dat', type: 'text/plain' })).toBe('text');
  });

  it('falls back to the extension for untyped documents', () => {
    expect(fileKind({ name: 'rules.md', type: '' })).toBe('text');
    expect(fileKind({ name: 'trades.CSV', type: '' })).toBe('text');
    expect(fileKind({ name: 'book.pdf', type: 'application/pdf' })).toBe('file');
  });

  it('treats a missing file as a plain file', () => {
    expect(fileKind(null)).toBe('file');
    expect(fileKind({})).toBe('file');
  });
});

describe('clipText', () => {
  it('keeps short text untouched', () => {
    expect(clipText('buy the dip')).toBe('buy the dip');
    expect(clipText(null)).toBe('');
  });

  it('truncates long text and reports how much was clipped', () => {
    const clipped = clipText('x'.repeat(5000), 20);
    expect(clipped.startsWith('x'.repeat(20))).toBe(true);
    expect(clipped).toContain('4980 more characters clipped');
    expect(clipped.length).toBeLessThan(60);
  });
});

describe('attachmentContent', () => {
  const files = [
    { name: 'chart.png', kind: 'image', dataUrl: 'data:image/png;base64,AAA' },
    { name: 'setup.mp4', kind: 'video', frames: ['data:image/png;base64,BBB', 'data:image/png;base64,CCC'] },
    { name: 'rules.md', kind: 'text', text: 'buy dips above the 21-EMA' },
    { name: 'book.pdf', kind: 'file', unsupported: true },
  ];

  it('sends every image and video frame to a vision model', () => {
    const parts = attachmentContent('Analyze this:', files, { vision: true });
    expect(parts[0]).toEqual({ type: 'text', text: expect.stringContaining('Analyze this:') });
    expect(parts.slice(1)).toEqual([
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,BBB' } },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,CCC' } },
    ]);
  });

  it('still forwards document text to a text-only model but drops the pixels', () => {
    const parts = attachmentContent('Analyze this:', files, { vision: false });
    expect(parts).toHaveLength(1);
    expect(parts[0].text).toContain('rules.md');
    expect(parts[0].text).toContain('buy dips above the 21-EMA');
    expect(parts[0].text).not.toContain('base64');
  });

  it('returns just the prompt when nothing readable is attached', () => {
    expect(attachmentContent('Analyze this:', [{ name: 'book.pdf', unsupported: true }], { vision: true }))
      .toEqual([{ type: 'text', text: 'Analyze this:' }]);
    expect(attachmentContent('Analyze this:', null, { vision: true }))
      .toEqual([{ type: 'text', text: 'Analyze this:' }]);
  });
});

describe('Ollama wiring', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('routes Qwen3-VL 8B through raw CPU-only ChatML with mmap', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      calls.push({ url: String(url), body: JSON.parse(opts.body), headers: opts.headers });
      return { ok: true, json: async () => ({ message: { content: 'OK' } }) };
    }));
    const settings = { aiProvider: 'ollama', aiBaseUrl: 'http://localhost:11434/v1', aiModel: 'qwen3-vl:8b' };
    const messages = [{ role: 'user', content: [
      { type: 'text', text: 'Read this chart' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
    ] }];
    expect(await aiChat(settings, messages, { json: true, maxTokens: 512 })).toBe('OK');
    expect(calls[0].url).toBe('http://localhost:11434/api/chat');
    expect(calls[0].body).toMatchObject({
      model: 'qwen3-vl:8b', raw: true, think: false, format: 'json', keep_alive: '10m',
      messages: [
        { role: 'user', content: 'Read this chart\n\n/no_think', images: ['AAA'] },
        { role: 'assistant', content: '<think>\n\n</think>\n\n' },
      ],
      options: {
        num_ctx: 4096, num_gpu: 0, num_thread: 8, use_mmap: true, temperature: 0.2, num_predict: 512,
      },
    });
    expect(calls[0].headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('sends other Ollama models to the native route with a context that fits in memory', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      calls.push({ url: String(url), body: JSON.parse(opts.body) });
      return { ok: true, json: async () => ({ message: { content: 'OK' } }) };
    }));
    const settings = { aiProvider: 'ollama', aiBaseUrl: 'http://localhost:11434/v1', aiModel: 'qwen2.5vl:7b' };
    expect(await aiChat(settings, [{ role: 'user', content: 'Reply OK' }], { maxTokens: 8, json: true })).toBe('OK');
    expect(calls[0].url).toBe('http://localhost:11434/api/chat');
    expect(calls[0].body).toEqual({
      model: 'qwen2.5vl:7b', messages: [{ role: 'user', content: 'Reply OK' }], stream: false, keep_alive: '10m', format: 'json',
      options: { num_ctx: 8192, temperature: 0.2, num_predict: 8 },
    });
  });

  it('keeps OpenAI-compatible servers on /chat/completions', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      calls.push({ url: String(url), body: JSON.parse(opts.body) });
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'OK' } }] }) };
    }));
    const settings = { aiProvider: 'openai', aiBaseUrl: 'https://api.example.com/v1', aiApiKey: 'k', aiModel: 'm' };
    expect(await aiChat(settings, [{ role: 'user', content: 'Reply OK' }], { maxTokens: 8 })).toBe('OK');
    expect(calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect(calls[0].body).toEqual({ model: 'm', temperature: 0.2, messages: [{ role: 'user', content: 'Reply OK' }], max_tokens: 8 });
  });

  it('calls Claude on its Messages API: system apart, images converted, no temperature or small cap', async () => {
    const calls = [];
    let reply = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'OK' }] };
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      calls.push({ url: String(url), headers: opts.headers, body: JSON.parse(opts.body) });
      return { ok: true, json: async () => reply };
    }));
    const settings = { aiProvider: 'anthropic', aiBaseUrl: '', aiApiKey: 'sk-ant-1', aiModel: '' };
    const messages = [
      { role: 'system', content: 'Be brief' },
      { role: 'user', content: [{ type: 'text', text: 'Read' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
    ];
    expect(await aiChat(settings, messages, { maxTokens: 16, json: true })).toBe('OK');
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].headers).toMatchObject({ 'x-api-key': 'sk-ant-1', 'anthropic-dangerous-direct-browser-access': 'true' });
    expect(calls[0].headers).not.toHaveProperty('Authorization');
    expect(calls[0].body).toEqual({
      model: 'claude-opus-5-6',
      max_tokens: 16_000,
      output_config: { effort: 'low' },
      system: 'Be brief',
      messages: [{ role: 'user', content: [
        { type: 'text', text: 'Read' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
      ] }],
    });
    reply = { stop_reason: 'refusal', content: [] };
    await expect(aiChat(settings, messages)).rejects.toThrow('declined');
  });

  it('adds /v1 to the documented Ollama address and falls back to its own model', async () => {
    const { chatEndpoint, aiModelOf, aiJsonMode } = await import('../src/utils/ai.js');
    const o = { aiProvider: 'ollama', aiBaseUrl: 'http://localhost:11434', aiModel: '' };
    expect(chatEndpoint(o)).toBe('http://localhost:11434/v1/chat/completions');
    expect(chatEndpoint({ ...o, aiBaseUrl: 'http://localhost:11434/v1/' })).toBe('http://localhost:11434/v1/chat/completions');
    expect(aiModelOf(o)).toBe('llama3.2:latest');
    expect(aiModelOf({ ...o, aiModel: ' qwen3-vl:8b ' })).toBe('qwen3-vl:8b');
    expect(aiJsonMode(o)).toEqual({ response_format: { type: 'json_object' } });
    expect(aiTimeoutMs({ ...o, aiModel: 'qwen3-vl:8b' })).toBe(900_000);
    expect(aiTimeoutMs(o)).toBe(300_000);
    // An OpenAI-compatible server keeps its URL exactly and gets no json mode.
    const c = { aiProvider: 'openai', aiBaseUrl: 'https://api.example.com', aiModel: '' };
    expect(chatEndpoint(c)).toBe('https://api.example.com/chat/completions');
    expect(aiModelOf(c)).toBe('gpt-4o-mini');
    expect(aiJsonMode(c)).toEqual({});
  });

  it('turns a network failure into an actionable message', async () => {
    const { aiErrorText } = await import('../src/utils/ai.js');
    const o = { aiProvider: 'ollama', aiBaseUrl: 'http://localhost:11434', aiModel: 'llama3.2:latest' };
    expect(aiErrorText(o, new TypeError('Failed to fetch'))).toContain('ollama serve');
    expect(aiErrorText(o, new Error('HTTP 404'))).toContain('ollama pull llama3.2:latest');
    expect(aiErrorText({ aiProvider: 'openai' }, new TypeError('Failed to fetch'))).toContain('not reachable');
  });
});
