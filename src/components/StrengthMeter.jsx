import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gauge } from 'lucide-react';
import { engine } from '../data/marketEngine';
import { currencyStrength, strongestVsWeakest } from '../utils/strength';

const REFRESH_MS = 5_000;

// "+0.17%", "-0.10%", and "0.00%" (never "-0.00%") for a near-flat currency.
const pct = (v) => (Math.abs(v) < 0.005 ? '0.00%' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);

// Live pairs only: a simulated walk's daily change says nothing about a currency.
const read = () => {
  const live = engine.getSnapshot().filter((s) => s.tv);
  const rank = currencyStrength(live);
  return { rank, pick: strongestVsWeakest(rank, live.map((s) => s.symbol)), pairs: live.length };
};

// Currency strength: each currency's average 24 h change across the enabled
// FX pairs it is in, as bars either side of zero.
export default function StrengthMeter() {
  const [view, setView] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setView(read()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  const { rank, pick } = view;
  const max = Math.max(0.05, ...rank.map((r) => Math.abs(r.score)));

  return (
    <section className="panel rise strength">
      <div className="panel-head">
        <div className="head-col">
          <span className="panel-title"><Gauge size={14} /> Currency Strength</span>
          <span className="panel-sub">Average 24 h change across your enabled FX pairs · describes the day so far, not a forecast</span>
        </div>
      </div>
      {rank.length < 2 ? (
        <p className="empty">Needs live prices on at least one FX pair — connect the TradingView bridge in Settings.</p>
      ) : (
        <>
          <ul className="strength-bars" aria-label="Currency strength, strongest first">
            {rank.map((r) => {
              const w = (Math.abs(r.score) / max) * 50;
              return (
                <li key={r.ccy} title={`${r.ccy}: ${pct(r.score)} from ${r.n} pair${r.n === 1 ? '' : 's'} (${r.pairs.join(', ')})`}>
                  <span className="sb-ccy">{r.ccy}</span>
                  <span className="sb-track">
                    <span className="sb-zero" />
                    <span className={`sb-bar ${r.score >= 0 ? 'up' : 'dn'}`}
                      style={r.score >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
                  </span>
                  <span className="sb-val num">{pct(r.score)}</span>
                  <span className="sb-n dim">{r.n} pair{r.n === 1 ? '' : 's'}</span>
                </li>
              );
            })}
          </ul>
          {pick && (
            <p className="strength-pick">
              Furthest apart among your pairs:{' '}
              <Link to="/charts" state={{ symbol: pick.symbol }}>{pick.symbol}</Link>
              {' '}— <b>{pick.strong}</b> {pct(rank.find((r) => r.ccy === pick.strong).score)} vs <b>{pick.weak}</b>{' '}
              {pct(rank.find((r) => r.ccy === pick.weak).score)}. A currency ranked from one pair is a thin read.
            </p>
          )}
        </>
      )}
    </section>
  );
}
