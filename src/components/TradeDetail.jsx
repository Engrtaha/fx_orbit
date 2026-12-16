import { useEffect, useMemo, useRef, useState } from 'react';
import { crosshairTime } from '../utils/time';
import {
  createChart, CandlestickSeries, ColorType, CrosshairMode, LineStyle, createSeriesMarkers,
} from 'lightweight-charts';
import { wheelScrollsPage } from '../utils/chartWheel';
import { X } from 'lucide-react';
import { engine, fmt } from '../data/marketEngine';
import { usd } from '../utils/format';
import { contractSize, loadSettings } from '../data/settings';
import { fetchBrokerStatus, sendBrokerOrder } from '../data/tvClient';
import { deleteTradeForGood } from '../data/persistence';
import { Badges } from './shared';
import TradeReview from './TradeReview';
import { pickTf, sliceWindow, nearestTime } from '../utils/tradeWindow';

const utc = (ms) => new Date(ms).toLocaleString('en-GB', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
});

function duration(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

function Cell({ k, children }) {
  return (
    <div className="td-cell">
      <div className="k">{k}</div>
      <div className="v">{children}</div>
    </div>
  );
}

// Deletes a closed trade for good (a phantom or a bad import), after a
// confirmation that names it. Offered first on a trade flagged suspect.
function DeleteTrade({ trade, onDone }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (trade.status !== 'closed') return null;
  const del = async () => {
    const why = trade.context?.suspect ? `suspect: ${trade.context.suspect}` : 'deleted from the trade window';
    if (!window.confirm(`Delete ${trade.id} (${trade.symbol} ${trade.side}, ${usd(trade.pnl, false)}) for good?\n\nIt leaves the balance, History and the shared database, and cannot be restored from the app.`)) return;
    setBusy(true);
    try {
      await deleteTradeForGood(trade.id, why);
      onDone();
    } catch (err) {
      setMsg(`Not deleted: ${err.message}`);
      setBusy(false);
    }
  };
  return (
    <div className="td-broker">
      {trade.context?.suspect && <span>This close was far from the market price ({trade.context.suspect}).</span>}
      <button className="btn ghost sm" onClick={del} disabled={busy}>{busy ? 'Deleting…' : 'Delete trade'}</button>
      {msg && <span className="dim">{msg}</span>}
    </div>
  );
}

// Mirrors an open paper trade onto the OANDA practice account, when the bridge
// has one configured: same side, size (lots × contract) and stop/target. Only
// on a click, after a confirmation that names the order.
function BrokerMirror({ trade }) {
  const [status, setStatus] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    if (trade.status === 'open') fetchBrokerStatus(loadSettings().tvBackendUrl).then((s) => { if (on) setStatus(s); });
    return () => { on = false; };
  }, [trade.status]);
  if (trade.status !== 'open' || !status?.enabled) return null;
  const units = Math.round((Number(trade.lots) || 0) * contractSize(engine.defs.get(trade.symbol)));
  const send = async () => {
    const what = `${trade.side} ${units.toLocaleString()} units of ${trade.symbol}, stop ${trade.sl}${trade.tp > 0 ? `, target ${trade.tp}` : ''}`;
    if (!window.confirm(`Send this order to your OANDA PRACTICE account?\n\n${what}\n\nPractice account only — no real money.`)) return;
    setBusy(true);
    try {
      const fill = await sendBrokerOrder(loadSettings().tvBackendUrl, { symbol: trade.symbol, side: trade.side, units, sl: trade.sl, tp: trade.tp });
      setMsg(`Filled on the practice account at ${fill.price} (trade ${fill.id}).`);
    } catch (err) {
      setMsg(`Not sent: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="td-broker">
      <span>OANDA practice account · balance {status.balance?.toFixed?.(2)} {status.currency} · {status.openTrades} open</span>
      <button className="btn ghost sm" onClick={send} disabled={busy || units < 1}>{busy ? 'Sending…' : 'Mirror on practice account'}</button>
      {msg && <span className="dim">{msg}</span>}
    </div>
  );
}

export default function TradeDetail({ trade, onClose, onNextReview = null }) {
  const wrapRef = useRef(null);
  const chartApi = useRef(null); // for 'Attach this chart' (TradeReview)
  // Bumped when the trade's timeframe turns from simulated walk into real bars
  // (getCandles asks the bridge for them), so the chart redraws with them.
  const [liveV, setLiveV] = useState(0);

  const view = useMemo(() => {
    const s = engine.getState(trade.symbol);
    const closed = trade.status === 'closed';
    const dir = trade.side === 'BUY' ? 1 : -1;
    // Window end: the close time, or the newest candle for open trades — no
    // wall-clock read needed, so the render stays pure.
    const m1 = engine.getCandles(trade.symbol, '1m');
    const endSec = closed
      ? Math.floor(trade.closedAt / 1000)
      : (m1.length ? m1[m1.length - 1].time : Math.floor(trade.openedAt / 1000));
    // The timeframe must hold 300 bars reaching back to the OPEN from the newest
    // bar: a 30-minute trade closed three days ago is out of the 1m window (~5h).
    const newestSec = m1.length ? m1[m1.length - 1].time : endSec;
    const tf = pickTf(Math.max(newestSec, endSec) * 1000 - trade.openedAt);
    const bars = sliceWindow(
      engine.getCandles(trade.symbol, tf),
      Math.floor(trade.openedAt / 1000),
      endSec,
    );
    const live = !!s?.tv && !!s.liveTfs?.has(tf);
    return { s, dec: s ? s.decimals : 5, closed, dir, endMs: endSec * 1000, tf, bars, live, liveV };
    // engine.closeTrade mutates the trade in place, so the object alone never
    // changes when an open trade closes while this window is up.
  }, [trade.symbol, trade.side, trade.status, trade.openedAt, trade.closedAt, liveV]);

  useEffect(() => engine.subscribe(() => {
    const s = engine.getState(trade.symbol);
    if (!view.live && s?.tv && s.liveTfs?.has(view.tf)) setLiveV((v) => v + 1);
  }), [trade.symbol, view.live, view.tf]);

  // An open trade's duration and live P&L move while the window is up.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (trade.status === 'closed') return undefined;
    const id = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(id);
  }, [trade.status]);

  // A dialog: focus moves into it, Tab stays in it, and focus returns to the
  // row that opened it when it closes.
  const modalRef = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    modalRef.current?.querySelector('.td-close')?.focus();
    return () => { if (opener && typeof opener.focus === 'function') opener.focus(); };
  }, []);
  const trapTab = (e) => {
    if (e.key !== 'Tab' || !modalRef.current) return;
    const items = [...modalRef.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || view.bars.length < 2) return undefined;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 300,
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
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.12)' },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.12)',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
      },
      localization: {
        timeFormatter: crosshairTime,
      },
    });

    chartApi.current = chart;
    const cs = chart.addSeries(CandlestickSeries, {
      upColor: '#2dd4a7',
      downColor: '#fb4b6a',
      wickUpColor: '#2dd4a7',
      wickDownColor: '#fb4b6a',
      borderVisible: false,
      priceFormat: { type: 'price', precision: view.dec, minMove: 10 ** -view.dec },
    });
    cs.setData(view.bars.map((c) => ({
      time: c.time, open: c.open, high: c.high, low: c.low, close: c.close,
    })));

    const lines = [
      [trade.entry, '#22d3ee', LineStyle.Solid, 'Entry'],
      [trade.sl, '#fb4b6a', LineStyle.Dashed, 'SL'],
      [trade.tp, '#2dd4a7', LineStyle.Dashed, 'TP'],
    ];
    if (view.closed) lines.push([trade.exit, '#fbbf24', LineStyle.Dotted, 'Exit']);
    for (const [price, color, style, title] of lines) {
      if (!(price > 0)) continue; // no target on a trailing trade
      cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title });
    }

    const entryTime = nearestTime(view.bars, Math.floor(trade.openedAt / 1000));
    const markers = [{
      time: entryTime,
      position: view.dir > 0 ? 'belowBar' : 'aboveBar',
      color: view.dir > 0 ? '#2dd4a7' : '#fb4b6a',
      shape: view.dir > 0 ? 'arrowUp' : 'arrowDown',
      text: trade.side,
    }];
    if (view.closed) {
      markers.push({
        time: nearestTime(view.bars, Math.floor(trade.closedAt / 1000)),
        position: view.dir > 0 ? 'aboveBar' : 'belowBar',
        color: trade.pnl >= 0 ? '#2dd4a7' : '#fb4b6a',
        shape: 'circle',
        text: trade.exitReason,
      });
    }
    createSeriesMarkers(cs, markers);

    chart.timeScale().fitContent();
    const ro = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect;
      chart.applyOptions({ width: Math.floor(width) });
    });
    ro.observe(el);

    const releaseWheel = wheelScrollsPage(el);
    return () => {
      releaseWheel();
      ro.disconnect();
      chartApi.current = null;
      chart.remove();
    };
  }, [trade, view]);

  // The first stop: a trailing stop moves sl. A trailing trade has no target.
  const risk = Math.abs(trade.entry - (trade.context?.initialSl ?? trade.sl));
  const reward = trade.tp > 0 ? Math.abs(trade.tp - trade.entry) : null;
  // Open trade: marked at the live price only (never the simulated walk).
  const livePrice = view.closed ? null : engine.lastLivePrice(view.s);
  const liveMark = livePrice == null ? null : engine.pnlAt(trade, livePrice);

  return (
    <div className="td-overlay" onClick={onClose} role="presentation">
      <div className="td-modal panel rise" ref={modalRef} onClick={(e) => e.stopPropagation()} onKeyDown={trapTab}
        role="dialog" aria-modal="true" aria-label={`Trade ${trade.id} detail`}>
        <div className="td-head">
          <div className="td-title">
            {view.s && <Badges base={view.s.base} quote={view.s.quote} size={26} />}
            <b>{trade.id} · {trade.symbol}</b>
            <span className={`side-badge ${view.dir > 0 ? 'buy' : 'sell'}`}>{trade.side}</span>
            <span className={`status-badge ${view.closed ? (trade.pnl > 0 ? 'win' : 'loss') : 'open'}`}>
              {view.closed ? trade.exitReason.toUpperCase() : 'OPEN'}
            </span>
            {trade.context?.suspect && <span className="status-badge loss" title={trade.context.suspect}>SUSPECT · not counted</span>}
            {trade.status === 'open' && !engine.manages(trade) && <span className="status-badge open" title="Only the machine that opened it closes it; its result arrives with the next sync.">OTHER MACHINE</span>}
          </div>
          <button className="td-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="td-chart-wrap">
          {view.bars.length >= 2
            ? <div className="td-chart" ref={wrapRef} />
            : <div className="td-nochart">No chart data available for {trade.symbol}.</div>}
          <div className="td-tf">
            {trade.symbol} · {view.tf} · around the trade window
            {!view.live && <span className="td-sim"> · simulated bars, not market data</span>}
          </div>
        </div>

        <div className="td-grid">
          <Cell k="Entry"><span className="num">{fmt(trade.entry, view.dec)}</span></Cell>
          <Cell k={view.closed ? 'Exit' : 'Live price'}>{view.closed
            ? <span className="num">{fmt(trade.exit, view.dec)}</span>
            : livePrice != null ? <span className="num">{fmt(livePrice, view.dec)}</span> : <span className="dim">no live price</span>}</Cell>
          <Cell k="Stop loss"><span className="num" style={{ color: 'var(--red)' }}>{fmt(trade.sl, view.dec)}</span></Cell>
          <Cell k="Take profit"><span className="num" style={{ color: 'var(--green)' }}>{trade.tp > 0 ? fmt(trade.tp, view.dec) : 'Trailing stop'}</span></Cell>
          <Cell k="Pips">{view.closed
            ? <span className={`num ${trade.pips >= 0 ? 'up' : 'down'}`}>{trade.pips >= 0 ? '+' : ''}{trade.pips}</span>
            : liveMark ? <span className={`num ${liveMark.pips >= 0 ? 'up' : 'down'}`}>{liveMark.pips >= 0 ? '+' : ''}{liveMark.pips.toFixed(1)}</span> : <span className="dim">—</span>}</Cell>
          <Cell k="P&L">{view.closed
            ? <span className={`num ${trade.pnl >= 0 ? 'up' : 'down'}`}>{usd(trade.pnl)}</span>
            : liveMark ? <span className={`num ${liveMark.pnl >= 0 ? 'up' : 'down'}`}>{usd(liveMark.pnl)}</span> : <span className="dim">—</span>}</Cell>
          <Cell k="Lots"><span className="num">{trade.lots}</span></Cell>
          <Cell k="Planned R:R"><span className="num">{reward == null ? '—' : (reward / Math.max(risk, 1e-9)).toFixed(2)}</span></Cell>
          <Cell k="Opened"><span className="num">{utc(trade.openedAt)} UTC</span></Cell>
          <Cell k="Closed">{view.closed ? <span className="num">{utc(trade.closedAt)} UTC</span> : <span className="dim">still open</span>}</Cell>
          <Cell k="Duration"><span className="num">{duration((view.closed ? view.endMs : now) - trade.openedAt)}</span></Cell>
          <Cell k="Source"><span>{trade.source}</span></Cell>
        </div>

        <BrokerMirror trade={trade} />
        <DeleteTrade trade={trade} onDone={onClose} />

        <a className="btn ghost sm td-replay" onClick={onClose}
          href={`#/replay?symbol=${encodeURIComponent(trade.symbol)}&tf=${encodeURIComponent(view.tf === '1m' || view.tf === '5m' ? '15m' : view.tf)}&at=${trade.openedAt - 3 * 86400e3}`}>
          Practise this setup in Bar Replay
        </a>

        {trade.status === 'closed' && (
          <TradeReview trade={trade} onNext={onNextReview} captureChart={() => chartApi.current?.takeScreenshot() ?? null} />
        )}

        {trade.note && (
          <div className="td-note">
            <div className="k">Desk note</div>
            <div>{trade.note}</div>
          </div>
        )}
      </div>
    </div>
  );
}
