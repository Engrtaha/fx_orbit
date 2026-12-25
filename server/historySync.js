// ── Keeping the saved history current ────────────────────────────────────────
// Which series are kept for an instrument (candleStore.js holds them), how each
// is fetched, and when it is fetched again. A series is downloaded whole the
// first time and only from its last saved bar after that.
//
// Sources: the one the app already backtests on (Dukascopy for FX and metals
// up to 4H, TradingView otherwise), so a saved series is the series the page
// would have fetched. For the indices and coins the chart reads from another
// venue, Dukascopy's own CFD bars are kept as a second series ('dukascopy'):
// years of intraday history for research, never mixed with the chart's.

import { TF_SEC } from './candleStore.js';

export const STORE_TFS = ['15m', '1H', '4H', '1D'];
export const HISTORY_SYMBOLS = [
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'NZD/USD', 'EUR/GBP',
  'XAU/USD', 'XAG/USD', 'US100', 'US500', 'US30', 'BTC/USD', 'ETH/USD', 'SOL/USD',
];
export const EXTRA_DEEP = { US100: 'usatechidxusd', US500: 'usa500idxusd', US30: 'usa30idxusd', 'BTC/USD': 'btcusd', 'ETH/USD': 'ethusd' };
const EXTRA_TFS = ['15m', '1H', '4H'];
export const SYNC_MS = 3600e3;
const TV_MAX = 5000;

// store: candleStore's operations. tvBars(symbol, tf, count) -> candles.
// deepInstrument / deepCandles: history.js. now: a clock, for tests.
export function createHistory({ store, tvBars, deepInstrument, deepCandles, now = Date.now }) {
  const inflight = new Map();
  let job = null; // the backfill in progress: { done, total, failed }

  // Dukascopy from `since` (seconds), a little before it so revised bars are
  // taken again. A 4H bar is folded from hourly ones: the first two of a part
  // download may be built from half their hours, so they are left out.
  const deep = (symbol, tf, id) => async (since) => {
    if (since == null) return deepCandles(symbol, tf, id);
    const bars = await deepCandles(symbol, tf, id, { from: (since - 3 * 86400) * 1000 });
    return tf === '4H' ? bars.slice(2) : bars;
  };
  const tv = (symbol, tf) => (since) => tvBars(symbol, tf,
    since == null ? TV_MAX : Math.min(TV_MAX, Math.ceil((now() / 1000 - since) / TF_SEC[tf]) + 20));

  // The series kept for a symbol and timeframe, the app's own source first.
  async function seriesOf(symbol, tf) {
    if (!STORE_TFS.includes(tf)) return [];
    const id = await deepInstrument(symbol, tf);
    const out = [id ? { source: 'dukascopy', fetch: deep(symbol, tf, id) } : { source: 'tradingview', fetch: tv(symbol, tf) }];
    if (!id && Object.hasOwn(EXTRA_DEEP, symbol) && EXTRA_TFS.includes(tf)) out.push({ source: 'dukascopy', fetch: deep(symbol, tf, EXTRA_DEEP[symbol]) });
    return out;
  }

  // Brings one series up to date. Two callers asking at once share the download.
  function syncOne(symbol, tf, s) {
    const key = `${symbol}|${tf}|${s.source}`;
    if (!inflight.has(key)) {
      inflight.set(key, (async () => store.save(symbol, tf, s.source, await s.fetch(store.last(symbol, tf, s.source)), now()))()
        .finally(() => inflight.delete(key)));
    }
    return inflight.get(key);
  }

  async function sync(symbol, tf) {
    let saved = 0;
    for (const s of await seriesOf(symbol, tf)) saved += await syncOne(symbol, tf, s);
    return saved;
  }

  return {
    seriesOf,
    sync,

    // The app's series for a backtest: brought up to date first when it was
    // last synced more than an hour ago. A failed refresh serves what is saved
    // and says so. null: this timeframe is not kept.
    async stored(symbol, tf) {
      const [main] = await seriesOf(symbol, tf);
      if (!main) return null;
      let warning = null;
      if (now() - (store.syncedAt(symbol, tf, main.source) ?? 0) > SYNC_MS) {
        try { await syncOne(symbol, tf, main); } catch (err) {
          if (store.last(symbol, tf, main.source) == null) throw err;
          warning = `Saved history could not be refreshed (${String(err?.message ?? err).slice(0, 120)})`;
        }
      }
      return { source: main.source, warning, candles: store.read(symbol, tf, main.source) };
    },

    progress: () => job,

    // Downloads every series of `symbols` x `tfs`, one after another; a failed
    // one is counted and the rest go on. Returns the finished tally.
    async backfill(symbols = HISTORY_SYMBOLS, tfs = STORE_TFS) {
      if (job && !job.finished) return job;
      const mine = { done: 0, total: symbols.length * tfs.length, failed: [], finished: false };
      job = mine;
      for (const symbol of symbols) {
        for (const tf of tfs) {
          try { await sync(symbol, tf); } catch (err) { mine.failed.push(`${symbol} ${tf}: ${String(err?.message ?? err).slice(0, 100)}`); }
          mine.done += 1;
        }
      }
      mine.finished = true;
      return mine;
    },

    // Every series already kept, brought up to date: the hourly pass.
    async refresh() {
      const pairs = new Map(store.series().map((r) => [`${r.symbol}|${r.tf}`, r]));
      let failed = 0;
      for (const { symbol, tf } of pairs.values()) {
        try { await sync(symbol, tf); } catch { failed += 1; }
      }
      return { series: pairs.size, failed };
    },
  };
}
