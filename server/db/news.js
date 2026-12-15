// ── News archive row mapper (table news_items, see ./sqlite.js) ──────────────
// Every item the desk pulls from the news proxy is upserted into the archive, so
// the terminal keeps a permanent record of what was published and when it was
// first seen — independent of the provider's short lookback window.

export const COLS = [
  'id', 'kind', 'feed', 'time', 'title', 'summary', 'url', 'source', 'impact',
  'sentiment', 'confidence', 'currencies', 'topics', 'currency', 'actual',
  'estimate', 'previous', 'unit',
];

import { int, str } from './tradeHistory.js';
const list = (v) => (Array.isArray(v) ? v.map((x) => String(x)).slice(0, 32) : []);

// Pure row mapper — one normalized news item in, one database row out.
export function newsRow(item) {
  return [
    str(item.id),
    str(item.kind),
    str(item.feed),
    int(item.time),
    str(item.title),
    str(item.summary),
    str(item.url),
    str(item.source),
    str(item.impact),
    str(item.sentiment),
    int(item.confidence),
    list(item.currencies),
    list(item.topics),
    str(item.currency),
    str(item.actual),
    str(item.estimate),
    str(item.previous),
    str(item.unit),
  ];
}
