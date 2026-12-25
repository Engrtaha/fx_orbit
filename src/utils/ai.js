import { AI_PROVIDERS } from '../data/settings';
import { fetchJson, AI_TIMEOUT_MS } from './http';

export const aiProviderOf = (s) => (s?.aiProvider && AI_PROVIDERS[s.aiProvider] ? s.aiProvider : 'openai');

// The base URL is free text in Settings and the Authorization header is attached
// to whatever it points at, so it is validated here once instead of at each of
// the five call sites: anything that is not a plain http(s) origin can neither
// receive a key nor be reached by a `javascript:`/`file:` payload.
export function aiEndpoint(settings, path) {
  const fallback = AI_PROVIDERS[aiProviderOf(settings)].base;
  let raw = String(settings?.aiBaseUrl || fallback).trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+(\/.*)?$/.test(raw)) throw new Error('AI base URL must start with http:// or https://');
  // Ollama documents itself as http://localhost:11434, but its OpenAI-compatible
  // routes live under /v1 — pasting the documented address made every call 404.
  if (aiProviderOf(settings) === 'ollama' && /^https?:\/\/[^/]+$/.test(raw)) raw += '/v1';
  return `${raw}${path}`;
}

// The model every call sends. A blank field used to fall back to gpt-4o-mini on
// every provider — on Ollama that is a model that does not exist, so each call
// 404'd and the pages quietly showed their simulated engines instead.
export const aiModelOf = (s) => String(s?.aiModel ?? '').trim() || AI_PROVIDERS[aiProviderOf(s)].model;

// Ollama can constrain a reply to valid JSON. Small local models (Llama 3.2 3B)
// otherwise wrap the object in prose or drop a brace often enough that the
// parse fails and the desk falls back to its heuristic. Only sent to Ollama:
// other OpenAI-compatible servers do not all accept response_format.
// What a failed AI call means, in words the user can act on. The browser only
// says "Failed to fetch" for a server that is down, not installed or blocking
// the page — which on Ollama is almost always "it is not running".
export function aiErrorText(settings, err) {
  const msg = String(err?.message ?? err ?? 'unknown error');
  const ollama = aiProviderOf(settings) === 'ollama';
  let where = String(settings?.aiBaseUrl || AI_PROVIDERS[aiProviderOf(settings)].base);
  try { where = aiEndpoint(settings, ''); } catch { /* invalid URL — the message says so */ }
  if (/failed to fetch|networkerror|load failed|err_connection/i.test(msg)) {
    return ollama
      ? `Ollama is not reachable at ${where} — start it with "ollama serve" (install from ollama.com if it is not on this machine).`
      : `The AI endpoint at ${where} is not reachable — check the base URL and your connection.`;
  }
  if (ollama && /404|not found/i.test(msg)) {
    return `Ollama has no model "${aiModelOf(settings)}" — run: ollama pull ${aiModelOf(settings)}`;
  }
  if (/timed? ?out|abort/i.test(msg)) return `The model did not answer in time (${msg}).`;
  return msg;
}

export const aiJsonMode = (s) => (aiProviderOf(s) === 'ollama' ? { response_format: { type: 'json_object' } } : {});

// The 8B vision model can take over five minutes to cold-load on this 8 GB machine.
export const aiTimeoutMs = (s) =>
  aiProviderOf(s) === 'ollama' && aiModelOf(s) === 'qwen3-vl:8b' ? 900_000 : AI_TIMEOUT_MS;

export const chatEndpoint = (settings) => aiEndpoint(settings, '/chat/completions');
export const modelsEndpoint = (settings) => aiEndpoint(settings, '/models');

const isQwen3Vl8b = (settings) => aiProviderOf(settings) === 'ollama' && aiModelOf(settings) === 'qwen3-vl:8b';
const nativeChatEndpoint = (settings) => `${aiEndpoint(settings, '').replace(/\/v1$/, '')}/api/chat`;

