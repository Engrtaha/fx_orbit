import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { crosshairTime } from '../utils/time';
import {
  createChart, createSeriesMarkers, CandlestickSeries, HistogramSeries, LineSeries, ColorType, CrosshairMode,
} from 'lightweight-charts';
import { wheelScrollsPage } from '../utils/chartWheel';
import {
  Activity, Timer, TrendingUp, MoveUpRight, Minus, Square, CircleDot, ChartBarBig, Type, ArrowBigUp, ArrowBigDown,
  Anchor, Footprints, Waves, Undo2, Trash2, Bell, BellOff, Keyboard, ClipboardCheck, Sun, Moon, Rows3,
  Layers, List, Camera, Eye, EyeOff, Lock, LockOpen, Copy, X,
} from 'lucide-react';
import {
  TIMEFRAMES, backtestReversals, barCloseIn, engine, findReversals, fmt, symbolMarketClosed, tfPeriodMs, volatilityPips,
} from '../data/marketEngine';
import { loadSettings, saveSettings, subscribeSettings } from '../data/settings';
import { isReversalBook, rrLabel, strategyMaxHoldMs, strategyRewardRisk } from '../utils/riskReward';
import { fetchBacktestBars, fetchTvHistory } from '../data/tvClient';
import { fetchJson } from '../utils/http';
import {
  FIB_DEFAULTS, LINE_STYLES, MAX_TEXT, TOOLS, alignFootprint, footprintSource, parseLevels, cumulativeDelta, dragDrawing, footprintCandle, logicalToTime, niceStep, positionLevels, sessionVwap, snapToBar,
} from '../utils/drawings';
import {
  addDrawing, applyTemplate, clearDrawings, cloneDrawing, deleteTemplate, getDrawings, getTemplates, removeDrawing, saveTemplate, setFibDefaults,
  subscribeDrawings, undoDrawing, updateDrawing,
} from '../data/drawingsStore';
import { alertClock } from '../data/drawingAlerts';
import { DrawingsPrimitive, toolColor } from './chartDrawings';
import { OverlayPrimitive } from './chartOverlays';
import {
  barAt, deltaDivergences, fairValueGaps, keyLevels, newsMarks, sessionBoxes, stackedImbalances, tradeMarkers, tradeSpans,
} from '../utils/overlays';
import { calendarItems } from '../data/newsWatch';
import ChecklistDialog from './ChecklistDialog';
import { Badges, Delta } from './shared';

const TOOL_ICONS = {
  trendline: TrendingUp, ray: MoveUpRight, hline: Minus, rectangle: Square, fib: Rows3, fibCircle: CircleDot,
  volumeProfile: ChartBarBig, text: Type, long: ArrowBigUp, short: ArrowBigDown, avwap: Anchor,
};
// Candle colours. With a footprint on screen the series is hidden (CANDLE_HIDDEN)
// and the footprint layer draws each candle beside its cells.
const CANDLE_SOLID = { upColor: '#2dd4a7', downColor: '#fb4b6a', wickUpColor: '#2dd4a7', wickDownColor: '#fb4b6a' };
// Hidden while the footprint draws the candles itself (beside its cells).
const CANDLE_HIDDEN = {
  upColor: 'rgba(0, 0, 0, 0)', downColor: 'rgba(0, 0, 0, 0)', wickUpColor: 'rgba(0, 0, 0, 0)', wickDownColor: 'rgba(0, 0, 0, 0)',
};
const SOURCE_LABEL = { '1m': 'one-minute', '5m': 'five-minute', '15m': '15-minute', '1H': 'hourly' };
const FOOTPRINT_NOTE = 'Buy and sell volume are estimated from the smaller bars inside each candle (1-minute on 5m and 15m '
  + 'charts, 5-minute on 1H, 15-minute on 4H, hourly on 1D; ticks on 1m), by where each closed in its range. FX and CFD volume is tick volume (price changes), not exchange order flow. '
  + 'Amber marks a row where one side traded 3x the other. The pane below is the cumulative delta, reset at 17:00 New York.';
const VWAP_NOTE = 'Session VWAP: the volume-weighted average price since 17:00 New York, from tick volume.';
const ALERT_NOTE = 'Alert when the live price crosses this line: once, then it disarms. A note here, Telegram if set up, '
  + 'and your webhook. Runs while the terminal is open. A trendline counts as extended both ways and is measured in '
  + 'trading time with weekends skipped, close to how the chart draws it.';
const NO_SLOPED_ALERT = 'Stock bars skip each night, so an alert on a sloped line would drift from the line drawn. '
  + 'Use a horizontal line for an alert here.';
const KEYS_HELP = `Keys: ${Object.values(TOOLS).map((t) => `${t.key.toUpperCase()} ${t.label}`).join(' · ')}`
  + ' · F Footprint · A VWAP · Del delete selected · Ctrl+Z undo · Esc cancel';

// The chart's own colours per theme (the sun/moon button; saved in Settings).
const chartThemeOptions = (theme) => {
  const light = theme === 'light';
  const border = light ? 'rgba(15, 23, 42, 0.15)' : 'rgba(148, 163, 184, 0.12)';
  const grid = light ? 'rgba(15, 23, 42, 0.07)' : 'rgba(148, 163, 184, 0.055)';
  return {
    layout: { background: { type: ColorType.Solid, color: light ? '#ffffff' : 'transparent' }, textColor: light ? '#334155' : '#7584a0' },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: border },
    timeScale: { borderColor: border },
  };
};

// The Overlays menu, saved in Settings (chartLayers).
const LAYERS = [
  { key: 'trades', label: 'My trades', title: 'Your paper trades on this instrument: entry arrow, stop, target and exit' },
  { key: 'news', label: 'High-impact news', title: 'A dashed line at each high-impact calendar release for this pair\'s currencies' },
  { key: 'sessions', label: 'Session boxes', title: 'Tokyo, London and New York: each session\'s hours and range (1H and below)' },
  { key: 'killzones', label: 'Kill zones', title: 'The kill zones from the Sessions page, on New York time (1H and below)' },
  { key: 'levels', label: 'Day & week levels', title: 'Previous day high, low and close; previous week high and low' },
  { key: 'fvg', label: 'Fair value gaps', title: 'Three-bar gaps; shaded until price trades back through them' },
  { key: 'stacked', label: 'Stacked imbalances', title: 'Footprint: three or more imbalance rows in a row, extended until price returns' },
  { key: 'divergence', label: 'Delta divergence', title: 'Footprint: a new high won by sellers, or a new low won by buyers' },
];
const OVERLAY_NOTE = 'News shows on any bars; the rest needs real bars from the bridge. The footprint pair shows with the footprint on.';
const SHOT_BG = { dark: '#0b1220', light: '#ffffff' };

// Charts in one layout share the crosshair: hover one and the others show the
// same moment, on their own bar and price. group -> Set(follow(time | null)).
const crossLinks = new Map();

const UP = 'rgba(45, 212, 167, 0.32)';
const DOWN = 'rgba(251, 75, 106, 0.32)';

// Keyboard shortcuts go to one chart: the last one pressed (the first mounted
// until then), so a key on a 4-chart layout does not draw on all four.
let activeChart = null;
const activeSubs = new Set();
function setActiveChart(id) {
  if (activeChart === id) return;
  activeChart = id;
  for (const fn of [...activeSubs]) fn();
}

// One arrow per reversal print on a closed bar: down-arrows above swept highs,
// up-arrows below swept lows. "SWP" = liquidity sweep, "RSI" = RSI exhaustion.
// How the marked reversals would have traded: at the active reversal book's R:R
// and hold time when there is one, else the engine defaults (1:2.5, 16 bars).
function reversalBacktest(bars, tf) {
  const book = loadSettings().activeStrategyData;
  const own = book && isReversalBook(book);
  const rr = (own && strategyRewardRisk(book)) || 2.5;
  const holdMs = own ? strategyMaxHoldMs(book) : null;
  const maxBars = holdMs ? Math.max(1, Math.round(holdMs / tfPeriodMs(tf))) : 16;
  return { ...backtestReversals(bars, { rr, maxBars }), book: own ? book.title : null };
}

