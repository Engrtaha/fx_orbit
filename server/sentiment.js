// ── Optional headline sentiment model (FinBERT, local) ───────────────────────
// Off unless FXORBIT_SENTIMENT=1, and its library is not a dependency: enable
// it with `npm i --no-save @huggingface/transformers`. The model
// (Xenova/finbert, the transformers.js build of ProsusAI/finbert, ~111 MB
// quantized) downloads from Hugging Face on first use into
// ~/.cache/fxorbit/models and runs on this machine; headlines never leave it.
//
// FinBERT was trained on equity/financial news: it says whether a headline
// reads positive or negative, not for which currency. The client uses its read
// only where its own keyword read found no direction (newsEngine.deskAnalysis),
// and only at MIN_SCORE confidence or more.

import os from 'node:os';
import path from 'node:path';

export const MIN_SCORE = 0.8;
const MODEL = process.env.FXORBIT_SENTIMENT_MODEL || 'Xenova/finbert';
const LABELS = { positive: 'bullish', negative: 'bearish' };
const MAX_CACHE = 5000;

export const sentimentEnabled = () => process.env.FXORBIT_SENTIMENT === '1';

let classify = null; // (texts) => Promise<[{ label, score }]>
let loading = null;
let loadError = null;

// Loads in the background: a request never waits minutes for the download.
function startLoading() {
  if (classify || loading || loadError) return;
  loading = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = path.join(os.homedir(), '.cache', 'fxorbit', 'models');
    const pipe = await pipeline('text-classification', MODEL, { dtype: 'q8' });
    classify = async (texts) => (await pipe(texts)).map((r) => (Array.isArray(r) ? r[0] : r));
    console.log(`[sentiment] ${MODEL} ready`);
  })().catch((err) => {
    loadError = String(err?.message ?? err);
    console.warn(`[sentiment] off: ${loadError}. Install with: npm i --no-save @huggingface/transformers`);
  }).finally(() => { loading = null; });
}

export function sentimentStatus() {
  return { enabled: sentimentEnabled(), model: MODEL, ready: !!classify, error: loadError };
}

// Test seam: inject a classifier instead of the model.
export function setClassifier(fn) { classify = fn; loadError = null; }

const reads = new Map(); // title -> 'bullish' | 'bearish' | null

// Adds `modelSentiment` to headline items (not calendar events) the model reads
// with confidence. Items are returned unchanged until the model is ready.
export async function scoreHeadlines(items) {
  if (!classify) {
    if (sentimentEnabled()) startLoading();
    return items;
  }
  const heads = items.filter((i) => i.kind === 'headline' && i.title);
  let todo = [...new Set(heads.map((i) => i.title).filter((t) => !reads.has(t)))];
  // Clear a full cache before deciding what to score: clearing after dropped
  // the labels of this response's already-cached headlines.
  if (todo.length && reads.size + todo.length > MAX_CACHE) {
    reads.clear();
    todo = [...new Set(heads.map((i) => i.title))];
  }
  if (todo.length) {
    try {
      const out = await classify(todo);
      todo.forEach((t, k) => {
        const r = out[k];
        reads.set(t, r && r.score >= MIN_SCORE ? LABELS[String(r.label).toLowerCase()] ?? null : null);
      });
    } catch (err) {
      console.warn(`[sentiment] scoring failed: ${err?.message ?? err}`);
      return items;
    }
  }
  return items.map((i) => (i.kind === 'headline' && reads.get(i.title) ? { ...i, modelSentiment: reads.get(i.title) } : i));
}
