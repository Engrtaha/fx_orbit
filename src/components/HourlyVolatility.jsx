import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { SESSIONS, SESSION_INFO, engine, sessionOpen } from '../data/marketEngine';
import { hourlyVolatility } from '../utils/analytics';

const REFRESH_MS = 5_000; // cheap: the bars are cached by the engine
const H = 150;

const read = (symbol) => {
  const live = engine.getSnapshot().filter((s) => s.tv).map((s) => s.symbol);
  const sym = live.includes(symbol) ? symbol : live[0] ?? null;
  const bars = sym ? engine.liveCandles(sym, '1H') : null;
  return { live, sym, bars, hours: bars ? hourlyVolatility(bars, engine.pipFor(sym)) : null };
};

// Each UTC hour's average range for one instrument, from its last ~300 hourly
// bars: when it usually moves, and when it sleeps.
export default function HourlyVolatility() {
  const [symbol, setSymbol] = useState(null);
  const [v, setV] = useState(() => read(null));
  useEffect(() => {
    const id = setInterval(() => setV(read(symbol)), REFRESH_MS);
    return () => clearInterval(id);
  }, [symbol]);
  const pick = (s) => { setSymbol(s); setV(read(s)); };
  const nowH = new Date().getUTCHours();
  const max = Math.max(0, ...(v.hours ?? []).map((h) => h.avg ?? 0));
  const days = v.bars ? Math.round(v.bars.length / 24) : 0;
  const top = max > 0 ? v.hours.map((h, k) => ({ k, avg: h.avg ?? 0 })).sort((a, b) => b.avg - a.avg).slice(0, 3) : [];
  return (
    <section className="panel settings-section rise hv-panel">
      <div className="panel-head">
        <div className="head-col">
          <span className="panel-title"><Activity size={14} /> When it moves</span>
          <span className="panel-sub">average range of each UTC hour, in pips{days ? `, over the last ~${days} days` : ''} · the past, not a forecast</span>
        </div>
        {v.live.length > 0 && (
          <select className="inp sm" aria-label="Instrument" value={v.sym ?? ''} onChange={(e) => pick(e.target.value)}>
            {v.live.map((s) => <option key={s}>{s}</option>)}
          </select>
        )}
      </div>
      {!v.live.length ? (
        <p className="empty">Needs live prices — connect the TradingView bridge in Settings.</p>
      ) : !v.hours || max === 0 ? (
        <p className="empty">Loading hourly bars for {v.sym}…</p>
      ) : (
        <>
          <div className="hv-chart" role="img"
            aria-label={`${v.sym} average hourly range. Busiest hours: ${top.map((t) => `${String(t.k).padStart(2, '0')}:00 ${t.avg.toFixed(1)} pips`).join(', ')}`}>
            {v.hours.map((h, k) => (
              <div key={k} className={`hv-col${k === nowH ? ' now' : ''}`}
                title={`${String(k).padStart(2, '0')}:00–${String((k + 1) % 24).padStart(2, '0')}:00 UTC: ${h.avg == null ? 'no bars' : `${h.avg.toFixed(1)} pips on average over ${h.n} bars`}`}>
                <i style={{ height: `${h.avg ? Math.max(2, (h.avg / max) * H) : 0}px` }} />
                <span>{k % 3 === 0 ? String(k).padStart(2, '0') : ''}</span>
              </div>
            ))}
          </div>
          <div className="hv-sessions" aria-hidden="true">
            {SESSIONS.map((s) => (
              <div key={s.name} className="hv-sess">
                {Array.from({ length: 24 }, (_, k) => (
                  <i key={k} style={sessionOpen(s, k) ? { background: SESSION_INFO[s.name].color } : undefined} />
                ))}
                <span>{s.name}</span>
              </div>
            ))}
          </div>
          <p className="hm-note">
            Busiest: {top.map((t, i) => <span key={t.k}>{i ? ' · ' : ''}<b>{String(t.k).padStart(2, '0')}:00</b> {t.avg.toFixed(1)} pips</span>)}.
            The highlighted bar is the hour now ({String(nowH).padStart(2, '0')}:00 UTC).
          </p>
        </>
      )}
    </section>
  );
}
