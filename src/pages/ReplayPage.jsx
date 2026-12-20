import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart } from 'lightweight-charts';
import { ArrowDownRight, ArrowUpRight, EyeOff, FastForward, Flag, Pause, Play, SkipForward, X } from 'lucide-react';
import { CHART_TIMEFRAMES, atrAt, engine, fmt } from '../data/marketEngine';
import { money } from '../utils/format';
import { loadSettings } from '../data/settings';
import { fetchBacktestBars } from '../data/tvClient';
import {
  CHALLENGES_KEY, REPLAY_KEY, challengeEquity, challengeRisk, closeReplayTrade, judgeChallenge, newChallenge, openReplayTrade, replayStats,
  stepReplayTrade,
} from '../utils/replay';
import { PROP_PRESETS } from '../utils/propFirm';
import { verdictOf } from '../utils/tradeStats';
import { crosshairTime } from '../utils/time';
import { wheelScrollsPage } from '../utils/chartWheel';
import { HALAL } from '../data/halal';

const SPEEDS = [1, 2, 5, 10];
const LEAD_BARS = 120; // history shown before the start date
const DRILL_AHEAD = 300; // bars a blind drill leaves to trade after its start

const loadSession = () => {
  try { return JSON.parse(localStorage.getItem(REPLAY_KEY)) ?? []; } catch { return []; }
};
const saveSession = (trades) => {
  try { localStorage.setItem(REPLAY_KEY, JSON.stringify(trades.slice(0, 500))); } catch { /* storage full */ }
};
const loadAttempts = () => {
  try { return JSON.parse(localStorage.getItem(CHALLENGES_KEY)) ?? []; } catch { return []; }
};
// A trade closed inside a challenge: its R in money at the risk taken at entry.
const withPnl = (t) => (t?.cash ? { ...t, pnl: +(t.R * t.cash).toFixed(2) } : t);
const VERDICT_WORDS = { few: 'too few to judge', unclear: 'unclear', winning: 'winning', losing: 'losing' };

