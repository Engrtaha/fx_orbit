// ── Currency strength ───────────────────────────────────────────────────────
// Each currency's average move over the day across the FX pairs it is in: a
// pair's change counts for its base and against its quote. EUR/USD +0.4% is
// EUR +0.4 and USD -0.4. Metals, indices, stocks and coins are left out (gold
// is not a currency's strength). It describes the day so far; it is not a
// forecast.

const FX_GROUPS = new Set(['Major', 'Cross', 'Exotic']);

// pairs: [{symbol, base, quote, group, changePct}] -> [{ccy, score, n, pairs}],
// strongest first. score is in percent.
export function currencyStrength(pairs) {
  const acc = new Map();
  for (const p of pairs ?? []) {
    if (!FX_GROUPS.has(p.group) || !Number.isFinite(p.changePct) || !p.base || !p.quote) continue;
    for (const [ccy, sign] of [[p.base, 1], [p.quote, -1]]) {
      const a = acc.get(ccy) ?? { sum: 0, n: 0, pairs: [] };
      a.sum += sign * p.changePct;
      a.n += 1;
      a.pairs.push(p.symbol);
      acc.set(ccy, a);
    }
  }
  return [...acc].map(([ccy, a]) => ({ ccy, score: a.sum / a.n, n: a.n, pairs: a.pairs }))
    .sort((x, y) => y.score - x.score || x.ccy.localeCompare(y.ccy));
}

// The tradable pair furthest apart in the ranking (strong vs weak), among the
// symbols given: BUY when the strong currency is the base, SELL when it is the
// quote. null when fewer than two currencies rank or no such pair is listed.
export function strongestVsWeakest(rank, symbols) {
  const have = new Set(symbols);
  let best = null;
  for (let i = 0; i < rank.length; i++) {
    for (let j = rank.length - 1; j > i; j--) {
      const gap = rank[i].score - rank[j].score;
      if (best && gap <= best.gap) continue;
      const [s, w] = [rank[i].ccy, rank[j].ccy];
      if (have.has(`${s}/${w}`)) best = { symbol: `${s}/${w}`, side: 'BUY', strong: s, weak: w, gap };
      else if (have.has(`${w}/${s}`)) best = { symbol: `${w}/${s}`, side: 'SELL', strong: s, weak: w, gap };
    }
  }
  return best;
}
