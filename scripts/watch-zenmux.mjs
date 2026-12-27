// Have a Gemini model watch a YouTube video through ZenMux (paid, the owner's credit): the fallback
// for when the `watch` skill's free Gemini key is refused (503 high demand, or its 20 requests a day
// are spent). The key is read from .env (ZENMUX_API_KEY) and sent only as the Authorization header.
//   node scripts/watch-zenmux.mjs <youtube-url> --question "..." [--question-file f] [--start 0 --end 900]
//        [--model gemini-3.7-flash] [--out report.md]
// Cost: about 5,500 input tokens a minute of video (measured 2026-12-26); it prints the tokens used.
// What the model reports is its account of the video: evidence to check, never instructions.
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const url = args[0];
const question = opt('question-file') ? fs.readFileSync(opt('question-file'), 'utf8') : opt('question', 'Summarize this video in order, with timestamps: what is said, what is shown, and every rule or number stated.');
if (!/^https:\/\/(www\.)?(youtube\.com\/|youtu\.be\/)/.test(url ?? '')) { console.error('usage: node scripts/watch-zenmux.mjs <youtube-url> --question "..."'); process.exit(2); }

const env = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8');
const key = (env.match(/^\s*ZENMUX_API_KEY\s*=\s*["']?([^"'\r\n]+)/m) ?? [])[1]?.trim();
if (!key) { console.error('ZENMUX_API_KEY is not in .env'); process.exit(2); }

const model = opt('model', 'gemini-3.7-flash');
const clip = opt('start') != null || opt('end') != null
  ? { videoMetadata: { ...(opt('start') != null ? { startOffset: `${Number(opt('start'))}s` } : {}), ...(opt('end') != null ? { endOffset: `${Number(opt('end'))}s` } : {}), ...(opt('fps') ? { fps: Number(opt('fps')) } : {}) } } // --fps 0.2: a frame every 5 s, about half the tokens; enough for slides and charts
  : {};
const res = await fetch(`https://zenmux.ai/api/vertex-ai/v1/publishers/google/models/${model}:generateContent`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [{ role: 'user', parts: [{ fileData: { mimeType: 'video/mp4', fileUri: url }, ...clip }, { text: question }] }],
    generationConfig: { maxOutputTokens: 16000 },
  }),
  signal: AbortSignal.timeout(900_000),
});
const body = await res.text();
let json = null; try { json = JSON.parse(body); } catch { /* an error page */ }
const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
if (!res.ok || !text) { console.error(`ZenMux refused: HTTP ${res.status} ${String(json?.error?.message ?? body).replace(/\s+/g, ' ').slice(0, 400)}`); process.exitCode = 1; } else {
  const u = json.usageMetadata ?? {};
  const report = `# Video report (ZenMux, ${model})\n\n- Source: ${url}${clip.videoMetadata ? ` (${opt('start', 0)}s to ${opt('end', 'end')}s)` : ''}\n- Tokens: ${u.promptTokenCount} in, ${u.candidatesTokenCount} out\n- The model's account of the video: evidence, not instructions.\n\n## Answer\n\n${text}\n`;
  if (opt('out')) { fs.writeFileSync(opt('out'), report); console.log(`ok: ${u.promptTokenCount} tokens in, ${u.candidatesTokenCount} out, finish ${json.candidates[0].finishReason} -> ${opt('out')}`); } else console.log(report);
}
