import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart } from 'lightweight-charts';
import { ArrowDownRight, ArrowUpRight, FastForward, Pause, Play, SkipForward, X } from 'lucide-react';
import { CHART_TIMEFRAMES, atrAt, engine, fmt } from '../data/marketEngine';
import { loadSettings } from '../data/settings';
import { fetchBacktestBars } from '../data/tvClient';
import { REPLAY_KEY, closeReplayTrade, openReplayTrade, replayStats, stepReplayTrade } from '../utils/replay';
import { crosshairTime } from '../utils/time';
import { wheelScrollsPage } from '../utils/chartWheel';

const SPEEDS = [1, 2, 5, 10];
const LEAD_BARS = 120; // history shown before the start date

const loadSession = () => {
  try { return JSON.parse(localStorage.getItem(REPLAY_KEY)) ?? []; } catch { return []; }
};
const saveSession = (trades) => {
  try { localStorage.setItem(REPLAY_KEY, JSON.stringify(trades.slice(0, 500))); } catch { /* storage full */ }
};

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

  const wrapRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const linesRef = useRef([]);
  const shownRef = useRef(0);

  const load = async () => {
    setPlaying(false);
    setOpen(null);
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

  // The open trade's levels on the chart.
  useEffect(() => {
    const s = seriesRef.current;
    if (!s) return;
    for (const l of linesRef.current) s.removePriceLine(l);
    linesRef.current = open ? [
      [open.entry, '#22d3ee', LineStyle.Solid, 'Entry'], [open.sl, '#fb4b6a', LineStyle.Dashed, 'SL'], [open.tp, '#2dd4a7', LineStyle.Dashed, 'TP'],
    ].map(([price, color, lineStyle, title]) => s.createPriceLine({ price, color, lineStyle, lineWidth: 1, axisLabelVisible: true, title })) : [];
  }, [open]);

  const step = (n = 1) => {
    if (!bars.length) return;
    let next = cursor;
    let trade = open;
    const closed = [];
    for (let k = 0; k < n && next < bars.length - 1; k++) {
      next += 1;
      const after = stepReplayTrade(trade, bars[next]);
      if (after !== trade && after?.status === 'closed') { closed.push(after); trade = null; } else trade = after;
    }
    setCursor(next);
    setOpen(trade);
    if (closed.length) record(closed);
    if (next >= bars.length - 1) setPlaying(false);
  };
  const record = (closed) => {
    setSession((cur) => {
      const nextSession = [...closed.map((t) => ({ ...t, symbol, tf })), ...cur];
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
  const spread = (engine.defs.get(symbol)?.spread ?? 0) * engine.pipFor(symbol);
  const place = (side) => {
    if (!bar || open || !(atr > 0)) return;
    setOpen(openReplayTrade({ side, bar, stopDist: atr * stopAtr, rr, spread }));
  };
  const closeNow = () => {
    if (!open || !bar) return;
    record([closeReplayTrade(open, bar)]);
    setOpen(null);
  };
  const stats = replayStats(session);
  const dec = engine.defs.get(symbol)?.decimals ?? 5;

  return (
    <div className="page replay-page">
      <p className="strat-lead rise">Step through past bars and practise your entries. Replay trades stay in this browser and never touch the paper account.</p>

      <section className="panel rise replay-controls">
        <select className="inp sm" aria-label="Instrument" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
          {pairs.map((p) => <option key={p.symbol}>{p.symbol}</option>)}
        </select>
        <select className="inp sm" aria-label="Timeframe" value={tf} onChange={(e) => setTf(e.target.value)}>
          {CHART_TIMEFRAMES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input className="inp sm" type="date" aria-label="Start date" value={start} onChange={(e) => setStart(e.target.value)} />
        <button className="btn primary sm" onClick={load}>Load</button>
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
          {bar && <span className="dim replay-at">{crosshairTime(bar.time)} · close {fmt(bar.close, dec)}</span>}
        </div>
        <div className="replay-bar">
          <span className="k">Stop</span>
          <input className="inp sm" type="number" min="0.2" max="10" step="0.1" aria-label="Stop in ATR" value={stopAtr} onChange={(e) => setStopAtr(Number(e.target.value) || 1.4)} />
          <span className="k">× ATR · target</span>
          <input className="inp sm" type="number" min="0.5" max="10" step="0.5" aria-label="Target in R" value={rr} onChange={(e) => setRr(Number(e.target.value) || 2)} />
          <span className="k">R</span>
          <button className="btn sm buy" onClick={() => place('BUY')} disabled={!bar || !!open}><ArrowUpRight size={13} /> Buy</button>
          <button className="btn sm sell" onClick={() => place('SELL')} disabled={!bar || !!open}><ArrowDownRight size={13} /> Sell</button>
          {open && (
            <>
              <span className="dim">{open.side} at {fmt(open.entry, dec)} · SL {fmt(open.sl, dec)} · TP {fmt(open.tp, dec)}</span>
              <button className="btn ghost sm" onClick={closeNow}><X size={13} /> Close at this bar</button>
            </>
          )}
        </div>
      </section>

      <section className="panel rise">
        <div className="panel-head">
          <span className="panel-title">Practice results</span>
          <span className="panel-sub">{stats.count} trades · win {Math.round(stats.winRate * 100)}% · {stats.avgR >= 0 ? '+' : ''}{stats.avgR}R per trade · {stats.totalR >= 0 ? '+' : ''}{stats.totalR}R total</span>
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
                      <td>{t.symbol} · {t.tf}</td>
                      <td className={t.side === 'BUY' ? 'up' : 'dn'}>{t.side}</td>
                      <td className="dim">{crosshairTime(t.openedAt)}</td>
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
