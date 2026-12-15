import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gauge } from 'lucide-react';
import { engine } from '../data/marketEngine';
import { currencyStrength, strongestVsWeakest } from '../utils/strength';
import { strengthHistory } from '../utils/analytics';

const REFRESH_MS = 5_000;

// "+0.17%", "-0.10%", and "0.00%" (never "-0.00%") for a near-flat currency.
const pct = (v) => (Math.abs(v) < 0.005 ? '0.00%' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);

// Live pairs only: a simulated walk's daily change says nothing about a currency.
const read = () => {
  const live = engine.getSnapshot().filter((s) => s.tv);
  const rank = currencyStrength(live);
  return { rank, pick: strongestVsWeakest(rank, live.map((s) => s.symbol)), pairs: live.length };
};

// One fixed colour per currency (a validated eight-hue set, dark steps), so a
// currency keeps its colour whichever pairs are enabled.
const LINE_COLORS = {
  EUR: '#338ced', USD: '#e76624', GBP: '#00a888', JPY: '#d28e05', CHF: '#e24d8b', AUD: '#0aac23', CAD: '#9887ef', NZD: '#eb6263',
};
const W = 1100;
const H = 240;
const M = { l: 44, r: 46, t: 10, b: 22 };

// Hourly bars of the live FX pairs (loaded on first use), for the lines.
const readHistory = () => strengthHistory(engine.getSnapshot().filter((s) => s.tv)
  .map((s) => ({ base: s.base, quote: s.quote, group: s.group, bars: engine.liveCandles(s.symbol, '1H') ?? [] })));

// The same score through the last 24 hours, one line per currency, named at
// its end; hover for every currency's value at that hour.
function StrengthLines({ hist }) {
  const [hover, setHover] = useState(null);
  const ccys = Object.keys(hist.lines).filter((c) => hist.lines[c].some((v) => v != null))
    .sort((a, b) => (hist.lines[b].at(-1) ?? 0) - (hist.lines[a].at(-1) ?? 0));
  if (!ccys.length) return <p className="empty">Loading hourly bars for your FX pairs…</p>;
  const vals = ccys.flatMap((c) => hist.lines[c]).filter((v) => v != null);
  const lim = Math.max(0.1, ...vals.map(Math.abs));
  const n = hist.times.length;
  const x = (k) => M.l + (k / (n - 1)) * (W - M.l - M.r);
  const y = (v) => M.t + ((lim - v) / (2 * lim)) * (H - M.t - M.b);
  // End labels pushed apart so they never overprint.
  const ends = ccys.map((c) => ({ c, y: y(hist.lines[c].at(-1) ?? 0) }));
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 11);
  // ...and back up from the bottom edge if the stack ran past it.
  const bottom = H - M.b;
  for (let i = ends.length - 1; i >= 0; i--) ends[i].y = Math.min(ends[i].y, i === ends.length - 1 ? bottom : ends[i + 1].y - 11);
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - M.l) / (W - M.l - M.r)) * (n - 1)))));
  };
  const at = hover == null ? null : ccys.map((c) => ({ c, v: hist.lines[c][hover] })).filter((p) => p.v != null).sort((a, b) => b.v - a.v);
  const hourLabel = (k) => `${String(new Date(hist.times[k] * 1000).getUTCHours()).padStart(2, '0')}:00`;
  return (
    <div className="sl-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="sl-chart" role="img" onMouseMove={onMove} onMouseLeave={() => setHover(null)}
        aria-label={`Currency strength over the last 24 hours. Now: ${ccys.map((c) => `${c} ${pct(hist.lines[c].at(-1) ?? 0)}`).join(', ')}`}>
        {[lim, lim / 2, 0, -lim / 2, -lim].map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'sl-zero' : 'sl-grid'} />
            <text x={M.l - 6} y={y(v) + 3} textAnchor="end" className="sl-axis">{pct(v)}</text>
          </g>
        ))}
        {[0, Math.floor((n - 1) / 2), n - 1].map((k) => (
          <text key={k} x={x(k)} y={H - 6} textAnchor={k === 0 ? 'start' : k === n - 1 ? 'end' : 'middle'} className="sl-axis">
            {k === n - 1 ? `${hourLabel(k)} UTC` : hourLabel(k)}
          </text>
        ))}
        {ccys.map((c) => {
          const d = hist.lines[c].map((v, k) => (v == null ? null : `${x(k)},${y(v)}`)).filter(Boolean).join(' L');
          return <path key={c} d={`M${d}`} fill="none" stroke={LINE_COLORS[c] ?? '#94a3b8'} strokeWidth="2" strokeLinejoin="round"
            opacity={at && !at.some((p) => p.c === c) ? 0.3 : 1} />;
        })}
        {ends.map(({ c, y: ly }) => (
          <text key={c} x={W - M.r + 6} y={ly + 3} className="sl-end" fill={LINE_COLORS[c] ?? '#94a3b8'}>{c}</text>
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={H - M.b} className="sl-cross" />}
      </svg>
      <p className="hm-note">Each line is the currency's change since 24 hours ago, from hourly bars; <i>Now</i> counts from the previous daily close, so the two can differ.</p>
      {at && (
        <div className="sl-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{hourLabel(hover)} UTC</b>
          {at.map((p) => (
            <span key={p.c}><i style={{ background: LINE_COLORS[p.c] ?? '#94a3b8' }} />{p.c} <span className="num">{pct(p.v)}</span></span>
          ))}
        </div>
      )}
    </div>
  );
}

// Currency strength: each currency's average 24 h change across the enabled
// FX pairs it is in, as bars either side of zero, or as lines through the day.
export default function StrengthMeter() {
  const [view, setView] = useState(read);
  const [mode, setMode] = useState('now');
  const [hist, setHist] = useState(() => ({ times: [], lines: {} }));
  useEffect(() => {
    const id = setInterval(() => setView(read()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (mode !== 'day') return undefined;
    const id = setInterval(() => setHist(readHistory()), REFRESH_MS);
    return () => clearInterval(id);
  }, [mode]);
  const { rank, pick } = view;
  const max = Math.max(0.05, ...rank.map((r) => Math.abs(r.score)));

  return (
    <section className="panel rise strength">
      <div className="panel-head">
        <div className="head-col">
          <span className="panel-title"><Gauge size={14} /> Currency Strength</span>
          <span className="panel-sub">Average 24 h change across your enabled FX pairs · describes the day so far, not a forecast</span>
        </div>
        <div className="pills">
          <button type="button" className={`pill${mode === 'now' ? ' active' : ''}`} aria-pressed={mode === 'now'} onClick={() => setMode('now')}>Now</button>
          <button type="button" className={`pill${mode === 'day' ? ' active' : ''}`} aria-pressed={mode === 'day'} onClick={() => { setHist(readHistory()); setMode('day'); }}>Last 24 h</button>
        </div>
      </div>
      {rank.length >= 2 && mode === 'day' ? <StrengthLines hist={hist} /> : rank.length < 2 ? (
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