// Bar replay: step through past bars, trade at the latest close, see how it
// went. Practice only: replay trades stay in this browser and never reach the
// paper account (utils/replay.js). Opened from a trade's window it starts a
// little before that trade.
export default function ReplayPage() {
  const [params] = useSearchParams();
  const pairs = engine.getSnapshot();
  const [symbol, setSymbol] = useState(() => params.get('symbol') || loadSettings().defaultPair || pairs[0]?.symbol || 'EUR/USD');
  const [tf, setTf] = useState(() => (CHART_TIMEFRAMES.includes(params.get('tf')) ? params.get('tf') : '1H'));
  const [start, setStart] = useState(() => {
    const at = Number(params.get('at'));
    const d = at > 0 ? new Date(at) : new Date(Date.now() - 90 * 86400e3);
    return d.toISOString().slice(0, 10);
  });
  const [bars, setBars] = useState([]);
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [rr, setRr] = useState(2);
  const [stopAtr, setStopAtr] = useState(1.4);
  const [open, setOpen] = useState(null);
  const [session, setSession] = useState(loadSession);
  // Prop-firm challenge (utils/replay.js): lasts while this page is open.
  const [challenge, setChallenge] = useState(null);
  const [attempts, setAttempts] = useState(loadAttempts);
  const [plan, setPlan] = useState({ preset: Object.keys(PROP_PRESETS)[0], balance: 10000, riskPct: 1, limitDays: 30 });
  const running = challenge?.status === 'in progress';
  // Blind drill: a random instrument and start, with its name and dates hidden
  // and prices rebased to 100, so the trade is read from the bars alone.
  const [blind, setBlind] = useState(null); // { id, symbol, tf, at, revealed }
  const hidden = !!blind && !blind.revealed;

  const wrapRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const linesRef = useRef([]);
  const shownRef = useRef(0);

  const load = async () => {
    setPlaying(false);
    setOpen(null);
    setBlind(null);
    setStatus(`Loading ${symbol} ${tf} history…`);
    try {
      const { candles, source } = await fetchBacktestBars(loadSettings().tvBackendUrl, symbol, tf, { deep: true });
      const from = Date.parse(`${start}T00:00:00Z`) / 1000;
      const first = candles.findIndex((b) => b.time >= from);
      if (first < 0) { setStatus('No bars after that date.'); setBars([]); return; }
      setBars(candles);
      setCursor(Math.max(first, Math.min(LEAD_BARS, candles.length - 1)));
      shownRef.current = 0;
      // Short timeframes reach back weeks, not years.
      const late = candles[0].time > from + 86400 ? ` · this timeframe starts on ${new Date(candles[0].time * 1000).toISOString().slice(0, 10)}` : '';
      setStatus(`${candles.length} bars from ${source === 'dukascopy' ? 'Dukascopy' : 'TradingView'}${late}`);
    } catch (err) {
      setStatus(`Could not load history: ${err.message}. The replay needs the bridge.`);
    }
  };

  const startDrill = async () => {
    setPlaying(false);
    setOpen(null);
    const pool = pairs.map((p) => p.symbol);
    const sym = pool[Math.floor(Math.random() * pool.length)];
    setStatus('Loading a blind drill…');
    try {
      const { candles } = await fetchBacktestBars(loadSettings().tvBackendUrl, sym, tf, { deep: true });
      if (candles.length < LEAD_BARS + DRILL_AHEAD) { setStatus(`Not enough ${tf} history for a drill; try 1H or 4H.`); return; }
      const at = LEAD_BARS + Math.floor(Math.random() * (candles.length - LEAD_BARS - DRILL_AHEAD));
      const k = 100 / candles[at].close;
      setBars(candles.map((b) => ({ ...b, open: b.open * k, high: b.high * k, low: b.low * k, close: b.close * k })));
      setCursor(at);
      shownRef.current = 0;
      setBlind({ id: Date.now().toString(36), symbol: sym, tf, at: candles[at].time, scale: k, revealed: false });
      setStatus('Blind drill: the instrument and dates are hidden and prices start at 100. Reveal when you are done.');
    } catch (err) {
      setStatus(`Could not load history: ${err.message}. The replay needs the bridge.`);
    }
  };
  const reveal = () => {
    setBlind((b) => ({ ...b, revealed: true }));
    setStatus(`That was ${blind.symbol} ${blind.tf}, from ${new Date(blind.at * 1000).toISOString().slice(0, 10)} (prices still rebased).`);
  };

  // Chart created once.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const chart = createChart(el, {
      width: el.clientWidth, height: 420,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#7584a0', fontFamily: "'JetBrains Mono', monospace", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: 'rgba(148, 163, 184, 0.055)' }, horzLines: { color: 'rgba(148, 163, 184, 0.055)' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.12)' },
      timeScale: { borderColor: 'rgba(148, 163, 184, 0.12)', timeVisible: true, secondsVisible: false, rightOffset: 8 },
      localization: { timeFormatter: crosshairTime },
    });
    seriesRef.current = chart.addSeries(CandlestickSeries, {
      upColor: '#2dd4a7', downColor: '#fb4b6a', borderVisible: false, wickUpColor: '#2dd4a7', wickDownColor: '#fb4b6a',
    });
    chartRef.current = chart;
    const ro = new ResizeObserver((e) => chart.applyOptions({ width: Math.floor(e[0].contentRect.width) }));
    ro.observe(el);
    const release = wheelScrollsPage(el);
    return () => { release(); ro.disconnect(); chart.remove(); chartRef.current = null; seriesRef.current = null; };
  }, []);

  // Bars up to the cursor: the whole set on a jump back, one update per step.
  useEffect(() => {
    const s = seriesRef.current;
    if (!s || !bars.length) return;
    const upto = bars.slice(0, cursor + 1).map(({ time, open: o, high, low, close }) => ({ time, open: o, high, low, close }));
    if (shownRef.current === 0 || cursor < shownRef.current || cursor - shownRef.current > 50) s.setData(upto);
    else for (let k = shownRef.current + 1; k <= cursor; k++) s.update(upto[k]);
    shownRef.current = cursor;
  }, [bars, cursor]);

  // No time axis or crosshair date while a drill is hidden.
  useEffect(() => {
    chartRef.current?.applyOptions({ timeScale: { visible: !hidden }, localization: { timeFormatter: hidden ? () => '' : crosshairTime } });
  }, [hidden]);

  // The open trade's levels on the chart.
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    for (const l of linesRef.current) s.removePriceLine(l);
    linesRef.current = open ? [
      [open.entry, '#22d3ee', LineStyle.Solid, 'Entry'], [open.sl, '#fb4b6a', LineStyle.Dashed, 'SL'], [open.tp, '#2dd4a7', LineStyle.Dashed, 'TP'],
    ].map(([price, color, lineStyle, title]) => s.createPriceLine({ price, color, lineStyle, lineWidth: 1, axisLabelVisible: true, title })) : [];
  }, [open]);

  // A finished challenge goes to the list of attempts.
  const settle = (ch) => {
    setChallenge(ch);
    if (ch.status === 'in progress') return;
    setPlaying(false);
    setAttempts((cur) => {
      const next = [{
        id: ch.id, name: ch.name, status: ch.status, reason: ch.reason, symbol: ch.symbol, tf: ch.tf, startedAt: ch.startedAt, endedAt: ch.endedAt,
        trades: ch.trades.length, gainPct: +(((challengeEquity(ch) - ch.balance) / ch.balance) * 100).toFixed(2),
      }, ...cur].slice(0, 100);
      try { localStorage.setItem(CHALLENGES_KEY, JSON.stringify(next)); } catch { /* storage full */ }
      return next;
    });
  };
  const addToChallenge = (ch, t) => (ch && t?.cash ? { ...ch, trades: [...ch.trades, { closedAt: t.closedAt, pnl: t.pnl, R: t.R }] } : ch);

  const step = (n = 1) => {
    if (!bars.length) return;
    let next = cursor;
    let trade = open;
    let ch = challenge;
    const closed = [];
    for (let k = 0; k < n && next < bars.length - 1; k++) {
      next += 1;
      const after = stepReplayTrade(trade, bars[next]);
      if (after !== trade && after?.status === 'closed') {
        const done = withPnl(after);
        closed.push(done);
        ch = addToChallenge(ch, done);
        trade = null;
      } else trade = after;
      if (ch?.status === 'in progress') {
        ch = judgeChallenge(ch, trade, bars[next]);
        // A breached account closes what is open at that bar.
        if (ch.status !== 'in progress') {
          if (trade?.cash) {
            const done = withPnl(closeReplayTrade(trade, bars[next]));
            closed.push(done);
            ch = { ...ch, trades: [...ch.trades, { closedAt: done.closedAt, pnl: done.pnl, R: done.R }] };
            trade = null;
          }
          break;
        }
      }
    }
    setCursor(next);
    setOpen(trade);
    if (closed.length) record(closed);
    if (ch !== challenge) settle(ch);
    if (next >= bars.length - 1) setPlaying(false);
  };
  const record = (closed) => {
    setSession((cur) => {
      const nextSession = [...closed.map((t) => (blind ? { ...t, symbol: blind.symbol, tf: blind.tf, blind: true, drill: blind.id } : { ...t, symbol, tf })), ...cur];
      saveSession(nextSession);
      return nextSession;
    });
  };

  // Play: `speed` bars a second.
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; });
  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => stepRef.current(1), 1000 / speed);
    return () => clearInterval(id);
  }, [playing, speed]);

  const bar = bars[cursor];
  const atr = bars.length > 15 ? atrAt(bars, cursor) : null;
  const sym = blind ? blind.symbol : symbol;
  const spread = (engine.defs.get(sym)?.spread ?? 0) * engine.pipFor(sym) * (blind?.scale ?? 1);
  const place = (side) => {
    if (!bar || open || !(atr > 0)) return;
    const t = openReplayTrade({ side, bar, stopDist: atr * stopAtr, rr, spread });
    setOpen(t && running ? { ...t, cash: challengeRisk(challenge) } : t);
  };
  const closeNow = () => {
    if (!open || !bar) return;
    const done = withPnl(closeReplayTrade(open, bar));
    record([done]);
    setOpen(null);
    if (running && done.cash) settle(judgeChallenge(addToChallenge(challenge, done), null, bar));
  };
  const startChallenge = () => {
    if (!bar) return;
    setChallenge(newChallenge({ name: plan.preset, rules: PROP_PRESETS[plan.preset], balance: plan.balance, riskPct: plan.riskPct, limitDays: plan.limitDays, symbol: hidden ? 'Blind drill' : sym, tf, at: bar.time }));
  };
  const giveUp = () => settle({ ...challenge, status: 'failed', reason: 'Given up', endedAt: bar?.time ?? null });
  const stats = replayStats(session);
  const verdict = verdictOf(session.filter((t) => t.status === 'closed').map((t) => t.R));
  // Blind drills against trades where the instrument and date were known.
  const drills = verdictOf(session.filter((t) => t.status === 'closed' && t.blind).map((t) => t.R));
  const seen = verdictOf(session.filter((t) => t.status === 'closed' && !t.blind).map((t) => t.R));
  const rLine = (v) => `${v.n} trades, ${v.avgR >= 0 ? '+' : ''}${v.avgR.toFixed(2)}R per trade${v.n > 1 ? ` ±${(1.64 * v.se).toFixed(2)}` : ''}`;
  const passed = attempts.filter((a) => a.status === 'passed').length;
  const chEquity = challenge ? challengeEquity(challenge) : 0;
  const dec = blind ? 3 : engine.defs.get(symbol)?.decimals ?? 5;

  return (
    <div className="page replay-page">
      <p className="strat-lead rise">Step through past bars and practise your entries. Replay trades stay in this browser and never touch the paper account.</p>

      <section className="panel rise replay-controls">
        {hidden ? <span className="pill active">Hidden instrument · {blind.tf} · hidden date</span> : (
          <>
            <select className="inp sm" aria-label="Instrument" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
              {pairs.map((p) => <option key={p.symbol}>{p.symbol}</option>)}
            </select>
            <select className="inp sm" aria-label="Timeframe" value={tf} onChange={(e) => setTf(e.target.value)}>
              {CHART_TIMEFRAMES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <input className="inp sm" type="date" aria-label="Start date" value={start} onChange={(e) => setStart(e.target.value)} />
          </>
        )}
        <button className="btn primary sm" onClick={load} disabled={running} title={running ? 'Finish or give up the challenge first' : undefined}>Load</button>
        <button className="btn ghost sm" onClick={startDrill} disabled={running || !!open} title="A random instrument and date, both hidden, prices rebased to 100">
          <EyeOff size={13} /> Blind drill
        </button>
        {hidden && <button className="btn ghost sm" onClick={reveal} disabled={!!open}>Reveal</button>}
        <span className="dim" role="status">{status}</span>
      </section>

      <section className="panel rise">
        <div className="replay-chart" ref={wrapRef} />
        <div className="replay-bar">
          <button className="btn ghost sm" onClick={() => setPlaying((p) => !p)} disabled={!bars.length} aria-pressed={playing}>
            {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}
          </button>
          <button className="btn ghost sm" onClick={() => step(1)} disabled={!bars.length || playing}><SkipForward size={13} /> Next bar</button>
          <button className="btn ghost sm" onClick={() => step(10)} disabled={!bars.length || playing}><FastForward size={13} /> +10</button>
          <span className="k">Speed</span>
          {SPEEDS.map((s) => (
            <button key={s} className={`pill${speed === s ? ' active' : ''}`} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>
          ))}
          {bar && <span className="dim replay-at">{hidden ? 'date hidden' : crosshairTime(bar.time)} · close {fmt(bar.close, dec)}</span>}
        </div>
        <div className="replay-bar">
          <span className="k">Stop</span>
          <input className="inp sm" type="number" min="0.2" max="10" step="0.1" aria-label="Stop in ATR" value={stopAtr} onChange={(e) => setStopAtr(Number(e.target.value) || 1.4)} />
          <span className="k">× ATR · target</span>
          <input className="inp sm" type="number" min="0.5" max="10" step="0.5" aria-label="Target in R" value={rr} onChange={(e) => setRr(Number(e.target.value) || 2)} />
          <span className="k">R</span>
          <button className="btn sm buy" onClick={() => place('BUY')} disabled={!bar || !!open}><ArrowUpRight size={13} /> Buy</button>
          <button className="btn sm sell" onClick={() => place('SELL')} disabled={HALAL || !bar || !!open} title={HALAL ? 'Buy only: short selling is not allowed' : undefined}><ArrowDownRight size={13} /> Sell</button>
          {open && (
            <>
              <span className="dim">{open.side} at {fmt(open.entry, dec)} · SL {fmt(open.sl, dec)} · TP {fmt(open.tp, dec)}</span>
              <button className="btn ghost sm" onClick={closeNow}><X size={13} /> Close at this bar</button>
            </>
          )}
        </div>
      </section>

      <section className="panel rise replay-challenge">
        <div className="panel-head">
          <span className="panel-title"><Flag size={14} /> Prop-firm challenge</span>
          <span className="panel-sub">
            Pass or fail a funded-account challenge on these bars · {attempts.length ? `passed ${passed} of ${attempts.length}` : 'no attempts yet'} · practice, not a real evaluation
          </span>
        </div>
        {!challenge || !running ? (
          <div className="replay-bar">
            <select className="inp sm" aria-label="Challenge rules" value={plan.preset} onChange={(e) => setPlan({ ...plan, preset: e.target.value })}>
              {Object.keys(PROP_PRESETS).map((k) => <option key={k}>{k}</option>)}
            </select>
            <span className="k">Balance</span>
            <input className="inp sm bal" type="number" min="1000" step="1000" aria-label="Starting balance" value={plan.balance} onChange={(e) => setPlan({ ...plan, balance: Number(e.target.value) || 10000 })} />
            <span className="k">Risk %</span>
            <input className="inp sm" type="number" min="0.1" max="5" step="0.1" aria-label="Risk per trade, percent" value={plan.riskPct} onChange={(e) => setPlan({ ...plan, riskPct: Math.min(5, Number(e.target.value) || 1) })} />
            <span className="k">Days (0 = no limit)</span>
            <input className="inp sm" type="number" min="0" max="365" step="1" aria-label="Time limit in days" value={plan.limitDays} onChange={(e) => setPlan({ ...plan, limitDays: Number(e.target.value) || 0 })} />
            <button className="btn primary sm" onClick={startChallenge} disabled={!bar || !!open}>Start at this bar</button>
            {challenge && (
              <span className={challenge.status === 'passed' ? 'up' : 'dn'} role="status">
                <b>{challenge.status === 'passed' ? 'Passed' : 'Failed'}</b>: {challenge.reason}
              </span>
            )}
          </div>
        ) : (
          <div className="replay-bar" role="status">
            <b>{challenge.name}</b>
            <span>Balance {money(chEquity)} ({chEquity >= challenge.balance ? '+' : ''}{(((chEquity - challenge.balance) / challenge.balance) * 100).toFixed(2)}% of {challenge.rules.target}%)</span>
            <span className="dim">
              {challenge.check?.days ?? 0} of {challenge.rules.minDays} trading days · day loss limit {challenge.rules.dailyLoss}% · max loss {challenge.rules.maxLoss}%{challenge.rules.trailing ? ' trailing' : ''}
              {challenge.limitDays ? ` · day ${Math.max(0, Math.floor(((bar?.time ?? challenge.startedAt) - challenge.startedAt) / 86400))} of ${challenge.limitDays}` : ''}
            </span>
            <span className="dim">Next trade risks {challengeRisk(challenge).toFixed(2)}</span>
            <button className="btn ghost sm" onClick={giveUp}>Give up</button>
          </div>
        )}
        {attempts.length > 0 && (
          <div className="table-scroll">
            <table className="watch">
              <thead><tr><th>Rules</th><th>Bars</th><th>Started</th><th>Result</th><th className="num">Trades</th><th className="num">Gain</th></tr></thead>
              <tbody>
                {attempts.slice(0, 10).map((a) => (
                  <tr key={a.id}>
                    <td>{a.name}</td>
                    <td className="dim">{a.symbol} · {a.tf}</td>
                    <td className="dim">{crosshairTime(a.startedAt)}</td>
                    <td className={a.status === 'passed' ? 'up' : 'dn'}>{a.status === 'passed' ? 'Passed' : 'Failed'} · {a.reason}</td>
                    <td className="num">{a.trades}</td>
                    <td className={`num ${a.gainPct >= 0 ? 'up' : 'dn'}`}>{a.gainPct >= 0 ? '+' : ''}{a.gainPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel rise">
        <div className="panel-head">
          <span className="panel-title">Practice results</span>
          <span className="panel-sub">
            {stats.count} trades · win {Math.round(stats.winRate * 100)}% · {stats.avgR >= 0 ? '+' : ''}{stats.avgR}R per trade · {stats.totalR >= 0 ? '+' : ''}{stats.totalR}R total
            {stats.count > 0 && ` · ${VERDICT_WORDS[verdict.verdict]}${verdict.n > 1 ? ` (±${(1.64 * verdict.se).toFixed(2)}R)` : ''}`}
            {drills.n > 0 && <><br />Blind drills: {rLine(drills)} · with the chart known: {rLine(seen)}</>}
          </span>
          {session.length > 0 && (
            <button className="btn ghost xs" onClick={() => { if (window.confirm('Clear all practice trades in this browser?')) { setSession([]); saveSession([]); } }}>Clear</button>
          )}
        </div>
        {session.length === 0
          ? <p className="dim empty">No practice trades yet.</p>
          : (
            <div className="table-scroll">
              <table className="watch">
                <thead><tr><th>Instrument</th><th>Side</th><th>Opened</th><th>Exit</th><th className="num">R</th></tr></thead>
                <tbody>
                  {session.slice(0, 50).map((t) => (
                    <tr key={t.id}>
                      <td>{t.drill && t.drill === blind?.id && hidden ? 'Hidden' : `${t.symbol} · ${t.tf}`}{t.blind ? ' · blind' : ''}</td>
                      <td className={t.side === 'BUY' ? 'up' : 'dn'}>{t.side}</td>
                      <td className="dim">{t.drill && t.drill === blind?.id && hidden ? '—' : crosshairTime(t.openedAt)}</td>
                      <td className="dim">{t.reason}</td>
                      <td className={`num ${t.R > 0 ? 'up' : 'dn'}`}>{t.R > 0 ? '+' : ''}{t.R}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </div>
  );
}