function nativeMessages(messages, noThink = true) {
  const converted = messages.map((message) => {
    if (typeof message.content === 'string') return { role: message.role, content: message.content };
    const text = [];
    const images = [];
    for (const part of message.content ?? []) {
      if (part.type === 'text') text.push(part.text);
      if (part.type === 'image_url' && String(part.image_url?.url ?? '').startsWith('data:')) {
        images.push(String(part.image_url.url).split(',')[1]);
      }
    }
    return { role: message.role, content: text.join('\n'), ...(images.length ? { images } : {}) };
  });
  if (!noThink) return converted;
  // This tag's bare template ignores think:false, so raw ChatML must force a
  // non-thinking answer before the app parses JSON or shows the reply.
  const lastUser = converted.findLastIndex((message) => message.role === 'user');
  if (lastUser >= 0) converted[lastUser].content += '\n\n/no_think';
  converted.push({ role: 'assistant', content: '<think>\n\n</think>\n\n' });
  return converted;
}

export function aiReady(s = {}) {
  return AI_PROVIDERS[aiProviderOf(s)].keyRequired ? !!s.aiApiKey : true;
}

export function aiAuthHeaders(s = {}) {
  if (aiProviderOf(s) === 'anthropic') {
    return s.aiApiKey ? {
      'x-api-key': s.aiApiKey,
      'anthropic-version': '2023-06-01',
      // Without it the API refuses calls made from a web page.
      'anthropic-dangerous-direct-browser-access': 'true',
    } : {};
  }
  return AI_PROVIDERS[aiProviderOf(s)].keyRequired && s.aiApiKey
    ? { Authorization: `Bearer ${s.aiApiKey}` }
    : {};
}

// Ollama serves image parts only for models that ship a vision projector, so
// the provider alone can't answer this — the model name has to. Anything not
// listed here stays text-only and its image flows degrade to simulated instead
// of 400ing on an unsupported content part.
export const VISION_MODEL_PATTERNS = [
  /minicpm-?v/i, /minicpm[-\s]?om/i, /-vl\b/i, /vl[-:]\d/i, /llava/i, /moondream/i,
  /pixtral/i, /llama4/i, /gemma3:(4|12|27)b/i, /vision[-\s]?lma/i,
];

export const modelSupportsVision = (model) => VISION_MODEL_PATTERNS.some((re) => re.test(String(model ?? '')));

export function aiSupportsVision(s = {}) {
  if (AI_PROVIDERS[aiProviderOf(s)].vision !== false) return true;
  return modelSupportsVision(s.aiModel);
}

