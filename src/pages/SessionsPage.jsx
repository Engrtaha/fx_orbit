import { useEffect, useState } from 'react';
import { Moon } from 'lucide-react';
import { KILL_ZONES, SESSIONS, SESSION_INFO, hourLabel, killZoneUtc, marketClosed, reopenLabel } from '../data/marketEngine';
import HourlyVolatility from '../components/HourlyVolatility';
import { HALAL } from '../data/halal';

const inWindow = ([a, b], h) => (a < b ? h >= a && h < b : h >= a || h < b);

export default function SessionsPage() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const hour = now.getUTCHours() + now.getUTCMinutes() / 60;
  const hhmm = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;

  // These are clock windows, not market state: over the weekend the tape is
  // shut even while London or New York "should" be open, so nothing on this
  // page may claim LIVE until the desk reopens.
  const closed = marketClosed(now);
  const shut = closed.closed;
  const sessions = SESSIONS.map((x) => ({ ...x, ...SESSION_INFO[x.name], key: x.name }));
  const zones = KILL_ZONES.map((kz) => ({ ...kz, range: killZoneUtc(kz, now) }));

  return (
    <div className="page sessions-page">
      <p className="strat-lead rise">Session times, macro kill zones &amp; optimal trading windows</p>

      <section className="panel sessions-clock rise" style={{ animationDelay: '40ms' }}>
        <div>
          <div className="k">Current UTC Time</div>
          <div className="v">{hhmm}</div>
        </div>
        <div className="session-chips">
          {sessions.map((s) => {
            const live = !shut && inWindow(s.utc, hour);
            return (
              <span key={s.key} className={`sess-chip${live ? ' live' : ''}${shut ? ' shut' : ''}`} style={live ? { '--chip': s.color } : undefined}>
                {s.name}
                {live && <i />}
                {live && <b>LIVE</b>}
                {shut && <b>CLOSED</b>}
              </span>
            );
          })}
        </div>
      </section>

      {shut && (
        <div className="sess-closed rise" style={{ animationDelay: '60ms' }}>
          <Moon size={17} />
          <div>
            <b>Market closed for the weekend</b>
            <span>
              The session and kill-zone windows below are clock times only — the FX tape shut
              Friday 17:00 New York and reopens {reopenLabel(closed.reopensAt)}. {HALAL ? 'US stocks trade 9:30–16:00 New York, Monday to Friday.' : 'Crypto pairs trade 24/7.'}
            </span>
          </div>
        </div>
      )}

      <div className="session-cards">
        {sessions.map((s, i) => {
          const live = !shut && inWindow(s.utc, hour);
          return (
            <section
              key={s.key}
              className={`panel session-card rise${live ? ' open' : ''}`}
              style={{ '--accent': s.color, animationDelay: `${100 + i * 60}ms` }}
            >
              <div className="sc-head">
                <i style={{ background: s.color }} />
                <b style={{ color: s.color }}>{s.name} Session</b>
              </div>
              <div className="sc-time">{hourLabel(s.utc[0])} – {hourLabel(s.utc[1])} UTC</div>
              <p className="sc-desc">{s.desc}</p>
              <div className="sc-pairs">
                {s.pairs.map((p) => <span key={p}>{p}</span>)}
              </div>
            </section>
          );
        })}
      </div>

      <section className="panel settings-section rise" style={{ animationDelay: '260ms' }}>
        <div className="panel-head">
          <span className="panel-title">Macro Kill Zones &amp; Premium Windows</span>
        </div>
        <div className="kz-list">
          {zones.map((kz) => (
            <div key={kz.name} className={`kz-row${!shut && inWindow(kz.range, hour) ? ' active' : ''}`}>
              <span className="kz-badge">KZ</span>
              <div className="kz-body">
                <b>{kz.name}</b>
                <span>{kz.desc}</span>
              </div>
              <span className="kz-time" title={`${hourLabel(kz.ny[0])} – ${hourLabel(kz.ny[1])} New York`}>
                {hourLabel(kz.range[0])} – {hourLabel(kz.range[1])} UTC
              </span>
            </div>
          ))}
        </div>
      </section>

      <HourlyVolatility />
    </div>
  );
}
