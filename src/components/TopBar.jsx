import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Globe, Moon, Eye, EyeOff } from 'lucide-react';
import { SESSIONS, engine, fmt, marketClosed, reopenLabel, sessionOpen } from '../data/marketEngine';
import { loadSettings, saveSettings } from '../data/settings';
import { isPrivate } from '../utils/format';
import { getTvStatus, subscribeTvStatus } from '../data/tvClient';
import { Badges, Delta } from './shared';

// Holds the price subscription itself, so a tick re-renders the bar and not the
// whole layout and the page under it (History recomputed every stat 4x a second).
export default function TopBar({ eyebrow = 'FxOrbit Terminal', title = 'Market Analysis' }) {
  const [pairs, setPairs] = useState(() => engine.getSnapshot());
  useEffect(() => engine.subscribe(setPairs), []);
  const { defaultPair } = loadSettings();
  const selected = pairs.find((p) => p.symbol === defaultPair) ?? pairs[0];
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [tv, setTv] = useState(() => getTvStatus());
  const navigate = useNavigate();

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => subscribeTvStatus(setTv), []);

  // The badge used to be decoration; it has to report the feed the prices
  // actually came from, otherwise a dead bridge looks like a live terminal.
  // A higher-timeframe bar marks a pair tv before any price, so the badge asks
  // whether a real price arrived (engine.feedStatus).
  const waiting = pairs.filter((p) => engine.feedStatus(engine.getState(p.symbol)) !== 'live').map((p) => p.symbol);
  const live = waiting.length < pairs.length;
  const closed = marketClosed();
  // Crypto never shuts, so the weekend close only closes the terminal when no
  // always-open instrument is enabled.
  const anyAlwaysOpen = pairs.some((p) => p.alwaysOpen);
  const shut = closed.closed && !anyAlwaysOpen;
  // SIM means one thing: the live feed is switched off in Settings and the prices
  // are the demo walk. With the feed on, a link that is down or has sent nothing
  // yet is CONNECTING or WAITING, and every price holds at the last real one.
  const feedOn = !!loadSettings().tvEnabled;
  const badge = shut ? 'CLOSED' : live ? 'LIVE' : !feedOn ? 'SIM' : tv.state === 'open' ? 'WAITING' : 'CONNECTING';
  const feedHint = shut
    ? `Market is closed for the weekend — the tape holds Friday's last print. It reopens ${reopenLabel(closed.reopensAt)}.`
    : live
      ? closed.closed
        ? `Weekend — FX and index desks hold Friday's last print until ${reopenLabel(closed.reopensAt)}; crypto pairs stream 24/7.`
        : `TradingView bridge is streaming quotes on ${tv.url}${waiting.length ? ` — no fresh price yet for ${waiting.join(', ')}` : ''}`
      : !feedOn
        ? 'Live feed is off — these prices are a demo. Turn on TradingView in Settings to stream real quotes.'
        : tv.state === 'open'
          ? `Connected to the bridge at ${tv.url} — waiting for the first price. Nothing is simulated.`
          : `Reconnecting to the bridge at ${tv.url || 'the configured URL'} — prices hold at the last real quote until it is back. Nothing is simulated.`;

  const results = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return [];
    return pairs.filter((p) => p.symbol.includes(q) || p.base.includes(q) || p.quote.includes(q)).slice(0, 6);
  }, [query, pairs]);

  const openSessions = SESSIONS.filter((s) => sessionOpen(s, now.getUTCHours()))
    .map((s) => s.name);

  const utc = now.toISOString().slice(11, 19);

  const pick = (symbol) => {
    navigate('/charts', { state: { symbol } });
    setQuery('');
  };

  return (
    <header className="topbar">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
      </div>

      {/* Focus is tracked on the whole box, so tabbing from the input into a
          result keeps the list open; it closes once focus leaves the box. */}
      <div
        className="searchbox"
        onFocus={() => setFocused(true)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
      >
        <Search size={15} />
        <input
          aria-label="Search instruments"
          placeholder="Search instruments — EUR/USD, Gold, US100…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) pick(results[0].symbol); }}
        />
        {focused && results.length > 0 && (
          <div className="search-drop">
            {results.map((p) => (
              <button
                type="button"
                key={p.symbol}
                className="search-item"
                // Safari and Firefox on macOS do not focus a clicked button, so
                // the box would lose focus and drop the list before the click.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p.symbol)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <Badges base={p.base} quote={p.quote} size={22} />
                  <b>{p.symbol}</b>
                  <span style={{ color: 'var(--faint)', fontSize: 11 }}>{p.group}</span>
                </span>
                <Delta value={p.changePct} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="topbar-right">
        <div className="session-chip">
          <Globe size={13} />
          <span>
            {shut ? (
              <>Market closed · <b>reopens {reopenLabel(closed.reopensAt)}</b></>
            ) : closed.closed ? (
              <>Weekend — FX reopens <b>{reopenLabel(closed.reopensAt)}</b> · crypto live</>
            ) : openSessions.length > 0 ? (
              <><b>{openSessions.join(' · ')}</b> session{openSessions.length > 1 ? 's' : ''} live</>
            ) : (
              'Markets transitioning'
            )}
          </span>
        </div>

        <div className="clock-chip">
          <span className="t">{utc}</span>
          <span className="s">UTC Time</span>
        </div>

        <button type="button" className="privacy-btn" aria-pressed={isPrivate()} onClick={() => saveSettings({ privacy: !isPrivate() })}
          title={isPrivate() ? 'Show dollar amounts' : 'Hide dollar amounts (privacy mode for screenshots and screen sharing)'}
          aria-label={isPrivate() ? 'Show dollar amounts' : 'Hide dollar amounts'}>
          {isPrivate() ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>

        <div className={`live-badge${shut ? ' closed' : live ? '' : ' sim'}`} title={feedHint}>
          {shut ? <Moon size={12} /> : <span className="live-dot" />}
          {badge}
        </div>

        {selected && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Badges base={selected.base} quote={selected.quote} size={26} />
            <div>
              <div className="num" style={{ fontSize: 13, fontWeight: 600 }}>
                {fmt(selected.mid, selected.decimals)}
              </div>
              <div style={{ fontSize: 9.5, color: 'var(--faint)', letterSpacing: '0.08em' }}>
                {selected.symbol} MID
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