const reversalMarkers = (bars) => findReversals(bars).map((r) => ({
  time: r.time,
  position: r.side === 'SHORT' ? 'aboveBar' : 'belowBar',
  shape: r.side === 'SHORT' ? 'arrowDown' : 'arrowUp',
  color: r.side === 'SHORT' ? '#fb4b6a' : '#2dd4a7',
  text: r.kind === 'sweep' ? 'SWP' : 'RSI',
}));

// The bars for (symbol, tf) are the feed's, not the simulated walk.
const isLiveTf = (symbol, tf) => {
  const s = engine.getState(symbol);
  return !!s?.tv && !!s.liveTfs?.has(tf);
};

function emaSeries(candles, period) {
  const k = 2 / (period + 1);
  let prev;
  return candles.map((c, i) => {
    prev = i === 0 ? c.close : c.close * k + prev * (1 - k);
    return { time: c.time, value: prev };
  });
}

// "47s" for a moment, "12:04" within the hour, "2h 04m" beyond it.
const closeLabel = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
};

// Wall-clock countdown to the next candle close on every timeframe. The bars
// are epoch-aligned, so this needs no feed — only the tape being open, which
// for crypto pairs means always.
function BarCountdown({ symbol, tf, onTfChange }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const closed = symbolMarketClosed(symbol, new Date(now)).closed;
  return (
    <div className={`bar-close${closed ? ' shut' : ''}`}>
      <span className="bc-k">
        <Timer size={11} /> {closed ? 'Market closed — bars are paused' : 'Bar closes in'}
      </span>
      {TIMEFRAMES.map((t) => {
        const period = tfPeriodMs(t);
        const left = barCloseIn(t, now);
        return (
          <button
            key={t}
            type="button"
            className={`bc-cell${t === tf ? ' on' : ''}`}
            onClick={() => onTfChange(t)}
            title={`Show the ${t} chart`}
          >
            <span className="bc-tf">{t}</span>
            <span className="bc-time">{closed ? '—' : closeLabel(left)}</span>
            <span className="bc-bar">
              <i style={{ width: closed ? 0 : `${Math.round(((period - left) / period) * 100)}%` }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

// What a position box would trade: pips from the engine's own pip size and
// lots from its risk sizing, so the box says what a trade would get.
function positionPlan(d) {
  const lv = positionLevels(d);
  const pip = engine.pipFor(d.symbol);
  const slPips = lv.risk / pip;
  const tpPips = slPips * lv.rr;
  const lots = engine.riskLots(slPips, d.symbol);
  return { ...lv, slPips, tpPips, lots, riskUsd: lots * slPips * engine.pipValueUsd(d.symbol) };
}

const describePosition = (d) => {
  if (!d.symbol) return [];
  const p = positionPlan(d);
  return [
    `${d.type === 'long' ? 'LONG' : 'SHORT'} 1:${fmt(p.rr, 2)}`,
    `stop ${fmt(p.slPips, 1)} · target ${fmt(p.tpPips, 1)} pips`,
    `${fmt(p.lots, 3)} lots ≈ $${fmt(p.riskUsd, 2)} risk`,
  ];
};

// The edit bar's template controls: pick a saved template (applies it), save
// the drawing's look and settings under a name, delete the one picked.
function TemplateMenu({ drawing, pick, naming, onPick, onName, onSave, onDelete }) {
  const names = Object.keys(getTemplates(drawing.type));
  if (naming != null) {
    return (
      <span className="draw-tpl">
        <input className="draw-tpl-name" aria-label="Template name" placeholder="Template name" maxLength={40} autoFocus
          value={naming} onChange={(e) => onName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onSave(); if (e.key === 'Escape') onName(null); }} />
        <button type="button" className="draw-btn on" onClick={onSave}>Save</button>
        <button type="button" className="draw-btn" onClick={() => onName(null)}>Cancel</button>
      </span>
    );
  }
  return (
    <span className="draw-tpl">
      <select className="draw-select" aria-label="Templates" title="Apply a saved template"
        value={names.includes(pick) ? pick : ''} onChange={(e) => e.target.value && onPick(e.target.value)}>
        <option value="">{names.length ? 'Templates…' : 'No templates'}</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <button type="button" className="draw-btn" onClick={() => onName(pick && names.includes(pick) ? pick : '')}
        title="Save this drawing's colour, width, style and settings under a name">Save as template…</button>
      {names.includes(pick) && (
        <button type="button" className="draw-btn" onClick={onDelete} title={`Delete the template "${pick}"`}>Delete template</button>
      )}
    </span>
  );
}

// compact: a cell of the multi-chart layout (no countdown row, no stat tiles).
export default function PriceChart({ pair, symbol, tf, onTfChange, signal, compact = false, toolbarExtra = null, linkGroup = null }) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const candleRef = useRef(null);
  const volRef = useRef(null);
  const emaRef = useRef(null);
  const emaLastRef = useRef(null);
  // EMA as of the last CLOSED bar. The forming bar's value is recomputed from it
  // on every tick; smoothing from the previous tick instead compounded k ~900
  // times per 15m bar and glued the line to price.
  const emaPrevRef = useRef(null);
  const markersRef = useRef(null);
  const revMarksRef = useRef([]); // reversal arrows
  const tradeMarksRef = useRef([]); // your trades' entry and exit
  const ovRef = useRef(null); // the overlay layer (chartOverlays.js)
  const fpMapRef = useRef(null); // the footprint on screen, for its stacked imbalances
  const refreshRef = useRef(() => {});
  // One markers plugin: reversal arrows and trade marks together, in time order.
  const pushMarkers = useCallback(() => {
    markersRef.current?.setMarkers([...revMarksRef.current, ...tradeMarksRef.current].sort((x, y) => x.time - y.time));
  }, []);
  const [reversals, setReversals] = useState(0);
  const [backtest, setBacktest] = useState(null);
  // Whether the bars on screen are market data. Before a timeframe's history
  // loads (or while the feed is down) the engine hands out its simulated walk,
  // which the chart used to draw with no label — and kept drawing after the
  // real bars arrived, because only the last bar was ever updated.
  const [simulated, setSimulated] = useState(false);
  const [redraw, setRedraw] = useState(0);
  const drawnLiveRef = useRef(false);
  const histRef = useRef(null); // engine history stamp of the bars on screen
  const viewKeyRef = useRef(''); // fit the time scale only when pair/timeframe change
  // The series holds the DISPLAYED timeframe's bars; streaming into it before
  // setData has run, or with a bar older than what it holds, makes
  // lightweight-charts throw. Both are tracked here.
  const drawnRef = useRef(false);
  const lastBarTimeRef = useRef(0);

  // Drawings: anchored to {time, price}, kept per symbol in data/drawingsStore.
  const [tool, setTool] = useState(null);
  const [drawSym, setDrawSym] = useState(symbol);
  const [drawings, setDrawings] = useState(() => getDrawings(symbol));
  const [selectedId, setSelectedId] = useState(null);
  if (drawSym !== symbol) {
    setDrawSym(symbol);
    setDrawings(getDrawings(symbol));
    setSelectedId(null);
  }
  const selected = drawings.find((d) => d.id === selectedId) ?? null;
  const [footprintOn, setFootprintOn] = useState(false);
  const [fpStatus, setFpStatus] = useState('');
  const [vwapOn, setVwapOn] = useState(false);
  const [vwapStatus, setVwapStatus] = useState('');
  const [message, setMessage] = useState('');
  const [showKeys, setShowKeys] = useState(false);
  // Templates in the edit bar: the one last picked, and the name being typed (null: not saving).
  const [tplPick, setTplPick] = useState('');
  const [tplName, setTplName] = useState(null);
  const [tplVersion, setTplVersion] = useState(0);
  const [tplFor, setTplFor] = useState(null);
  if (tplFor !== selectedId) { setTplFor(selectedId); setTplPick(''); setTplName(null); }
  const [chartTheme, setChartTheme] = useState(() => (loadSettings().chartTheme === 'light' ? 'light' : 'dark'));
  const [layers, setLayers] = useState(() => new Set(loadSettings().chartLayers));
  const layersRef = useRef(layers);
  useEffect(() => { layersRef.current = layers; }, [layers]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => subscribeSettings((next) => {
    setChartTheme(next.chartTheme === 'light' ? 'light' : 'dark');
    setLayers((cur) => (cur.size === next.chartLayers.length && next.chartLayers.every((k) => cur.has(k)) ? cur : new Set(next.chartLayers)));
  }), []);
  const [trading, setTrading] = useState(null); // the position drawing in the checklist dialog
  const primRef = useRef(null);
  const cvdRef = useRef(null);
  const vwapRef = useRef(null);
  const toolRef = useRef(null);
  const pendingRef = useRef(null); // the first point of a drawing in progress
  const drawingsRef = useRef(drawings);
  const selectedRef = useRef(null);
  const symRef = useRef(symbol);
  const tfRef = useRef(tf);
  const dialogRef = useRef(false);
  useEffect(() => { symRef.current = symbol; tfRef.current = tf; }, [symbol, tf]);
  useEffect(() => { selectedRef.current = selectedId; primRef.current?.set({ selectedId }); }, [selectedId]);
  useEffect(() => { dialogRef.current = !!trading; }, [trading]);
  useEffect(() => subscribeDrawings(() => setDrawings(getDrawings(symRef.current))), []);
  useEffect(() => {
    if (!message) return undefined;
    const id = setTimeout(() => setMessage(''), 6000);
    return () => clearTimeout(id);
  }, [message]);

  const chartId = useId();
  const [isActive, setIsActive] = useState(false);
  useEffect(() => {
    const sub = () => {
      if (activeChart == null) setActiveChart(chartId);
      setIsActive(activeChart === chartId);
    };
    activeSubs.add(sub);
    sub();
    return () => {
      activeSubs.delete(sub);
      if (activeChart === chartId) setActiveChart(null);
    };
  }, [chartId]);

  // create chart once
  useEffect(() => {
    const el = containerRef.current;
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#7584a0',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 10,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.055)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.055)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(34, 211, 238, 0.35)', width: 1, style: 2,
          labelBackgroundColor: '#1b2740',
        },
        horzLine: {
          color: 'rgba(34, 211, 238, 0.35)', width: 1, style: 2,
          labelBackgroundColor: '#1b2740',
        },
      },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.12)' },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.12)',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 5,
      },
      localization: {
        timeFormatter: crosshairTime,
      },
    });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: '#2dd4a7',
      downColor: '#fb4b6a',
      wickUpColor: '#2dd4a7',
      wickDownColor: '#fb4b6a',
      borderVisible: false,
      priceLineColor: 'rgba(34, 211, 238, 0.55)',
      priceLineStyle: 2,
      priceLineWidth: 1,
      lastValueVisible: true,
    });
    candles.priceScale().applyOptions({ scaleMargins: { top: 0.07, bottom: 0.24 } });

    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: 'vol',
      priceLineVisible: false,
      lastValueVisible: false,
    });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    const ema = chart.addSeries(LineSeries, {
      color: '#a78bfa',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    chartRef.current = chart;
    candleRef.current = candles;
    markersRef.current = createSeriesMarkers(candles, []);
    volRef.current = volume;
    emaRef.current = ema;

    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
    });
    ro.observe(el);

    // Drawings: clicks place them (one or two, by tool); between clicks the
    // drawing follows the mouse. With no tool, a press on a drawing selects it
    // and a drag moves it (or the handle pressed).
    const prim = new DrawingsPrimitive({
      getVolumeBars: () => engine.getCandles(symRef.current, tfRef.current),
      isLive: () => isLiveTf(symRef.current, tfRef.current),
      describePosition,
    });
    const overlays = new OverlayPrimitive();
    candles.attachPrimitive(overlays);
    ovRef.current = overlays;
    candles.attachPrimitive(prim);
    primRef.current = prim;
    const local = (e) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inPane = (e) => {
      const p = local(e);
      const pane = chart.paneSize(0);
      return p.x >= 0 && p.y >= 0 && p.x <= pane.width && p.y <= pane.height ? p : null;
    };
    const logicalPoint = ({ x, y }) => {
      const logical = chart.timeScale().coordinateToLogical(x);
      const price = candles.coordinateToPrice(y);
      return logical == null || price == null ? null : { logical, price };
    };
    const pointAt = (p) => {
      const lp = logicalPoint(p);
      const time = lp ? logicalToTime(candles.data(), lp.logical) : null;
      return time == null ? null : { time, price: lp.price };
    };
    // The browser's own pointer events: the chart library folds two quick
    // clicks into a double-click and then drops the clicks after it. A press
    // that moved is a pan, not a point.
    let down = null;
    let drag = null;
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    // Touch the style only when the cursor changes, not on every mouse move.
    const cursor = (c) => { if (el.style.cursor !== c) el.style.cursor = c; };
    // The floating edit bar and drawings list sit inside the chart: their clicks are not chart clicks.
    const onBar = (e) => !!e.target?.closest?.('.draw-edit, .draw-list');
    const onDown = (e) => {
      setActiveChart(chartId);
      if (onBar(e)) return;
      if (e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY };
      if (toolRef.current) return;
      const p = inPane(e);
      const hit = p ? prim.hit(p) : null;
      if (!hit) return;
      // A locked drawing is selected but stays put: the press pans the chart.
      if (hit.drawing.locked) { setSelectedId(hit.drawing.id); return; }
      // A press on a drawing grabs it: the chart must not pan underneath.
      stop(e);
      const from = logicalPoint(p);
      if (!from) return;
      drag = { id: hit.drawing.id, part: hit.part, from, orig: hit.drawing, moved: null };
      chart.applyOptions({ handleScroll: false, handleScale: false });
      setSelectedId(hit.drawing.id);
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    };
    const onUp = (e) => {
      if (drag) {
        stop(e);
        const { id, moved } = drag;
        drag = null;
        chart.applyOptions({ handleScroll: true, handleScale: true });
        if (moved) updateDrawing(symRef.current, id, { points: moved.points, rr: moved.rr });
        return;
      }
      if (onBar(e)) return;
      const type = toolRef.current;
      const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4;
      down = null;
      if (!click) return;
      const p = inPane(e);
      if (!type) {
        if (p && !prim.hit(p)) setSelectedId(null); // a click on empty chart
        return;
      }
      const pt = p ? pointAt(p) : null;
      if (!pt) return;
      const need = TOOLS[type].points;
      if (need > 1 && !pendingRef.current) {
        pendingRef.current = pt;
        prim.set({ preview: { type, symbol: symRef.current, points: [pt, pt] } });
        return;
      }
      // An anchored VWAP starts on a bar, as on TradingView.
      const points = (need > 1 ? [pendingRef.current, pt] : [pt])
        .map((q) => (type === 'avwap' ? { ...q, time: snapToBar(candles.data(), q.time) ?? q.time } : q));
      pendingRef.current = null;
      prim.set({ preview: null });
      const d = addDrawing(symRef.current, { type, points, ...(type === 'text' ? { text: 'Note' } : {}) });
      setTool(null);
      // A note is selected at once, so its text box is ready to type in.
      if (d && type === 'text') setSelectedId(d.id);
    };
    const onMove = (e) => {
      if (drag) {
        stop(e);
        const to = logicalPoint(local(e));
        if (!to) return;
        drag.moved = dragDrawing(drag.orig, drag.part, drag.from, to, candles.data());
        if (drag.orig.type === 'avwap') {
          drag.moved.points = drag.moved.points.map((q) => ({ ...q, time: snapToBar(candles.data(), q.time) ?? q.time }));
        }
        prim.set({ drawings: drawingsRef.current.map((d) => (d.id === drag.id ? drag.moved : d)) });
        return;
      }
      if (onBar(e)) { cursor(''); return; }
      if (toolRef.current) {
        cursor('');
        if (!pendingRef.current) return;
        const p = inPane(e);
        const pt = p ? pointAt(p) : null;
        if (pt) prim.set({ preview: { type: toolRef.current, symbol: symRef.current, points: [pendingRef.current, pt] } });
        return;
      }
      const p = inPane(e);
      const hit = p && e.buttons === 0 ? prim.hit(p) : null;
      cursor(hit ? (hit.drawing.locked ? 'pointer' : hit.part === 'body' ? 'move' : 'grab') : '');
    };
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('pointermove', onMove, true);
    // A drag the browser cancelled (a touch turned scroll, a lost pointer):
    // put the drawing back and give the chart its panning again.
    const onCancel = () => {
      down = null;
      if (!drag) return;
      drag = null;
      chart.applyOptions({ handleScroll: true, handleScale: true });
      prim.set({ drawings: drawingsRef.current });
    };
    el.addEventListener('pointercancel', onCancel, true);

    const releaseWheel = wheelScrollsPage(el);
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointerup', onUp, true);
      el.removeEventListener('pointermove', onMove, true);
      el.removeEventListener('pointercancel', onCancel, true);
      primRef.current = null;
      ovRef.current = null;
      cvdRef.current = null;
      vwapRef.current = null;
      releaseWheel();
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [chartId]);

  // load history when pair or timeframe changes; backfill real TradingView
  // history first when the live feed is enabled (falls back to simulated)
  useEffect(() => {
    let cancelled = false;
    const cs = candleRef.current;
    if (!cs) return;
    drawnRef.current = false;
    const settings = loadSettings();
    // Bars the engine already holds live are kept current by the feed (and
    // refetched when a bar closes), so a repaint does not fetch again.
    const backfill = settings.tvEnabled && !isLiveTf(symbol, tf)
      ? fetchTvHistory(settings.tvBackendUrl, symbol, tf).catch(() => 0)
      : Promise.resolve(0);

    backfill.then(() => {
      if (cancelled) return;
      const data = engine.getCandles(symbol, tf);
      histRef.current = engine.getState(symbol)?.histStamp?.[tf] ?? null;
      drawnLiveRef.current = isLiveTf(symbol, tf);
      setSimulated(!drawnLiveRef.current);
      const dec = engine.getState(symbol)?.decimals ?? pair.decimals;
      const minMove = 10 ** -dec;

      cs.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove } });
      cs.setData(data.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close })));
      volRef.current.setData(
        data.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? UP : DOWN }))
      );
      const ema = emaSeries(data, 20);
      emaLastRef.current = ema.length ? ema[ema.length - 1].value : null;
      emaPrevRef.current = ema.length > 1 ? ema[ema.length - 2].value : null;
      emaRef.current.setData(ema);
      const marks = reversalMarkers(data);
      revMarksRef.current = marks;
      pushMarkers();
      setReversals(marks.length);
      setBacktest({ ...reversalBacktest(data, tf), live: !!engine.getState(symbol)?.liveTfs?.has(tf) });
      const viewKey = `${symbol}:${tf}`;
      if (viewKeyRef.current !== viewKey) chartRef.current.timeScale().fitContent();
      viewKeyRef.current = viewKey;
      lastBarTimeRef.current = data.length ? data[data.length - 1].time : 0;
      drawnRef.current = true;
      refreshRef.current();
    });
    return () => { cancelled = true; };
  }, [symbol, tf, pair.decimals, redraw, pushMarkers]);

  // stream live ticks into the active chart
  useEffect(() => {
    const unsub = engine.subscribe(() => {
      if (!drawnRef.current) return;
      const live = isLiveTf(symbol, tf);
      const stamp = engine.getState(symbol)?.histStamp?.[tf] ?? null;
      if (live && stamp !== histRef.current) {
        // The engine replaced these bars (first load or the feed's own closed
        // bar): repaint them all, not just the last one.
        drawnRef.current = false;
        setRedraw((n) => n + 1);
        return;
      }
      if (live !== drawnLiveRef.current) {
        if (live) {
          // Real bars replaced the walk: draw them whole, not just the last one.
          drawnRef.current = false;
          setRedraw((n) => n + 1);
          return;
        }
        drawnLiveRef.current = false; // feed dropped: say so until it is back
        setSimulated(true);
      }
      // The 1m candle is NOT the bar this series holds. Streaming s.liveCandle
      // into a 15m chart appended a bogus intraday bar and then, once the real
      // 15m bar rolled, threw "Cannot update oldest data" — inside the engine's
      // listener loop, which froze every other subscriber below it.
      const bars = engine.getCandles(symbol, tf);
      const last = bars[bars.length - 1];
      if (!last || last.time < lastBarTimeRef.current) return;
      // A new bar means the previous one just closed — the only moment a new
      // reversal can print, so markers are rescanned then and not every tick.
      const rolled = last.time > lastBarTimeRef.current;
      if (rolled) {
        const marks = reversalMarkers(bars);
        revMarksRef.current = marks;
        pushMarkers();
        setReversals(marks.length);
        setBacktest({ ...reversalBacktest(bars, tf), live: !!engine.getState(symbol)?.liveTfs?.has(tf) });
      }
      lastBarTimeRef.current = last.time;
      candleRef.current?.update({
        time: last.time, open: last.open, high: last.high, low: last.low, close: last.close,
      });
      volRef.current?.update({
        time: last.time, value: last.volume, color: last.close >= last.open ? UP : DOWN,
      });
      if (rolled && emaLastRef.current != null) emaPrevRef.current = emaLastRef.current;
      if (emaPrevRef.current != null) {
        const k = 2 / 21;
        emaLastRef.current = last.close * k + emaPrevRef.current * (1 - k);
        emaRef.current?.update({ time: last.time, value: emaLastRef.current });
      }
    });
    return unsub;
  }, [symbol, tf, pushMarkers]);

  useEffect(() => {
    drawingsRef.current = drawings;
    primRef.current?.set({ drawings });
  }, [drawings]);

  useEffect(() => {
    chartRef.current?.applyOptions(chartThemeOptions(chartTheme));
    primRef.current?.set({ theme: chartTheme });
    ovRef.current?.set({ theme: chartTheme });
  }, [chartTheme, chartId]);

  // A new tool (or none, or another symbol) drops a half-placed drawing.
  useEffect(() => {
    toolRef.current = tool;
    pendingRef.current = null;
    primRef.current?.set({ preview: null });
  }, [tool, symbol]);

  // Picking a tool drops the selection, so Delete cannot hit a hidden drawing.
  const pickTool = useCallback((next) => {
    setTool(next);
    if (next) setSelectedId(null);
  }, []);

  const undo = useCallback(() => {
    const gone = undoDrawing(symRef.current);
    if (gone && gone.id === selectedRef.current) setSelectedId(null);
  }, []);

  // Keyboard shortcuts, for the active chart only and never while typing.
  useEffect(() => {
    const onKey = (e) => {
      if (activeChart !== chartId || dialogRef.current) return;
      const t = e.target;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey && !e.altKey) { e.preventDefault(); undo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'Escape') { if (toolRef.current) setTool(null); else setSelectedId(null); return; }
      if (k === 'Delete' || k === 'Backspace') {
        if (!selectedRef.current) return;
        e.preventDefault();
        removeDrawing(symRef.current, selectedRef.current);
        setSelectedId(null);
        return;
      }
      if (k === 'f') { setFootprintOn((v) => !v); return; }
      if (k === 'a') { setVwapOn((v) => !v); return; }
      if (k === '?') { setShowKeys((v) => !v); return; }
      const hit = Object.keys(TOOLS).find((key) => TOOLS[key].key === k);
      if (hit) { e.preventDefault(); pickTool(toolRef.current === hit ? null : hit); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chartId, undo, pickTool]);

  // Cumulative delta in its own pane under the chart (pane 1), or none.
  const showCvd = useCallback((points) => {
    const chart = chartRef.current;
    if (!chart) return;
    if (!points?.length) {
      if (cvdRef.current) {
        chart.removeSeries(cvdRef.current);
        cvdRef.current = null;
        if (chart.panes().length > 1) chart.removePane(1);
      }
      return;
    }
    if (!cvdRef.current) {
      cvdRef.current = chart.addSeries(HistogramSeries, {
        priceLineVisible: false, lastValueVisible: true, title: 'CVD', priceFormat: { type: 'volume' },
      }, 1);
      chart.panes()[1]?.setHeight(compact ? 70 : 100);
    }
    cvdRef.current.setData(points.map((p) => ({
      time: p.time, value: p.value, color: p.value >= 0 ? 'rgba(45, 212, 167, 0.7)' : 'rgba(251, 75, 106, 0.7)',
    })));
  }, [compact]);

  // Volume footprint: the 1-minute bars inside each candle (utils/drawings.js
  // footprintCandle), fetched once from the bridge and kept current from the
  // live 1m feed. Only over real bars: a footprint of the simulated walk would
  // be invented.
  useEffect(() => {
    const prim = primRef.current;
    const cs = candleRef.current;
    if (!prim || !cs) return undefined;
    if (!footprintOn) {
      fpMapRef.current = null;
      prim.set({ footprint: null, fpZones: [], fpDivergences: [] });
      showCvd(null);
      cs.applyOptions(CANDLE_SOLID);
      volRef.current?.applyOptions({ visible: true });
      return undefined;
    }
    let cancelled = false;
    // One row size for every candle (about `rows` in a typical one), so rows
    // sit on the same prices across candles.
    const stepFor = (candles, rows) => {
      const ranges = candles.slice(-300).map((c) => c.high - c.low).filter((r) => r > 0).sort((a, b) => a - b);
      return niceStep((ranges[Math.floor(ranges.length / 2)] ?? 0) / rows);
    };
    const clear = (status) => {
      fpMapRef.current = null;
      prim.set({ footprint: null, fpZones: [], fpDivergences: [] });
      showCvd(null);
      cs.applyOptions(CANDLE_SOLID);
      volRef.current?.applyOptions({ visible: true });
      setFpStatus(status);
    };
    const show = (map, status) => {
      fpMapRef.current = map;
      prim.set({ footprint: map });
      refreshRef.current(); // its stacked imbalances and divergences
      cs.applyOptions(CANDLE_HIDDEN);
      volRef.current?.applyOptions({ visible: false }); // the statistics table takes the volume strip
      showCvd(cumulativeDelta([...map.values()].sort((a, b) => a.time - b.time)));
      setFpStatus(status);
    };
    const NEEDS_BARS = 'Footprint needs real bars — connect the TradingView bridge (Settings).';

    // 1m: a candle is a single 1-minute bar, so its footprint comes from the
    // ticks inside it (the bridge's /api/footprint, Dukascopy, FX and metals),
    // shifted onto the chart's candles (another feed, a few cents apart).
    if (tf === '1m') {
      let busy = false;
      const loadTicks = async () => {
        if (busy || cancelled) return;
        if (!isLiveTf(symbol, tf)) { clear(NEEDS_BARS); return; }
        const candles = cs.data();
        const step = stepFor(candles, 10);
        if (!step) return;
        busy = true;
        try {
          const base = (loadSettings().tvBackendUrl || 'http://localhost:5178').replace(/\/+$/, '');
          // Six hours covers all 300 one-minute candles; the window ends at the
          // last candle, so a closed market (the weekend) still shows Friday's.
          const end = Math.min(Date.now(), (candles[candles.length - 1]?.time ?? 0) * 1000 + 60_000);
          const r = await fetchJson(`${base}/api/footprint?symbol=${encodeURIComponent(symbol)}&step=${step}&hours=6&end=${end}`, { timeoutMs: 60_000 });
          if (cancelled) return;
          const byTime = new Map(r.footprints.map((f) => [f.time, f]));
          const map = new Map();
          for (const c of cs.data()) {
            const fp = byTime.get(c.time);
            if (fp) map.set(c.time, alignFootprint(fp, c, step));
          }
          show(map, `Footprint: ${map.size} of ${candles.length} one-minute candles from ${r.ticks.toLocaleString()} ticks (Dukascopy, 6 hours; `
            + 'each tick counts once, buy or sell by the tick rule) · zoom in to see the rows');
        } catch (err) {
          if (!cancelled) clear(`1m footprint needs tick data from the bridge: ${err.message}.`);
        } finally {
          busy = false;
        }
      };
      void loadTicks();
      const id = setInterval(() => { void loadTicks(); }, 10_000);
      return () => { cancelled = true; clearInterval(id); };
    }

    // The finest bars that reach back over every candle on screen (1m on 5m
    // and 15m charts, 5m on 1H, 15m on 4H, 1H on 1D): 1m bars alone covered
    // only the last 3.5 days, so most 1H/4H/1D candles had no footprint.
    const src = footprintSource(tf, Math.max(300, cs.data().length));
    let minutes = [];
    let source = '';
    // Re-run on a timer as well as on load: the bars can turn live (or the feed
    // drop) after the 1-minute history arrived, and the forming candle's delta
    // moves every minute. Each run also refreshes the status line.
    const compute = () => {
      if (!isLiveTf(symbol, tf)) { clear(NEEDS_BARS); return; }
      const merged = new Map(minutes.map((b) => [b.time, b]));
      for (const b of engine.liveCandles(symbol, src) ?? []) merged.set(b.time, b);
      const mins = [...merged.values()].sort((a, b) => a.time - b.time);
      const period = tfPeriodMs(tf) / 1000;
      const candles = cs.data();
      const step = stepFor(candles, 14);
      const map = new Map();
      for (const c of candles) {
        const fp = footprintCandle(c, period, mins, 8, step);
        if (fp) map.set(c.time, fp);
      }
      show(map, `Footprint: ${map.size} of ${candles.length} candles from ${mins.length.toLocaleString()} ${SOURCE_LABEL[src]} bars (${source}) · `
        + 'CVD below covers the same candles · zoom in to see the rows');
    };
    fetchBacktestBars(loadSettings().tvBackendUrl, symbol, src, { deep: false, count: 5000 })
      .then((r) => {
        if (cancelled) return;
        minutes = r.candles;
        source = r.source === 'dukascopy' ? 'Dukascopy' : 'TradingView';
        compute();
      })
      .catch((err) => { if (!cancelled) setFpStatus(`Footprint needs ${SOURCE_LABEL[src]} bars from the bridge (${err.message}).`); });
    const id = setInterval(() => { if (!cancelled && minutes.length) compute(); }, 5_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [footprintOn, symbol, tf, redraw, showCvd]);

  // Session VWAP, over real bars only (the walk's volume is made up).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return undefined;
    const drop = () => {
      if (vwapRef.current) { chart.removeSeries(vwapRef.current); vwapRef.current = null; }
    };
    if (!vwapOn) { drop(); return undefined; }
    const apply = () => {
      if (!chartRef.current) return;
      if (!isLiveTf(symbol, tf)) {
        drop();
        setVwapStatus('VWAP needs real bars with volume — connect the TradingView bridge (Settings).');
        return;
      }
      vwapRef.current ??= chart.addSeries(LineSeries, {
        color: '#f59e0b', lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: 'VWAP',
        crosshairMarkerVisible: false,
      });
      vwapRef.current.setData(sessionVwap(engine.getCandles(symbol, tf)));
      setVwapStatus('');
    };
    apply();
    const id = setInterval(apply, 5_000);
    return () => clearInterval(id);
  }, [vwapOn, symbol, tf, redraw]);

  // The overlay layer and the trade markers, from the bars on screen. Runs on
  // load, on a 10 s timer (a bar closes, the calendar or daily bars arrive),
  // when the Overlays menu changes and whenever a trade opens or closes.
  useEffect(() => {
    const refresh = () => {
      const ov = ovRef.current;
      const cs = candleRef.current;
      if (!ov || !cs || !drawnRef.current) return;
      const on = layersRef.current;
      const bars = cs.data();
      const live = isLiveTf(symbol, tf);
      const intraday = tfPeriodMs(tf) <= 3600e3;
      const spans = live && on.has('trades') ? tradeSpans(engine.getTrades(), symbol, bars) : [];
      tradeMarksRef.current = tradeMarkers(spans, bars);
      pushMarkers();
      const daily = live && on.has('levels') ? engine.liveCandles(symbol, '1D') : null;
      const st = engine.getState(symbol);
      const last = bars.length ? bars[bars.length - 1].time : 0;
      ov.set({
        sessions: live && intraday && (on.has('sessions') || on.has('killzones'))
          ? sessionBoxes(bars, { sessions: on.has('sessions'), killZones: on.has('killzones') }) : [],
        levels: daily ? keyLevels(daily) : [],
        fvgs: live && on.has('fvg') ? fairValueGaps(bars) : [],
        trades: spans.slice(0, 20), // lines for the newest 20 (the book is newest first); every trade keeps its marker
        news: on.has('news') && bars.length
          // The past week and the days ahead: on 4H and daily charts older releases are clutter.
          ? newsMarks(calendarItems(), [st?.base, st?.quote].filter(Boolean), Math.max(bars[0].time, Date.now() / 1000 - 7 * 86400), last + 3 * 86400) : [],
      });
      const map = fpMapRef.current;
      primRef.current?.set({
        fpZones: map && on.has('stacked') ? stackedImbalances([...map.values()].sort((a, b) => a.time - b.time), bars) : [],
        fpDivergences: map && on.has('divergence') ? deltaDivergences(bars, map) : [],
      });
    };
    refreshRef.current = refresh;
    refresh();
    const id = setInterval(refresh, 10_000);
    let seen = engine.tradesVersion;
    const unsub = engine.subscribe(() => {
      if (engine.tradesVersion === seen) return;
      seen = engine.tradesVersion;
      refresh();
    });
    return () => { clearInterval(id); unsub(); refreshRef.current = () => {}; };
  }, [symbol, tf, layers, pushMarkers]);

  // Linked crosshair: the user's own hover is passed on; a position set from
  // another chart has no sourceEvent, so it is not passed back.
  useEffect(() => {
    const chart = chartRef.current;
    const cs = candleRef.current;
    if (!linkGroup || !chart || !cs) return undefined;
    if (!crossLinks.has(linkGroup)) crossLinks.set(linkGroup, new Set());
    const peers = crossLinks.get(linkGroup);
    const follow = (time) => {
      const bars = cs.data();
      const b = time == null ? null : barAt(bars, time);
      const step = tfPeriodMs(tfRef.current) / 1000;
      if (!b || time >= bars[bars.length - 1].time + step) { chart.clearCrosshairPosition(); return; }
      chart.setCrosshairPosition(b.close, b.time, cs);
    };
    peers.add(follow);
    const onMove = (param) => {
      if (!param.sourceEvent) return;
      for (const f of peers) if (f !== follow) f(param.time ?? null);
    };
    chart.subscribeCrosshairMove(onMove);
    const onLeave = () => { for (const f of peers) if (f !== follow) f(null); };
    const el = containerRef.current;
    el?.addEventListener('mouseleave', onLeave);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      el?.removeEventListener('mouseleave', onLeave);
      peers.delete(follow);
    };
  }, [linkGroup, chartId]);

  // Close the Overlays menu on a click anywhere else.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (!e.target?.closest?.('.overlay-pick')) setMenuOpen(false); };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [menuOpen]);

  const toggleLayer = (key) => {
    const next = new Set(layers);
    if (next.has(key)) next.delete(key); else next.add(key);
    saveSettings({ chartLayers: [...next] });
  };

  // The chart as a PNG: overlays and drawings included (not the HTML notes),
  // on the chart's own background, with the instrument and time on top.
  const screenshot = () => {
    const chart = chartRef.current;
    const el = containerRef.current;
    if (!chart || !el) return;
    const shot = chart.takeScreenshot(true);
    const ratio = shot.width / Math.max(1, el.clientWidth);
    const head = Math.round(26 * ratio);
    const out = document.createElement('canvas');
    out.width = shot.width;
    out.height = shot.height + head;
    const ctx = out.getContext('2d');
    ctx.fillStyle = SHOT_BG[chartTheme] ?? SHOT_BG.dark;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(shot, 0, head);
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    ctx.fillStyle = chartTheme === 'light' ? '#0f172a' : '#e9effc';
    ctx.font = `${Math.round(12 * ratio)}px 'JetBrains Mono', monospace`;
    ctx.fillText(`${symbol} · ${tf} · ${stamp} UTC · FX Orbit paper trading`, Math.round(10 * ratio), Math.round(17 * ratio));
    out.toBlob((blob) => {
      if (!blob) { setMessage('The screenshot could not be made in this browser.'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fxorbit-${symbol.replace(/[^A-Za-z0-9]/g, '')}-${tf}-${stamp.replace(/[^0-9]/g, '')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`Saved ${a.download}.`);
    }, 'image/png');
  };

  // active trade-signal levels: entry / SL / TP as dashed price lines with
  // axis labels, removed as soon as the signal closes or the pair switches
  useEffect(() => {
    const cs = candleRef.current;
    if (!cs) return undefined;
    const lines = [];
    if (signal && signal.symbol === symbol) {
      const mk = (price, color, title) => cs.createPriceLine({
        price, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title,
      });
      lines.push(mk(signal.entry, 'rgba(34, 211, 238, 0.85)', 'ENTRY'));
      lines.push(mk(signal.sl, 'rgba(251, 75, 106, 0.9)', 'SL'));
      lines.push(mk(signal.tp, 'rgba(45, 212, 167, 0.9)', 'TP'));
    }
    // React runs cleanups in declaration order, so the chart effect above can
    // destroy the chart before this one runs: removing a price line from a
    // destroyed series throws exactly like the screenshot call does.
    return () => lines.forEach((l) => {
      try { cs.removePriceLine(l); } catch { /* chart already torn down */ }
    });
  }, [signal, symbol]);

  const clearAll = () => {
    if (!drawings.length || !window.confirm(`Delete all ${drawings.length} drawings on ${symbol}?`)) return;
    clearDrawings(symbol);
    setSelectedId(null);
  };

  const openPaperTrade = () => {
    const d = trading;
    setTrading(null);
    if (!d) return;
    const plan = positionPlan(d);
    const side = d.type === 'long' ? 'BUY' : 'SELL';
    const why = engine.entryRefusal(symbol, side, 'Manual');
    const t = why ? null : engine.openTrade({
      symbol, side, source: 'Manual', slPips: plan.slPips, tpPips: plan.tpPips,
      note: 'Placed from the chart position tool',
      context: { setup: 'position tool', checklist: loadSettings().checklist ?? [] },
    });
    setMessage(t
      ? `Paper ${side} ${symbol} opened at ${fmt(t.entry, pair.decimals)} · ${fmt(t.lots, 3)} lots · see Trade Signals for the open trade`
      : `Paper trade not opened: ${why ?? 'the engine refused it (check the stop size and the live price)'}.`);
  };

  // A drawing's alert, on or off. Re-arming clears the last firing.
  const toggleAlert = (d) => {
    updateDrawing(symbol, d.id, { alert: d.alert?.armed ? { armed: false } : { armed: true } });
  };

  const note = tool
    ? `${TOOLS[tool].label}: ${TOOLS[tool].points > 1 ? 'click the first point, then the second' : 'click a point'} · Esc cancels`
    : message
      || (showKeys ? KEYS_HELP : '')
      || (footprintOn ? fpStatus : '')
      || (vwapOn ? vwapStatus : '')
      || `${drawings.length} drawing${drawings.length === 1 ? '' : 's'} on ${symbol}${drawings.length ? ' · click one to edit it' : ''}`;

  return (
    <section className={`panel chart-panel rise${compact ? ' compact' : ''}${isActive && compact ? ' active-chart' : ''}`} style={{ animationDelay: '120ms' }}>
      <div className="chart-head">
        <div className="chart-title">
          <Badges base={pair.base} quote={pair.quote} size={compact ? 24 : 30} />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontFamily: 'var(--disp)', fontWeight: 700, fontSize: compact ? 15 : 17 }}>{pair.symbol}</span>
              {!compact && <span className="pair-card-group" style={{ fontSize: 10 }}>{pair.group} · OTC Spot</span>}
              {toolbarExtra}
            </div>
            <div className="price-sub">
              <span className={`num price-hero ${pair.dir > 0 ? 'up' : pair.dir < 0 ? 'down' : ''}`}>
                {fmt(pair.mid, pair.decimals)}
              </span>
              <Delta value={pair.changePct} />
            </div>
          </div>
        </div>
        <div className="tf-tabs">
          {TIMEFRAMES.map((t) => (
            <button
              key={t}
              className={`tf-tab${t === tf ? ' active' : ''}`}
              aria-pressed={t === tf}
              onClick={() => onTfChange(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {!compact && <BarCountdown symbol={symbol} tf={tf} onTfChange={onTfChange} />}

      {!compact && (
        <div className="stat-tiles">
          <div className="stat-tile">
            <div className="k">Bid / Ask</div>
            <div className="v cyan">{fmt(pair.bid, pair.decimals)} / {fmt(pair.ask, pair.decimals)}</div>
          </div>
          <div className="stat-tile">
            <div className="k">Spread</div>
            <div className="v">{fmt(pair.spread, 2)} pips</div>
          </div>
          <div className="stat-tile">
            <div className="k">24h High</div>
            <div className="v" style={{ color: 'var(--green)' }}>{fmt(pair.dayHigh, pair.decimals)}</div>
          </div>
          <div className="stat-tile">
            <div className="k">24h Low</div>
            <div className="v" style={{ color: 'var(--red)' }}>{fmt(pair.dayLow, pair.decimals)}</div>
          </div>
          <div className="stat-tile">
            <div className="k">RSI · 14</div>
            <div className={`v violet ${pair.rsi > 55 ? 'num up' : pair.rsi < 45 ? 'num down' : ''}`}>
              {fmt(pair.rsi, 1)}
            </div>
          </div>
        </div>
      )}

      <div className="draw-bar" role="toolbar" aria-label="Drawing tools">
        {Object.entries(TOOLS).map(([key, t]) => {
          const Icon = TOOL_ICONS[key];
          return (
            <button key={key} type="button" className={`draw-btn${tool === key ? ' on' : ''}`} aria-pressed={tool === key}
              aria-label={t.label}
              onClick={() => pickTool(tool === key ? null : key)}
              title={`${t.label} (${t.key.toUpperCase()}): click ${t.points > 1 ? 'two points' : 'a point'} on the chart`}>
              <Icon size={13} />{!compact && <span className="draw-lbl">{t.label}</span>}
            </button>
          );
        })}
        <span className="draw-sep" />
        <button type="button" className={`draw-btn${footprintOn ? ' on' : ''}`} aria-pressed={footprintOn} aria-label="Footprint"
          onClick={() => setFootprintOn((v) => !v)} title={`${FOOTPRINT_NOTE} (F)`}>
          <Footprints size={13} />{!compact && <span className="draw-lbl">Footprint</span>}
        </button>
        <button type="button" className={`draw-btn${vwapOn ? ' on' : ''}`} aria-pressed={vwapOn} aria-label="VWAP"
          onClick={() => setVwapOn((v) => !v)} title={`${VWAP_NOTE} (A)`}>
          <Waves size={13} />{!compact && <span className="draw-lbl">VWAP</span>}
        </button>
        <span className="overlay-pick">
          <button type="button" className={`draw-btn${menuOpen ? ' on' : ''}`} aria-expanded={menuOpen} aria-label="Overlays"
            onClick={() => setMenuOpen((v) => !v)} title="Sessions, kill zones, levels, news, fair value gaps, your trades">
            <Layers size={13} />{!compact && <span className="draw-lbl">Overlays</span>}
          </button>
          {menuOpen && (
            <div className="overlay-menu" role="group" aria-label="Chart overlays">
              {LAYERS.map((l) => (
                <label key={l.key} title={l.title}>
                  <input type="checkbox" checked={layers.has(l.key)} onChange={() => toggleLayer(l.key)} /> {l.label}
                </label>
              ))}
              <p className="dim">{OVERLAY_NOTE}</p>
            </div>
          )}
        </span>
        <span className="draw-sep" />
        <button type="button" className="draw-btn" onClick={undo} disabled={!drawings.length} title="Remove the last drawing (Ctrl+Z)" aria-label="Undo">
          <Undo2 size={13} />{!compact && <span className="draw-lbl">Undo</span>}
        </button>
        <button type="button" className="draw-btn" onClick={clearAll} disabled={!drawings.length} title="Remove every drawing on this instrument" aria-label="Clear">
          <Trash2 size={13} />{!compact && <span className="draw-lbl">Clear</span>}
        </button>
        <button type="button" className="draw-btn" aria-label={chartTheme === 'light' ? 'Dark chart' : 'White chart'}
          title={chartTheme === 'light' ? 'Switch the chart to a dark background' : 'Switch the chart to a white background'}
          onClick={() => saveSettings({ chartTheme: chartTheme === 'light' ? 'dark' : 'light' })}>
          {chartTheme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
        </button>
        <button type="button" className={`draw-btn${listOpen ? ' on' : ''}`} aria-pressed={listOpen} aria-label="Drawings list"
          onClick={() => setListOpen((v) => !v)} title="Every drawing on this instrument: show, hide, lock, copy, delete">
          <List size={13} />
        </button>
        <button type="button" className="draw-btn" aria-label="Screenshot" onClick={screenshot}
          title="Save the chart as a PNG image (drawings and overlays included)">
          <Camera size={13} />
        </button>
        <button type="button" className={`draw-btn${showKeys ? ' on' : ''}`} aria-pressed={showKeys} aria-label="Keyboard shortcuts"
          onClick={() => setShowKeys((v) => !v)} title="Keyboard shortcuts (?)">
          <Keyboard size={13} />
        </button>
        <span className="draw-note" role="status">{note}</span>
      </div>

      <div className={`chart-wrap${tool ? ' drawing' : ''}${chartTheme === 'light' ? ' light' : ''}`} ref={containerRef}>
        {/* Floats over the chart: above it, it pushed the chart down mid-click. */}
        {selected && !tool && (
          <div className="draw-edit" role="group" aria-label={`Selected ${TOOLS[selected.type].label}`}>
            <b>{TOOLS[selected.type].label}</b>
            <input type="color" className="draw-color" aria-label="Colour" title="Colour"
              value={selected.color ?? toolColor(selected.type, chartTheme)}
              onChange={(e) => updateDrawing(symbol, selected.id, { color: e.target.value })} />
            <select className="draw-select" aria-label="Line width" title="Line width" value={selected.width ?? ''}
              onChange={(e) => updateDrawing(symbol, selected.id, { width: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">Width</option>
              {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w} px</option>)}
            </select>
            <select className="draw-select" aria-label="Line style" title="Line style" value={selected.dash ?? 'solid'}
              onChange={(e) => updateDrawing(symbol, selected.id, { dash: e.target.value })}>
              {LINE_STYLES.map((d) => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}
            </select>
            <TemplateMenu key={`${selected.type}:${tplVersion}`} drawing={selected} pick={tplPick} naming={tplName}
              onPick={(name) => {
                setTplPick(name);
                const t = getTemplates(selected.type)[name];
                if (t) { applyTemplate(symbol, selected.id, t); setMessage(`Template "${name}" applied.`); }
              }}
              onName={setTplName}
              onSave={() => {
                const n = saveTemplate(selected, tplName);
                if (!n) { setMessage('Give the template a name (at most 30 templates per tool).'); return; }
                setTplName(null); setTplPick(n); setTplVersion((v) => v + 1);
                setMessage(`Saved "${n}" for ${TOOLS[selected.type].label.toLowerCase()}s.`);
              }}
              onDelete={() => {
                deleteTemplate(selected.type, tplPick);
                setMessage(`Template "${tplPick}" deleted.`);
                setTplPick(''); setTplVersion((v) => v + 1);
              }} />
            {FIB_DEFAULTS[selected.type] && (
              <>
                <label className="draw-levels">
                  Levels
                  <input key={`${selected.id}:${selected.levels.join()}`} defaultValue={selected.levels.join(', ')}
                    aria-label="Fibonacci levels" title="Levels separated by commas, e.g. 0, 0.382, 0.5, 0.618, 1, 1.618 (61.8% also works). Enter applies."
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    onBlur={(e) => {
                      const levels = parseLevels(e.target.value);
                      if (levels) updateDrawing(symbol, selected.id, { levels });
                      else { setMessage('Levels need at least one number between -10 and 10.'); e.target.value = selected.levels.join(', '); }
                    }} />
                </label>
                <button type="button" className="draw-btn" title="Back to the standard levels"
                  onClick={() => updateDrawing(symbol, selected.id, { levels: FIB_DEFAULTS[selected.type] })}>Reset</button>
                <button type="button" className="draw-btn" title={`New ${TOOLS[selected.type].label.toLowerCase()}s start with these levels`}
                  onClick={() => { setFibDefaults(selected.type, selected.levels); setMessage(`New ${TOOLS[selected.type].label.toLowerCase()}s use these levels.`); }}>
                  Set as default
                </button>
              </>
            )}
            {selected.type === 'text' && (
              <textarea className="draw-text" aria-label="Note text" maxLength={MAX_TEXT} rows={2} autoFocus
                defaultValue={selected.text} key={selected.id}
                onChange={(e) => updateDrawing(symbol, selected.id, { text: e.target.value })} />
            )}
            {(selected.type === 'long' || selected.type === 'short') && (
              <>
                <label className="draw-rr">
                  Target R:R 1:
                  <input type="number" min="0.1" max="50" step="0.1" key={`${selected.id}:${selected.rr}`} defaultValue={selected.rr}
                    onChange={(e) => { const v = Number(e.target.value); if (v >= 0.1 && v <= 50) updateDrawing(symbol, selected.id, { rr: v }); }} />
                </label>
                <button type="button" className="draw-btn on" onClick={() => setTrading(selected)}
                  title="Opens a paper trade at the market price now, with this box's stop and target distances, after your checklist">
                  <ClipboardCheck size={13} /> Paper trade…
                </button>
              </>
            )}
            {TOOLS[selected.type].alert && (selected.type === 'hline' || alertClock(pair.group) != null) && (
              <button type="button" className={`draw-btn${selected.alert?.armed ? ' on' : ''}`} aria-pressed={!!selected.alert?.armed}
                onClick={() => toggleAlert(selected)} title={ALERT_NOTE}>
                {selected.alert?.armed ? <Bell size={13} /> : <BellOff size={13} />} {selected.alert?.armed ? 'Alert armed' : 'Alert off'}
              </button>
            )}
            {TOOLS[selected.type].alert && selected.type !== 'hline' && alertClock(pair.group) == null && (
              <span className="dim" title={NO_SLOPED_ALERT}>No alert on sloped lines for stocks</span>
            )}
            {selected.alert?.firedAt && !selected.alert.armed && (
              <span className="dim">Fired {new Date(selected.alert.firedAt).toLocaleString()} at {fmt(selected.alert.firedPrice, pair.decimals)}</span>
            )}
            <button type="button" className="draw-btn" onClick={() => { removeDrawing(symbol, selected.id); setSelectedId(null); }}
              title="Delete this drawing (Del)">
              <Trash2 size={13} /> Delete
            </button>
            <span className="dim">{selected.locked ? 'Locked: unlock it in the drawings list to move it' : 'Drag it, or its handles, to move it'}</span>
          </div>
        )}
        {listOpen && (
          <div className="draw-list" role="region" aria-label={`Drawings on ${symbol}`}>
            <div className="draw-list-head">
              <b>Drawings · {drawings.length}</b>
              <button type="button" className="draw-btn" aria-label="Close drawings list" onClick={() => setListOpen(false)}><X size={12} /></button>
            </div>
            {!drawings.length && <p className="dim">No drawings on {symbol} yet. Pick a tool above and click the chart.</p>}
            <ul>
              {[...drawings].reverse().map((d) => (
                <li key={d.id} className={`${d.id === selectedId ? 'on' : ''}${d.hidden ? ' off' : ''}`}>
                  <button type="button" className="dl-name" onClick={() => { setTool(null); setSelectedId(d.id); }} title="Select it">
                    <i className="dl-swatch" style={{ background: d.color ?? toolColor(d.type, chartTheme) }} />
                    {TOOLS[d.type].label}
                    <span className="dim">{d.type === 'text' ? (d.text || 'Note').slice(0, 18) : fmt(d.points[0].price, pair.decimals)}</span>
                    {d.alert?.armed && <Bell size={11} aria-label="alert armed" />}
                  </button>
                  <button type="button" className="draw-btn" aria-label={d.hidden ? `Show ${TOOLS[d.type].label}` : `Hide ${TOOLS[d.type].label}`}
                    title={d.hidden ? 'Show it on the chart' : 'Hide it from the chart (an armed alert still fires)'}
                    onClick={() => updateDrawing(symbol, d.id, { hidden: !d.hidden })}>
                    {d.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                  </button>
                  <button type="button" className={`draw-btn${d.locked ? ' on' : ''}`} aria-label={d.locked ? `Unlock ${TOOLS[d.type].label}` : `Lock ${TOOLS[d.type].label}`}
                    title={d.locked ? 'Unlock: it can be dragged again' : 'Lock: it cannot be dragged by accident'}
                    onClick={() => updateDrawing(symbol, d.id, { locked: !d.locked })}>
                    {d.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                  </button>
                  <button type="button" className="draw-btn" aria-label={`Copy ${TOOLS[d.type].label}`} title="Copy it (on top of the original, without its alert)"
                    onClick={() => { const c = cloneDrawing(symbol, d.id); if (c) { setTool(null); setSelectedId(c.id); } }}>
                    <Copy size={12} />
                  </button>
                  <button type="button" className="draw-btn" aria-label={`Delete ${TOOLS[d.type].label}`} title="Delete it"
                    onClick={() => { removeDrawing(symbol, d.id); if (selectedId === d.id) setSelectedId(null); }}>
                    <Trash2 size={12} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div style={{
          position: 'absolute', top: 10, left: 14, zIndex: 3, pointerEvents: 'none',
          display: 'flex', alignItems: 'center', gap: 6, color: 'var(--faint)', fontSize: 10,
          letterSpacing: '0.1em', textTransform: 'uppercase',
        }}>
          <Activity size={11} />
          {symbol} · {tf}{!compact && <> · Volatility {fmt(volatilityPips(pair), 1)} pips</>}
          {!compact && <>{' · '}{reversals ? `${reversals} reversal${reversals === 1 ? '' : 's'} marked (SWP sweep · RSI exhaustion)` : 'no reversals in view'}</>}
        </div>
        {simulated && (
          <div className="chart-sim" role="status">
            Simulated bars — not market data. Real {tf} bars load from the TradingView bridge when it is connected.
          </div>
        )}
        {!compact && backtest?.count > 0 && (
          <div
            className={`chart-backtest ${backtest.avgR >= 0 ? 'up' : 'dn'}`}
            title={'Each marked reversal traded as the engine would: entry at the bar close, stop beyond the swept extreme, '
              + 'target at the R:R, closed at market after the hold. A bar touching both levels counts as a loss. '
              + 'A few hundred bars is a small sample — read it as a sanity check, not a promise.'}
          >
            Backtest{backtest.live ? '' : ' (simulated bars)'}: {backtest.count} trades
            {' · '}{Math.round(backtest.winRate * 100)}% won
            {' · '}avg {backtest.avgR >= 0 ? '+' : ''}{backtest.avgR.toFixed(2)}R
            {' · '}total {backtest.totalR >= 0 ? '+' : ''}{backtest.totalR.toFixed(1)}R
            {' '}at {rrLabel(backtest.rr)}, {backtest.maxBars}-bar hold{backtest.book ? ` (${backtest.book})` : ''}
          </div>
        )}
        {signal && (
          <div className="chart-sig" style={{ position: 'absolute', top: 28, left: 14, zIndex: 3, pointerEvents: 'none' }}>
            <span className={`chart-sig-side ${signal.side === 'LONG' ? 'up' : 'dn'}`}>{signal.side}</span>
            <span>active signal</span>
            <b>E {fmt(signal.entry, signal.decimals)}</b>
            <b className="up">TP {fmt(signal.tp, signal.decimals)}</b>
            <b className="dn">SL {fmt(signal.sl, signal.decimals)}</b>
          </div>
        )}
      </div>

      {trading && (
        <ChecklistDialog symbol={symbol} side={trading.type === 'long' ? 'BUY' : 'SELL'} plan={positionPlan(trading)}
          onCancel={() => setTrading(null)} onConfirm={openPaperTrade} />
      )}
    </section>
  );
}
