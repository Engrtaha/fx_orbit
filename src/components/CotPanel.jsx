import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { fetchContext } from '../data/tvClient';

// Commitments of Traders (CFTC, weekly): the share of large speculators'
// contracts that are long in each currency's future, as bars either side of
// 50%. Futures are against the US dollar; USD is the dollar index. A crowded
// extreme is what traders watch, not a timing signal.
const ORDER = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'MXN', 'XAU', 'XAG', 'BTC', 'ETH'];
const k = (v) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${(Math.abs(v) / 1000).toFixed(1)}k`;

export default function CotPanel() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    fetchContext('/api/cot').then(
      (r) => { if (live) setState(r.ok ? { cur: r.currencies } : { error: r.error }); },
      (err) => { if (live) setState({ error: err.message }); },
    );
    return () => { live = false; };
  }, []);
  const rows = ORDER.filter((c) => state.cur?.[c]).map((c) => ({ ccy: c, ...state.cur[c] }));
  const date = rows[0]?.date;

  return (
    <section className="panel rise cot-panel">
      <div className="panel-head">
        <div className="head-col">
          <span className="panel-title"><Users size={14} /> Speculator positioning (COT)</span>
          <span className="panel-sub">
            Large speculators in the CFTC&apos;s weekly report{date ? `, positions on ${date}` : ''} · futures against the dollar · context, not a signal
          </span>
        </div>
      </div>
      {!rows.length ? (
        <p className="empty">{state.loading ? 'Loading the CFTC report…' : `No report: ${state.error ?? 'nothing came back'}`}</p>
      ) : (
        <ul className="strength-bars cot" aria-label="Share of speculators' contracts that are long, per currency">
          {rows.map((r) => {
            const lean = r.longPct - 0.5;
            const w = Math.min(50, Math.abs(lean) * 100);
            return (
              <li key={r.ccy} title={`${r.ccy}: ${Math.round(r.longPct * 100)}% of speculators' contracts long, net ${k(r.net)} contracts`
                + `${Number.isFinite(r.change) ? `, ${k(r.change)} on the week` : ''}`
                + `${r.rank == null ? '' : `; ${Math.round(r.rank * 100)}% of the way from the most short to the most long of the last 6 months`}`}>
                <span className="sb-ccy">{r.ccy}</span>
                <span className="sb-track">
                  <span className="sb-zero" />
                  <span className={`sb-bar ${lean >= 0 ? 'up' : 'dn'}`}
                    style={lean >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
                </span>
                <span className="sb-val num">{Math.round(r.longPct * 100)}% long</span>
                <span className="sb-n dim num">{Number.isFinite(r.change) ? `${k(r.change)} wk` : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
