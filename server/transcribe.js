// ── Optional local dictation (Whisper, on this machine) ──────────────────────
// Off unless FXORBIT_WHISPER=1. Same library as the headline model
// (server/sentiment.js), which is not a dependency: `npm i --no-save
// @huggingface/transformers`. The model (Xenova/whisper-base, multilingual,
// ~80 MB quantized) downloads from Hugging Face on first use into
// ~/.cache/fxorbit/models. Audio is sent from the page to this bridge only and
// never leaves the machine, unlike the browser's own dictation in Chrome.

import os from 'node:os';
import path from 'node:path';

const MODEL = process.env.FXORBIT_WHISPER_MODEL || 'Xenova/whisper-base';
export const SAMPLE_RATE = 16000;
export const MAX_SECONDS = 60;

export const whisperEnabled = () => process.env.FXORBIT_WHISPER === '1';

let recognise = null; // (Float32Array) => Promise<string>
let loading = null;
let loadError = null;

// Loads in the background: the first request is answered "loading", not held for the download.
function startLoading() {
  if (recognise || loading || loadError) return;
  loading = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = path.join(os.homedir(), '.cache', 'fxorbit', 'models');
    const pipe = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8' });
    recognise = async (audio) => String((await pipe(audio, { chunk_length_s: 30, stride_length_s: 5 }))?.text ?? '').trim();
    console.log(`[whisper] ${MODEL} ready`);
  })().catch((err) => {
    loadError = String(err?.message ?? err);
    console.warn(`[whisper] off: ${loadError}. Install with: npm i --no-save @huggingface/transformers`);
  }).finally(() => { loading = null; });
}

export function whisperStatus() {
  if (whisperEnabled()) startLoading();
  return { enabled: whisperEnabled(), model: MODEL, ready: !!recognise, error: loadError };
}

// Test seam: a stand-in recogniser instead of the model.
export function setRecogniser(fn) { recognise = fn; loadError = null; }

// Raw little-endian 32-bit float samples, mono, 16 kHz → { text } or { error, code }.
export async function transcribe(buf) {
  if (!recognise && !whisperEnabled()) return { code: 503, error: 'Local dictation is off: start the bridge with FXORBIT_WHISPER=1.' };
  if (!recognise) {
    startLoading();
    return { code: 503, error: loadError ? `Local dictation failed to load: ${loadError}` : 'The dictation model is still loading (first use downloads ~80 MB). Try again in a minute.' };
  }
  if (!buf?.length || buf.length % 4) return { code: 400, error: 'expected 32-bit float audio samples' };
  if (buf.length / 4 > MAX_SECONDS * SAMPLE_RATE) return { code: 413, error: `over ${MAX_SECONDS} seconds of audio` };
  const audio = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  if (audio.some((x) => !Number.isFinite(x))) return { code: 400, error: 'bad audio samples' };
  return { text: await recognise(audio) };
}
