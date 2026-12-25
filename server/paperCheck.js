// ── Paper fills against the replay ───────────────────────────────────────────
// For each book the paper runner has armed: the trades its rule makes on the
// saved bars since the book was armed, matched one by one to the journal's
// trades of that book. A trade the replay has and the journal lacks was missed
// (or the runner was down); one the journal has and the replay lacks was opened
// on a price the saved bars do not show. No difference is what "the paper
// account trades the rule that was backtested" means.
//
// The armed list comes from the runner itself (src/data/team.js reports it to
// the bridge), with whether the engine will trade each book at all: an armed
// book whose stored backtest no longer covers it is skipped without a word.

import { appCosts } from './factory.js';

const STEP = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1H': 3600, '4H': 14400, '1D': 86400 };
const iso = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16) + 'Z' : null);

// books: the runner's armed books ({ id, pair, timeframes, covered, backtestAt, … });
// trades: the journal; barsOf(symbol, tf): saved bars (unix seconds) or null;
// fns: { backtestStrategy, swapCost }; r(trade): a closed trade's result in R.
export function paperCheck({ books, trades, barsOf, fns, defs, r }) {
  const rows = (books ?? []).map((book) => {
    const tf = book.timeframes?.[0];
    const step = STEP[tf];
    const def = defs.find((d) => d.symbol === book.pair);
    // The book's forward test starts at the backtest that armed it (marketEngine.forwardCheck).
    const since = Number(book.backtestAt) || 0;
    const mine = trades.filter((t) => t.source === 'Strategy' && t.strategyId === book.id && (Number(t.openedAt) || 0) >= since);
    const row = { id: book.id, title: book.title, pair: book.pair, tf, since: iso(since), journal: mine.length };
    if (!book.covered) return { ...row, problem: 'armed, but its stored backtest does not cover it: the engine does not trade it. Backtest it again on the Strategies page.' };
    const bars = def && step ? barsOf(book.pair, tf) : null;
    if (!bars?.length) return { ...row, problem: 'no saved bars to replay it on' };
    const through = (bars.at(-1).time + step) * 1000;
    // A replayed trade is entered at the close of its signal bar.
    const replay = fns.backtestStrategy(book, bars, appCosts(fns, def)).trades
      .map((t) => ({ ...t, at: (t.time + step) * 1000 })).filter((t) => t.at >= since);
    const left = [...mine];
    const missing = [];
    let matched = 0; let both = 0; let gap = 0;
    for (const t of replay) {
      const i = left.findIndex((j) => j.side === t.side && Math.abs(j.openedAt - t.at) <= step * 1000);
      if (i < 0) { missing.push({ at: iso(t.at), side: t.side, R: t.R }); continue; }
      const [j] = left.splice(i, 1);
      matched += 1;
      const jr = j.status === 'closed' ? r(j) : null;
      if (jr != null) { both += 1; gap += jr - t.R; }
    }
    // The replay leaves out a trade still open at its last bar, so only a journal
    // trade that closed inside the saved bars can be called extra.
    const extra = left.filter((j) => j.status === 'closed' && j.closedAt <= through).map((j) => ({ id: j.id, at: iso(j.openedAt), side: j.side, R: r(j) }));
    return {
      ...row, barsThrough: iso(through), replay: replay.length, matched, missing, extra,
      // Journal minus replay over the trades both closed: slippage and feed differences.
      avgRGap: both ? +(gap / both).toFixed(3) : null,
    };
  });
  const sum = (k) => rows.reduce((a, x) => a + (Array.isArray(x[k]) ? x[k].length : x[k] ?? 0), 0);
  const problems = rows.filter((x) => x.problem).length;
  return {
    ok: !problems && !sum('missing') && !sum('extra'),
    summary: `${rows.length} armed books, ${rows.length - problems} checked: the replay has ${sum('replay')} trades, the journal ${sum('journal')}; ${sum('matched')} match, ${sum('missing')} missing from the journal, ${sum('extra')} not in the replay${problems ? `; ${problems} with a problem` : ''}.`,
    note: 'The replay has no news pause: a missing trade beside a high-impact release is expected. It also knows nothing of the hours the runner was not running.',
    books: rows,
  };
}