// Ollama keeps every model it recently served resident for its keep-alive
// window, so switching models would leave the old one eating RAM next to the
// new one — two models at once on an 8 GB machine. This asks the daemon to
// evict everything it has loaded except the model just selected. Only models
// /api/ps reports as loaded are touched (a keep_alive:0 request to an unloaded
// model would make Ollama load it just to unload it).
export async function unloadOtherOllamaModels(settings) {
  const base = String(settings?.aiBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (settings?.aiProvider !== 'ollama' || !/^https?:\/\//.test(base)) return [];
  const root = base.replace(/\/v1$/, '');
  try {
    const data = await fetchJson(`${root}/api/ps`, { timeoutMs: 5000 });
    const keep = String(settings.aiModel ?? '').trim();
    const stopped = [];
    for (const m of data?.models ?? []) {
      const name = String(m?.name ?? '');
      if (!name || name === keep) continue;
      try {
        // /api/generate answers as a stream, not a JSON document, so this one
        // call is status-checked rather than parsed.
        const un = await fetch(`${root}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: name, keep_alive: 0 }),
          signal: AbortSignal.timeout(5000),
        });
        if (un.ok) stopped.push(name);
      } catch { /* daemon went away mid-way — nothing to report */ }
    }
    return stopped;
  } catch {
    return [];
  }
}

export function downscale(dataUrl, max = 1024) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|log|ya?ml)$/i;

export function fileKind(file) {
  const type = String(file?.type || '');
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('text/') || TEXT_EXT.test(String(file?.name || ''))) return 'text';
  return 'file';
}

// Resolves null on read failure so a bad file never wedges the caller's await.
export function readFile(file, mode = 'dataUrl') {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
    r.onerror = () => resolve(null);
    if (mode === 'text') r.readAsText(file);
    else r.readAsDataURL(file);
  });
}

export function clipText(text, max = 8000) {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}\n…[${s.length - max} more characters clipped]` : s;
}

// Sample evenly spaced frames: models can't take a video part, but they can read
// a few stills from it. Resolves [] when the file can't be decoded in-browser.
export function videoFrames(dataUrl, count = 3, max = 768) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const frames = [];
    let settled = false;
    let timer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(frames);
    };
    // A codec the browser can't seek would otherwise hang the analysis forever.
    timer = setTimeout(finish, 15000);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onerror = finish;
    video.onloadedmetadata = () => {
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur <= 0) { finish(); return; }
      void (async () => {
        for (let i = 0; i < count; i += 1) {
          if (settled) return;
          const at = Math.min(dur * 0.98, (dur * (i + 0.5)) / count);
          await new Promise((res) => { video.onseeked = res; video.currentTime = at; });
          const w = Math.min(max, video.videoWidth || max);
          const h = Math.max(1, Math.round((w * (video.videoHeight || 1)) / (video.videoWidth || 1)));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(video, 0, 0, w, h);
          frames.push(await downscale(canvas.toDataURL('image/png'), max));
        }
        finish();
      })();
    };
    video.src = dataUrl;
  });
}

// Attachment payload for an OpenAI-compatible chat message: document text goes to
// every model, image parts only to vision-capable ones.
export function attachmentContent(prompt, files, { vision = true } = {}) {
  const docs = [];
  const images = [];
  for (const f of files ?? []) {
    if (f?.text) docs.push(`--- ${f.name} ---\n${clipText(f.text)}`);
    if (!vision) continue;
    if (f?.dataUrl) images.push(f.dataUrl);
    for (const frame of f?.frames ?? []) images.push(frame);
  }
  const text = [prompt, docs.length ? `Attached documents:\n\n${docs.join('\n\n')}` : '']
    .filter(Boolean)
    .join('\n\n');
  return [
    { type: 'text', text },
    ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
  ];
}

// The native route controls runner memory; mmap keeps CPU-only weights file-backed instead of anonymous.
// Other Ollama models also go through the native route: the OpenAI-compatible
// /v1 one cannot set the context size, and Ollama's default for some models
// (qwen2.5vl: 39 GiB) is more memory than a laptop has.
export const OLLAMA_CTX = 8192;

// Claude's own Messages API. The current models refuse `temperature` and always
// think, and thinking counts against max_tokens: a caller's small reply cap
// (16 for the connection test) would end the call before any answer, so it is
// not passed on and low effort keeps the reply quick instead.
const CLAUDE_MAX_TOKENS = 16_000;

const claudeContent = (content) => (typeof content === 'string' ? content : content.map((part) => {
  if (part.type !== 'image_url') return part;
  const url = part.image_url.url;
  const data = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  return {
    type: 'image',
    source: data ? { type: 'base64', media_type: data[1], data: data[2] } : { type: 'url', url },
  };
}));

const systemText = (messages) => messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');

export const isClaude = (s) => ['anthropic', 'claudecode'].includes(aiProviderOf(s));

// Through the bridge, which asks the `claude` command signed in on this machine.
// Every caller sends one user message; only the last would be answered.
async function claudeCodeChat(settings, messages, timeoutMs) {
  const body = await fetchJson(aiEndpoint(settings, '/api/claude'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: aiModelOf(settings),
      system: systemText(messages),
      content: claudeContent(messages.findLast((m) => m.role === 'user')?.content ?? ''),
    }),
    timeoutMs: timeoutMs ?? aiTimeoutMs(settings),
  });
  return body.text ?? '';
}

