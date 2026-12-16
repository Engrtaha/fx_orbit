import { useEffect, useState } from 'react';
import { Grid3x3, Scale } from 'lucide-react';
import { engine } from '../data/marketEngine';
import { MASK, isPrivate } from '../utils/format';
import { correlationMatrix, currencyExposure, overlappingBets } from '../utils/analytics';

const REFRESH_MS = 5_000; // cheap: the bars are cached by the engine
const MAX_SYMBOLS = 10; // a bigger grid stops being readable
const SAME_BET = 0.7;

// Blue when two instruments move together, orange when they move apart; the
// number is always printed, so the colour is never the only cue.
const corrTint = (r) => {
  if (r == null) return undefined;
  const a = 0.08 + 0.6 * Math.abs(r);
  return r >= 0 ? `rgba(56, 189, 248, ${a})` : `rgba(251, 146, 60, ${a})`;
};

// Risk at the stop in USD: what the trade loses if its stop, where it is now
// (after any trailing), is hit. A stop trailed past entry risks nothing.
const riskUsd = (t) => {
  const pip = engine.pipFor(t.symbol);
  const stop = Number(t.sl);
  if (!(pip > 0) || !Number.isFinite(stop)) return 0;
  const loss = (t.side === 'SELL' ? stop - Number(t.entry) : Number(t.entry) - stop);
  return Math.max(0, loss / pip) * (Number(t.lots) || 0) * engine.pipValueUsd(t.symbol);
};

const openTrades = () => engine.openPositions(); // live signals are positions too

// Hourly bars of the live instruments (loaded on first use), for correlation.
// The instruments you hold come first, so the same-bet check always covers them.
function readCorr() {
  const held = new Set(openTrades().map((t) => t.symbol));
  const live = engine.getSnapshot().filter((s) => s.tv)
    .sort((a, b) => Number(held.has(b.symbol)) - Number(held.has(a.symbol))).slice(0, MAX_SYMBOLS);
  const series = live.map((s) => ({ symbol: s.symbol, bars: engine.liveCandles(s.symbol, '1H') ?? [] }));
  return { corr: correlationMatrix(series), loading: series.filter((s) => !s.bars.length).length, live: live.length };
}

const readExposure = () => currencyExposure(openTrades(), { leanOf: (s, side) => engine.currencyLean(s, side), riskOf: riskUsd });

function useTicker(read) {
  const [v, setV] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setV(read()), REFRESH_MS);
    let seen = engine.tradesVersion;
    const unsub = engine.subscribe(() => {
      if (engine.tradesVersion === seen) return;
      seen = engine.tradesVersion;
      setV(read());
    });
    return () => { clearInterval(id); unsub(); };
  }, [read]);
  return v;
}

const short = (sym) => sym.replace('/', '');

export function CorrelationPanel() {
  const { corr, loading, live } = useTicker(readCorr);
  const open = openTrades();
  const overlaps = overlappingBets(open, corr, SAME_BET);
  // Every pair of open instruments has a number: only then is "no overlap" a finding.
  const idx = new Map(corr.symbols.map((s, i) => [s, i]));
  const syms = [...new Set(open.map((t) => t.symbol))];
  const checked = syms.every((a, i) => syms.slice(i + 1).every((b) => idx.has(a) && idx.has(b) && corr.m[idx.get(a)][idx.get(b)] != null));
  return (
    <section className="panel rise risk-panel">
      <div className="panel-head">
        <div className="head-col">
          <span className="panel-title"><Grid3x3 size={14} /> Pair correlation</span>
          <span className="panel-sub">hourly returns, last 120 hours · +1 moves together, −1 moves opposite</span>
        </div>
      </div>
      {live < 2 ? (
        <p className="empty">Needs live prices on at least two instruments — connect the TradingView bridge in Settings.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="corr-grid" aria-label="Correlation of hourly returns">
              <thead>
                <tr><th />{corr.symbols.map((s) => <th key={s} scope="col">{short(s)}</th>)}</tr>
              </thead>
              <tbody>
                {corr.symbols.map((a, i) => (
                  <tr key={a}>
                    <th scope="row">{short(a)}</th>
                    {corr.m[i].map((r, j) => (
                      <td key={corr.symbols[j]} style={{ background: i === j ? undefined : corrTint(r) }}
                        title={i === j ? a : `${a} vs ${corr.symbols[j]}: ${r == null ? 'not enough shared hours yet' : r.toFixed(2)}`}>
                        {i === j ? '' : r == null ? '—' : r.toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {loading > 0 && <p className="dim risk-note">Loading hourly bars for {loading} instrument{loading === 1 ? '' : 's'}…</p>}
          {overlaps.length > 0 ? (
            <ul className="risk-warn">
              {overlaps.map((o) => (
                <li key={`${o.a}${o.b}`}>
                  Your open <b>{o.a}</b> and <b>{o.b}</b> trades are close to one bet (correlation {o.r.toFixed(2)}): together they risk more than either stop says.
                </li>
              ))}
            </ul>
          ) : open.length < 2 ? (
            <p className="dim risk-note">Fewer than two open trades: nothing to compare yet.</p>
          ) : checked ? (
            <p className="dim risk-note">No two open trades are the same bet (|correlation| ≥ {SAME_BET}).</p>
          ) : (
            <p className="dim risk-note">Same-bet check not done yet: some open instruments have no shared hourly bars here.</p>
          )}
        </>
      )}
    </section>
  );
}

export function ExposurePanel() {
  const rows = useTicker(readExposure);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  const money = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${isPrivate() ? MASK : `$${Math.abs(v).toFixed(2)}`}`;
  return (
    <section className="panel rise risk-panel">
      <div className="panel-head">
        <div className="head-col">
          <span className="panel-title"><Scale size={14} /> Currency exposure</span>
          <span className="panel-sub">open trades' risk at their current stop, by the currency each is long (right) or short (left)</span>
        </div>
      </div>
      {!rows.length ? (
        <p className="empty">No open trades on currency pairs.</p>
      ) : (
        <ul className="strength-bars" aria-label="Net exposure per currency">
          {rows.map((r) => {
            const w = (Math.abs(r.net) / max) * 50;
            return (
              <li key={r.ccy} title={`${r.ccy}: long in ${r.long}, short in ${r.short} open trade${r.long + r.short === 1 ? '' : 's'}`}>
                <span className="sb-ccy">{r.ccy}</span>
                <span className="sb-track">
                  <span className="sb-zero" />
                  <span className={`sb-bar ${r.net >= 0 ? 'up' : 'dn'}`}
                    style={r.net >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
                </span>
                <span className="sb-val num">{money(r.net)}</span>
                <span className="sb-n dim">{r.net > 0 ? 'long' : r.net < 0 ? 'short' : 'flat'} · {r.long + r.short} trade{r.long + r.short === 1 ? '' : 's'}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
