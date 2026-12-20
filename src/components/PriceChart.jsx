import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { crosshairTime } from '../utils/time';
import {
  createChart, createSeriesMarkers, CandlestickSeries, HistogramSeries, LineSeries, ColorType, CrosshairMode,
} from 'lightweight-charts';
import { wheelScrollsPage } from '../utils/chartWheel';
import {
  Activity, Timer, TrendingUp, MoveUpRight, Minus, Square, CircleDot, ChartBarBig, Type, ArrowBigUp, ArrowBigDown,
  Anchor, Footprints, Waves, Undo2, Trash2, Keyboard, Sun, Moon, Sparkles, Rows3, List, Camera, Redo2, ChartCandlestick, FileCode,
} from 'lucide-react';
import {
  TIMEFRAMES, backtestReversals, barCloseIn, engine, findReversals, fmt, symbolMarketClosed, tfPeriodMs, volatilityPips, FEED_NOTE,
} from '../data/marketEngine';
import { money } from '../utils/format';
import { loadSettings, saveSettings, subscribeSettings } from '../data/settings';
import { isReversalBook, rrLabel, strategyMaxHoldMs, strategyRewardRisk } from '../utils/riskReward';
import { fetchTvHistory } from '../data/tvClient';
import {
  TOOLS, dragDrawing, logicalToTime, positionLevels, sessionVwap, snapToBar,
} from '../utils/drawings';
import {
  addDrawing, canRedo, canUndo, clearDrawings, redoDrawing, removeDrawings, updateDrawings, getDrawings,
  subscribeDrawings, undoDrawing, updateDrawing,
} from '../data/drawingsStore';
import { DrawingsPrimitive } from './chartDrawings';
import { OverlayPrimitive } from './chartOverlays';
import ChecklistDialog from './ChecklistDialog';
import PendingOrders from './PendingOrders';
import MarketContext from './MarketContext';
import { orderName } from '../data/orders';
import { isLiveTf } from './chart/chartShared';
import { FP_SPACING, useFootprint } from './chart/useFootprint';
import { useChartLayers } from './chart/useChartLayers';
import { useEmaCross } from './chart/useEmaCross';
import { usePine } from './chart/usePine';
import PineDialog from './chart/PineDialog';
import { candlePatterns, patternMarkers } from '../utils/candlePatterns';
import { PINE_SAMPLE } from '../utils/pine';
import { DrawingEditBar, DrawingsList, EmaControl, OverlayMenu, SelectionBar } from './chart/ChartPanels';
import { emaSettings } from '../utils/emaCross';

// A trade's own window (chart, journal, review), opened from its marker; loaded on first use.
const TradeDetail = lazy(() => import('./TradeDetail'));
import { Badges, Delta } from './shared';

const TOOL_ICONS = {
  trendline: TrendingUp, ray: MoveUpRight, hline: Minus, rectangle: Square, fib: Rows3, fibCircle: CircleDot,
  volumeProfile: ChartBarBig, text: Type, long: ArrowBigUp, short: ArrowBigDown, avwap: Anchor,
};
const FOOTPRINT_NOTE = 'Buy and sell volume are estimated from the smaller bars inside each candle (1-minute on 2m to 15m '
  + 'charts, 5-minute on 30m and 1H, 15-minute on 4H, hourly on 1D, daily on 1W; ticks on 1m), by where each closed in its range. FX and CFD volume is tick volume (price changes), not exchange order flow. '
  + 'Amber marks a row where one side traded 3x the other. The pane below is the cumulative delta, reset at 17:00 New York.';
const VWAP_NOTE = 'Session VWAP: the volume-weighted average price since 17:00 New York, from tick volume.';
const KEYS_HELP = `Keys: ${Object.values(TOOLS).map((t) => `${t.key.toUpperCase()} ${t.label}`).join(' · ')}`
  + ' · F Footprint · A VWAP · E EMA cross · X Clean chart · Shift+click select several · Del delete selected · Ctrl+Z undo · Ctrl+Y redo · Esc cancel';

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