async function claudeChat(settings, messages, timeoutMs) {
  const system = systemText(messages);
  const body = await fetchJson(aiEndpoint(settings, '/messages'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...aiAuthHeaders(settings) },
    body: JSON.stringify({
      model: aiModelOf(settings),
      max_tokens: CLAUDE_MAX_TOKENS,
      output_config: { effort: 'low' },
      ...(system ? { system } : {}),
      messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: claudeContent(m.content) })),
    }),
    timeoutMs: timeoutMs ?? aiTimeoutMs(settings),
  });
  if (body.stop_reason === 'refusal') throw new Error('Claude declined to answer this request.');
  if (body.stop_reason === 'max_tokens') throw new Error('Claude ran out of output space before finishing.');
  return (body.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export async function aiChat(settings, messages, { temperature = 0.2, json = false, maxTokens, timeoutMs } = {}) {
  if (aiProviderOf(settings) === 'claudecode') return claudeCodeChat(settings, messages, timeoutMs);
  if (aiProviderOf(settings) === 'anthropic') return claudeChat(settings, messages, timeoutMs);
  const qwen = isQwen3Vl8b(settings);
  const native = aiProviderOf(settings) === 'ollama';
  const payload = qwen
    ? {
        model: aiModelOf(settings), temperature, messages: nativeMessages(messages),
        stream: false, raw: true, think: false, ...(json ? { format: 'json' } : {}), keep_alive: '10m',
        options: {
          num_ctx: 4096, num_gpu: 0, num_thread: 8, use_mmap: true, temperature,
          ...(maxTokens ? { num_predict: maxTokens } : {}),
        },
      }
    : native ? {
        model: aiModelOf(settings), messages: nativeMessages(messages, false), stream: false, keep_alive: '10m',
        ...(json ? { format: 'json' } : {}),
        options: { num_ctx: OLLAMA_CTX, temperature, ...(maxTokens ? { num_predict: maxTokens } : {}) },
      }
    : {
        model: aiModelOf(settings), temperature, messages,
        ...(maxTokens ? { max_tokens: maxTokens } : {}), ...(json ? aiJsonMode(settings) : {}),
      };
  const body = await fetchJson(native ? nativeChatEndpoint(settings) : chatEndpoint(settings), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...aiAuthHeaders(settings) },
    body: JSON.stringify(payload),
    timeoutMs: timeoutMs ?? aiTimeoutMs(settings),
  });
  return native ? body.message?.content ?? '' : body.choices?.[0]?.message?.content ?? '';
}

// Local models wrap JSON in prose and sometimes emit more than one object, so a
// greedy first-{ to last-} span swallows the chatter between them and fails to
// parse. Walk balanced objects instead and keep the first that is real JSON.
export function parseJsonLoose(text) {
  const str = String(text ?? '');
  const direct = [str.trim(), ...[...str.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1].trim())];
  for (const c of direct) {
    try { return JSON.parse(c); } catch { /* try the next shape */ }
  }
  let depth = 0;
  let start = -1;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth < 0) { depth = 0; start = -1; continue; }
      if (depth === 0 && start >= 0) {
        try { return JSON.parse(str.slice(start, i + 1)); } catch { start = -1; }
      }
    }
  }
  return null;
}

const MAX_SHOT_MB = 25;
// Why a dropped or picked file cannot be a chart screenshot, or null.
export function imageRefusal(file) {
  if (!String(file?.type ?? '').startsWith('image/')) return 'Only images can be analysed — try a PNG or JPG screenshot.';
  if (file.size > MAX_SHOT_MB * 1024 * 1024) return `That image is over ${MAX_SHOT_MB} MB — crop it or save it smaller.`;
  return null;
}

// A JPEG small enough for the committed database (the bridge refuses > 200 KB).
const MAX_SIDE = 1000;
export function toJpeg(canvas) {
  const scale = Math.min(1, MAX_SIDE / Math.max(canvas.width, canvas.height));
  const out = document.createElement('canvas');
  out.width = Math.round(canvas.width * scale);
  out.height = Math.round(canvas.height * scale);
  out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
  for (const q of [0.72, 0.55, 0.4]) {
    const url = out.toDataURL('image/jpeg', q);
    if (url.length <= 200 * 1024) return url;
  }
  return null;
}