const NO_LAYERS = new Set();
const SHOT_BG = { dark: '#0b1220', light: '#ffffff' };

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

function emaSeries(candles, period) {
  const k = 2 / (period + 1);
  let prev;
  return candles.map((c, i) => {
    prev = i === 0 ? c.close : c.close * k + prev * (1 - k);
    return { time: c.time, value: prev };
  });
}

// "47s" for a moment, "12:04" within the hour, "2h 04m" within the day, "3d 02h" beyond it.
const closeLabel = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  if (s >= 86400) return `${Math.floor(s / 86400)}d ${String(Math.floor((s % 86400) / 3600)).padStart(2, '0')}h`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
};

// Wall-clock countdown to the next candle close on every timeframe. The bars
// are epoch-aligned, so this needs no feed — only the tape being open, which
// for crypto pairs means always.
function BarCountdown({ symbol, tf, timeframes, onTfChange }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const closed = symbolMarketClosed(symbol, new Date(now)).closed;
  return (
    <div className={`bar-close${closed ? ' shut' : ''}`}>
      <span className="bc-k" title={closed ? 'Bars are paused until the market reopens' : undefined}>
        <Timer size={11} /> {closed ? 'Market closed' : 'Bar closes in'}
      </span>
      {timeframes.map((t) => {
        const period = tfPeriodMs(t);
        const left = barCloseIn(t, now, symbol);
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
    engine.accountEquity() > 0 ? `${fmt(p.lots, 3)} lots ≈ ${money(p.riskUsd)} risk` : 'account used up: start fresh in Portfolio',
  ];
};

// compact: a cell of the multi-chart layout (no countdown row, no stat tiles).
// timeframes: the ones to offer (the Strategies page keeps to those it can backtest).
export default function PriceChart({ pair, symbol, tf, onTfChange, timeframes = TIMEFRAMES, signal, compact = false, toolbarExtra = null, linkGroup = null }) {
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
  const orderLinesRef = useRef([]); // waiting orders' lines: {id, part, price, line}
  const tradeMarksRef = useRef([]); // your trades' entry and exit
  const emaMarksRef = useRef([]); // EMA crosses
  const emaCrossRef = useRef(() => {}); // redraws the EMA cross (chart/useEmaCross.js)
  const patMarksRef = useRef([]); // candle patterns (utils/candlePatterns.js)
  const patOnRef = useRef(loadSettings().chartPatterns);
  const pineMarksRef = useRef([]); // a Pine Script's shapes and trades (chart/usePine.js)
  const pineRef = useRef(() => {}); // re-runs the Pine Script
  const ovRef = useRef(null); // the overlay layer (chartOverlays.js)
  const fpMapRef = useRef(null); // the footprint on screen, for its stacked imbalances
  const refreshRef = useRef(() => {});
  // One markers plugin: reversal arrows, trade marks and EMA crosses together, in time order.
  const cleanRef = useRef(loadSettings().chartClean);
  const pushMarkers = useCallback(() => {
    markersRef.current?.setMarkers([
      ...(cleanRef.current ? [] : revMarksRef.current), ...tradeMarksRef.current, ...emaMarksRef.current,
      ...(cleanRef.current || !patOnRef.current ? [] : patMarksRef.current), ...pineMarksRef.current,
    ].sort((x, y) => x.time - y.time));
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
  const [multi, setMulti] = useState([]); // more selected drawings (Shift+click), besides selectedId
  const [tradeOpen, setTradeOpen] = useState(null); // the trade whose marker was clicked
  if (drawSym !== symbol) {
    setDrawSym(symbol);
    setDrawings(getDrawings(symbol));
    setSelectedId(null);
    setMulti([]);
  }
  const selected = drawings.find((d) => d.id === selectedId) ?? null;
  const selection = drawings.filter((d) => d.id === selectedId || multi.includes(d.id));
  const [footprintOn, setFootprintOn] = useState(false);
  const footprintOnRef = useRef(false);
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
  // Clean chart hides the overlays, averages and markers without forgetting which were on.
  const [clean, setClean] = useState(() => loadSettings().chartClean);
  const shownLayers = clean ? NO_LAYERS : layers;
  const layersRef = useRef(shownLayers);
  useEffect(() => { layersRef.current = shownLayers; }, [shownLayers]);
  const [cross, setCross] = useState(() => emaSettings(loadSettings()));
  const [patternsOn, setPatternsOn] = useState(() => loadSettings().chartPatterns);
  const [pine, setPine] = useState(() => ({ on: loadSettings().pineOn, code: loadSettings().pineCode }));
  const [pineOpen, setPineOpen] = useState(false);
  const fineOn = layers.has('fpfine');
  const [menuOpen, setMenuOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => subscribeSettings((next) => {
    setChartTheme(next.chartTheme === 'light' ? 'light' : 'dark');
    setLayers((cur) => (cur.size === next.chartLayers.length && next.chartLayers.every((k) => cur.has(k)) ? cur : new Set(next.chartLayers)));
    setClean(next.chartClean);
    setPatternsOn(next.chartPatterns);
    setPine((cur) => (cur.on === next.pineOn && cur.code === next.pineCode ? cur : { on: next.pineOn, code: next.pineCode }));
    const c = emaSettings(next);
    setCross((cur) => (cur.on === c.on && cur.short === c.short && cur.long === c.long ? cur : c));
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
  const multiRef = useRef([]);
  useEffect(() => { multiRef.current = multi; primRef.current?.set({ selectedIds: new Set(multi) }); }, [multi]);
  useEffect(() => { dialogRef.current = !!trading || !!tradeOpen; }, [trading, tradeOpen]);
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
    let orderDrag = null;
    const orderAt = (p) => [...orderLinesRef.current].sort((a, b) => (b.part === 'entry') - (a.part === 'entry'))
      .find((l) => Math.abs((candles.priceToCoordinate(l.price) ?? -99) - p.y) <= 4) ?? null;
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
      const order = p && !hit ? orderAt(p) : null;
      if (order) { // a waiting order's line: drag it up or down
        stop(e);
        orderDrag = { ...order, to: null, all: orderLinesRef.current.filter((l) => l.id === order.id) };
        chart.applyOptions({ handleScroll: false, handleScale: false });
        try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
        return;
      }
      if (!hit) return;
      const id = hit.drawing.id;
      const inSelection = id === selectedRef.current || multiRef.current.includes(id);
      // Shift+click adds a drawing to the selection, or takes it out.
      if (e.shiftKey) {
        stop(e);
        if (!selectedRef.current) setSelectedId(id);
        else if (id === selectedRef.current) { const [next = null, ...rest] = multiRef.current; setSelectedId(next); setMulti(rest); }
        else setMulti((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
        return;
      }
      // A locked drawing is selected but stays put: the press pans the chart.
      if (hit.drawing.locked) { if (!inSelection) { setSelectedId(id); setMulti([]); } return; }
      // A press on a drawing grabs it: the chart must not pan underneath.
      stop(e);
      const from = logicalPoint(p);
      if (!from) return;
      // Pressing the body of one of several selected drawings moves them all.
      const group = inSelection && multiRef.current.length && hit.part === 'body'
        ? drawingsRef.current.filter((d) => !d.locked && (d.id === selectedRef.current || multiRef.current.includes(d.id)))
        : null;
      drag = { id, part: hit.part, from, orig: hit.drawing, moved: null, group, movedAll: null };
      chart.applyOptions({ handleScroll: false, handleScale: false });
      if (!group) { setSelectedId(id); setMulti([]); }
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    };
    const endOrderDrag = (apply) => {
      const { id, part, to, all } = orderDrag;
      orderDrag = null;
      chart.applyOptions({ handleScroll: true, handleScale: true });
      const why = apply && to != null ? engine.moveOrder(id, part, to) : null;
      // Refused or cancelled: the lines go back. Moved: the orders effect draws them anew.
      if (why || !apply) for (const l of all) l.line.applyOptions({ price: l.price });
      if (why) setMessage(`Order not moved: ${why}.`);
    };
    const onUp = (e) => {
      if (orderDrag) { stop(e); endOrderDrag(true); return; }
      if (drag) {
        stop(e);
        const { id, moved, movedAll } = drag;
        drag = null;
        chart.applyOptions({ handleScroll: true, handleScale: true });
        if (movedAll) updateDrawings(symRef.current, movedAll.map((d) => ({ id: d.id, patch: { points: d.points, rr: d.rr } })));
        else if (moved) updateDrawing(symRef.current, id, { points: moved.points, rr: moved.rr });
        return;
      }
      if (onBar(e)) return;
      const type = toolRef.current;
      const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4;
      down = null;
      if (!click) return;
      const p = inPane(e);
      if (!type) {
        if (p && !prim.hit(p)) { setSelectedId(null); setMulti([]); } // a click on empty chart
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
      if (orderDrag) {
        stop(e);
        const price = candles.coordinateToPrice(local(e).y);
        if (!(price > 0)) return;
        orderDrag.to = price;
        // The whole order moves with its price; its stop and target move alone.
        for (const l of orderDrag.all) {
          if (orderDrag.part === 'entry') l.line.applyOptions({ price: l.price + price - orderDrag.price });
          else if (l.part === orderDrag.part) l.line.applyOptions({ price });
        }
        return;
      }
      if (drag) {
        stop(e);
        const to = logicalPoint(local(e));
        if (!to) return;
        const snap = (d) => (d.type === 'avwap' ? { ...d, points: d.points.map((q) => ({ ...q, time: snapToBar(candles.data(), q.time) ?? q.time })) } : d);
        if (drag.group) {
          drag.movedAll = drag.group.map((d) => snap(dragDrawing(d, 'body', drag.from, to, candles.data())));
          const byId = new Map(drag.movedAll.map((d) => [d.id, d]));
          prim.set({ drawings: drawingsRef.current.map((d) => byId.get(d.id) ?? d) });
          return;
        }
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
      cursor(hit ? (hit.drawing.locked ? 'pointer' : hit.part === 'body' ? 'move' : 'grab') : p && e.buttons === 0 && orderAt(p) ? 'ns-resize' : '');
    };
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('pointermove', onMove, true);
    // A drag the browser cancelled (a touch turned scroll, a lost pointer):
    // put the drawing back and give the chart its panning again.
    const onCancel = () => {
      down = null;
      if (orderDrag) endOrderDrag(false);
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
    // Another instrument or timeframe: the old candles go at once. Left up while
    // the new ones loaded, a line drawn then was saved at the other one's price.
    if (viewKeyRef.current && viewKeyRef.current !== `${symbol}:${tf}`) {
      for (const s of [cs, volRef.current, emaRef.current]) s.setData([]);
      markersRef.current?.setMarkers([]);
      ovRef.current?.set({ sessions: [], levels: [], fvgs: [], hvns: [], trades: [], news: [] });
    }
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
      emaCrossRef.current();
      pineRef.current();
      const marks = reversalMarkers(data);
      revMarksRef.current = marks;
      patMarksRef.current = patternMarkers(candlePatterns(data));
      pushMarkers();
      setReversals(marks.length);
      setBacktest({ ...reversalBacktest(data, tf), live: !!engine.getState(symbol)?.liveTfs?.has(tf) });
      const viewKey = `${symbol}:${tf}`;
      if (viewKeyRef.current !== viewKey) {
        // With the footprint on, open wide enough for its numbers (latest bars).
        const ts = chartRef.current.timeScale();
        if (footprintOnRef.current) { ts.applyOptions({ barSpacing: FP_SPACING, rightOffset: 1 }); ts.scrollToRealTime(); } else ts.fitContent();
      }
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
        patMarksRef.current = patternMarkers(candlePatterns(bars));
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
      emaCrossRef.current(true);
      if (rolled) pineRef.current();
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
    if (next) { setSelectedId(null); setMulti([]); }
  }, []);

  // Undo / redo the last change to this instrument's drawings (data/drawingsStore.js).
  const undo = useCallback(() => { undoDrawing(symRef.current); }, []);
  const redo = useCallback(() => { redoDrawing(symRef.current); }, []);

  // Keyboard shortcuts, for the active chart only and never while typing.
  useEffect(() => {
    const onKey = (e) => {
      if (activeChart !== chartId || dialogRef.current) return;
      const t = e.target;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey && !e.altKey) { e.preventDefault(); undo(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'Escape') { if (toolRef.current) setTool(null); else { setSelectedId(null); setMulti([]); } return; }
      if (k === 'Delete' || k === 'Backspace') {
        if (!selectedRef.current) return;
        e.preventDefault();
        removeDrawings(symRef.current, [selectedRef.current, ...multiRef.current]);
        setSelectedId(null);
        setMulti([]);
        return;
      }
      if (k === 'f') { setFootprintOn((v) => !v); return; }
      if (k === 'a') { setVwapOn((v) => !v); return; }
      if (k === 'e') { saveSettings({ emaCross: !emaSettings(loadSettings()).on }); return; }
      if (k === 'x') { saveSettings({ chartClean: !loadSettings().chartClean }); return; }
      if (k === '?') { setShowKeys((v) => !v); return; }
      const hit = Object.keys(TOOLS).find((key) => TOOLS[key].key === k);
      if (hit) { e.preventDefault(); pickTool(toolRef.current === hit ? null : hit); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chartId, undo, redo, pickTool]);

  useFootprint({
    chartRef, candleRef, volRef, primRef, cvdRef, footprintOnRef, fpMapRef, refreshRef,
    compact, footprintOn, fineOn, symbol, tf, redraw, setFpStatus,
  });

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

  const shownCross = useMemo(() => (clean ? { ...cross, on: false } : cross), [clean, cross]);
  const emaUp = useEmaCross({
    chartRef, candleRef, emaRef, drawnRef, emaMarksRef, emaCrossRef, pushMarkers, cross: shownCross, chartId,
  });
  const pineResult = usePine({
    chartRef, candleRef, volRef, drawnRef, pineMarksRef, pineRef, pushMarkers, on: pine.on && !clean, code: pine.code || PINE_SAMPLE, chartId,
    pip: engine.getState(symbol)?.pip ?? 10 ** -Math.max(0, pair.decimals - 1),
  });
  useEffect(() => {
    patOnRef.current = patternsOn;
    pushMarkers();
  }, [patternsOn, pushMarkers]);
  useEffect(() => {
    cleanRef.current = clean;
    pushMarkers();
    emaRef.current?.applyOptions({ visible: !clean && !cross.on });
  }, [clean, cross.on, pushMarkers]);

  useChartLayers({
    chartRef, candleRef, containerRef, ovRef, primRef, fpMapRef, refreshRef, drawnRef, layersRef, tradeMarksRef, toolRef, tfRef,
    pushMarkers, symbol, tf, layers: shownLayers, chartId, linkGroup, setTradeOpen, setMessage,
  });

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

  // React runs cleanups in declaration order, so on leaving the page the chart
  // effect has already destroyed the chart: removing a line then queues a
  // repaint of it, which throws "Object is disposed".
  const dropLines = useCallback((cs, lines) => {
    if (chartRef.current) lines.forEach((l) => cs.removePriceLine(l));
  }, []);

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
    return () => dropLines(cs, lines);
  }, [signal, symbol, dropLines]);

  // Your waiting orders on this instrument: the price, its stop and target, each draggable.
  const ordersKey = engine.orders.filter((o) => o.symbol === symbol).map((o) => [o.id, o.price, o.slPips, o.tpPips].join(':')).join();
  useEffect(() => {
    const cs = candleRef.current;
    if (!cs || !ordersKey) return undefined;
    const pip = engine.pipFor(symbol);
    const lines = engine.orders.filter((o) => o.symbol === symbol).flatMap((o) => {
      const dir = o.side === 'BUY' ? 1 : -1;
      const mk = (part, price, color, title, lineStyle, lineWidth = 1) => ({
        id: o.id, part, price, line: cs.createPriceLine({ price, color, title, lineStyle, lineWidth, axisLabelVisible: true }),
      });
      return [
        mk('entry', o.price, o.side === 'BUY' ? '#2dd4a7' : '#fb4b6a', orderName(o), 0, 2),
        mk('sl', o.price - dir * o.slPips * pip, 'rgba(251, 75, 106, 0.7)', 'order SL', 1),
        mk('tp', o.price + dir * o.tpPips * pip, 'rgba(45, 212, 167, 0.7)', 'order TP', 1),
      ];
    });
    orderLinesRef.current = lines;
    return () => { orderLinesRef.current = []; dropLines(cs, lines.map((l) => l.line)); };
  }, [ordersKey, symbol, dropLines]);

  const clearAll = () => {
    if (!drawings.length || !window.confirm(`Delete all ${drawings.length} drawings on ${symbol}?`)) return;
    clearDrawings(symbol);
    setSelectedId(null);
  };

  const pendingPrice = (d) => +d.points[0].price.toFixed(pair.decimals);
  const openPaperTrade = () => {
    const d = trading;
    setTrading(null);
    if (!d) return;
    const plan = positionPlan(d);
    const side = d.type === 'long' ? 'BUY' : 'SELL';
    if (d.pending) {
      const price = pendingPrice(d);
      const refused = engine.orderRefusal(symbol, side, price);
      const o = refused ? null : engine.placeOrder({ symbol, side, price, slPips: plan.slPips, tpPips: plan.tpPips, context: { checklist: loadSettings().checklist ?? [] } });
      setMessage(o
        ? `${orderName(o)} ${symbol} waits at ${fmt(price, pair.decimals)}: drag its line to move it, cancel it under the chart`
        : `Order not placed: ${refused ?? 'check its stop and target'}.`);
      return;
    }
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
          {timeframes.map((t) => (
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

      {!compact && <BarCountdown symbol={symbol} tf={tf} timeframes={timeframes} onTfChange={onTfChange} />}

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
        <button type="button" className={`draw-btn${clean ? ' on' : ''}`} aria-pressed={clean} aria-label="Clean chart"
          onClick={() => saveSettings({ chartClean: !clean })} title="Only the candles, volume, your drawings and your orders. Press again to bring everything back. (X)">
          <Sparkles size={13} />{!compact && <span className="draw-lbl">Clean</span>}
        </button>
        <EmaControl compact={compact} cross={cross} up={emaUp} onChange={saveSettings} />
        <button type="button" className={`draw-btn${patternsOn ? ' on' : ''}`} aria-pressed={patternsOn} aria-label="Candle patterns"
          onClick={() => saveSettings({ chartPatterns: !patternsOn })}
          title="Candle patterns: engulfing, hammer, shooting star, morning and evening star and other classic reversals, marked on closed bars. They describe past bars; on their own they are not a signal.">
          <ChartCandlestick size={13} />{!compact && <span className="draw-lbl">Patterns</span>}
        </button>
        <button type="button" className={`draw-btn${pine.on ? ' on' : ''}`} aria-pressed={pine.on} aria-label="Pine Script"
          onClick={() => setPineOpen(true)} title="Run a TradingView Pine Script indicator or strategy on this chart">
          <FileCode size={13} />{!compact && <span className="draw-lbl">Pine</span>}
        </button>
        <OverlayMenu compact={compact} menuOpen={menuOpen} setMenuOpen={setMenuOpen} layers={layers} toggleLayer={toggleLayer} />
        <span className="draw-sep" />
        <button type="button" className="draw-btn" onClick={undo} disabled={!canUndo(symbol)} title="Undo the last change to the drawings (Ctrl+Z)" aria-label="Undo">
          <Undo2 size={13} />{!compact && <span className="draw-lbl">Undo</span>}
        </button>
        <button type="button" className="draw-btn" onClick={redo} disabled={!canRedo(symbol)} title="Redo (Ctrl+Y)" aria-label="Redo">
          <Redo2 size={13} />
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
        <span className={`draw-note${note === KEYS_HELP ? ' keys' : ''}`} role="status" title={note}>{note}</span>
      </div>

      <div className={`chart-wrap${tool ? ' drawing' : ''}${chartTheme === 'light' ? ' light' : ''}`} ref={containerRef}>
        {/* Floats over the chart: above it, it pushed the chart down mid-click. */}
        {!tool && multi.length > 0 && (
          <SelectionBar selection={selection} symbol={symbol} setSelectedId={setSelectedId} setMulti={setMulti} />
        )}
        {selected && !tool && !multi.length && (
          <DrawingEditBar selected={selected} symbol={symbol} pair={pair} chartTheme={chartTheme}
            tplPick={tplPick} setTplPick={setTplPick} tplName={tplName} setTplName={setTplName}
            tplVersion={tplVersion} setTplVersion={setTplVersion}
            setMessage={setMessage} setSelectedId={setSelectedId} setTrading={setTrading} toggleAlert={toggleAlert} />
        )}
        {listOpen && (
          <DrawingsList drawings={drawings} symbol={symbol} pair={pair} chartTheme={chartTheme} selectedId={selectedId}
            setTool={setTool} setSelectedId={setSelectedId} onClose={() => setListOpen(false)} />
        )}
        <div style={{
          position: 'absolute', top: 10, left: 14, zIndex: 3, pointerEvents: 'none',
          display: 'flex', alignItems: 'center', gap: 6, color: 'var(--faint)', fontSize: 10,
          letterSpacing: '0.1em', textTransform: 'uppercase',
        }}>
          <Activity size={11} />
          {symbol} · {tf}{FEED_NOTE[engine.feedStatus(engine.getState(symbol))]}{!compact && <> · Volatility {fmt(volatilityPips(pair), 1)} pips</>}
          {!compact && <>{' · '}{reversals ? `${reversals} reversal${reversals === 1 ? '' : 's'} marked (SWP sweep · RSI exhaustion)` : 'no reversals in view'}</>}
        </div>
        {simulated && (
          <div className="chart-sim" role="status">
            Simulated bars — not market data. Real {tf} bars load from the TradingView bridge when it is connected.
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

      {/* Under the chart: over it, it covered the news names. */}
      {!compact && !clean && backtest?.count > 0 && (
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

      {!compact && !clean && <MarketContext key={symbol} symbol={symbol} group={pair.group} />}

      <PendingOrders symbol={symbol} />

      {/* On the page body: the panel's entry animation (a transform) would trap a fixed window inside it. */}
      {tradeOpen && createPortal(
        <Suspense fallback={null}>
          <TradeDetail trade={tradeOpen} onClose={() => setTradeOpen(null)} />
        </Suspense>,
        document.body,
      )}
      {pineOpen && createPortal(
        <PineDialog code={pine.code} on={pine.on} result={pineResult}
          onRun={(code) => saveSettings({ pineOn: true, pineCode: code === PINE_SAMPLE ? '' : code })}
          onOff={() => saveSettings({ pineOn: false })} onClose={() => setPineOpen(false)} />,
        document.body,
      )}
      {trading && (
        <ChecklistDialog symbol={symbol} side={trading.type === 'long' ? 'BUY' : 'SELL'} plan={positionPlan(trading)}
          pending={trading.pending ? pendingPrice(trading) : null}
          onCancel={() => setTrading(null)} onConfirm={openPaperTrade} />
      )}
    </section>
  );
}
