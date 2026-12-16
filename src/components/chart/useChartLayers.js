// The refs and state setters arrive as arguments, so the rule cannot see they are stable;
// the dependency arrays are the ones these effects had inside PriceChart.
/* oxlint-disable react-hooks/exhaustive-deps */
import { useEffect, useRef } from 'react';
import { engine, tfPeriodMs } from '../../data/marketEngine';
import {
  barAt, deltaDivergences, fairValueGaps, keyLevels, newsMarks, sessionBoxes, stackedImbalances, tradeMarkers, tradeSpans,
} from '../../utils/overlays';
import { calendarItems } from '../../data/newsWatch';
import { OLD_BRIDGE, fetchDepth } from '../../data/tvClient';
import { highVolumeNodes } from '../../utils/drawings';
import { sizeText, sizeUnit } from '../../utils/depth';
import { isLiveTf } from './chartShared';

// Charts in one layout share the crosshair: hover one and the others show the
// same moment, on their own bar and price. group -> Set(follow(time | null)).
const crossLinks = new Map();

// The overlay layer, trade markers (and their clicks) and the linked crosshair, for PriceChart.
export function useChartLayers({
  chartRef, candleRef, containerRef, ovRef, primRef, fpMapRef, refreshRef, drawnRef, layersRef, tradeMarksRef, toolRef, tfRef,
  pushMarkers, symbol, tf, layers, chartId, linkGroup, setTradeOpen, setMessage,
}) {
  const spansRef = useRef([]); // this chart's trades, for a click on their markers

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
      spansRef.current = spans;
      tradeMarksRef.current = tradeMarkers(spans, bars);
      pushMarkers();
      const daily = live && on.has('levels') ? engine.liveCandles(symbol, '1D') : null;
      const st = engine.getState(symbol);
      const last = bars.length ? bars[bars.length - 1].time : 0;
      ov.set({
        sessions: live && intraday && (on.has('sessions') || on.has('killzones'))
          ? sessionBoxes(bars, { sessions: on.has('sessions'), killZones: on.has('killzones') }) : [],
        levels: daily ? keyLevels(daily) : [],
        // The engine's bars: the series holds no volume.
        hvns: live && on.has('hvn') ? highVolumeNodes(engine.getCandles(symbol, tf)) : [],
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

  // Sellers above the price and buyers below it, through the bridge: the biggest
  // orders waiting (crypto), or the biggest sizes quoted lately (FX and metals).
  const walls = layers.has('walls');
  useEffect(() => {
    const ov = ovRef.current;
    const { base, group } = engine.getState(symbol) ?? {};
    ov?.set({ walls: [] });
    if (!walls || !group || group === 'Index' || group === 'Stock') return undefined;
    let cancelled = false;
    let told = false;
    let nextAt = 0; // quotes change slowly: once a minute is enough, after the first that worked
    const load = async () => {
      if (!engine.getState(symbol)?.tv) { ovRef.current?.set({ walls: [] }); return; }
      if (Date.now() < nextAt) return;
      const r = await fetchDepth(symbol, { walls: 1 }).catch((err) => {
        if (!cancelled && !told && err.message === OLD_BRIDGE) { told = true; setMessage(OLD_BRIDGE); }
        return null;
      });
      if (cancelled || !r) return;
      if (r.kind === 'quotes') nextAt = Date.now() + 60_000;
      const word = r.kind === 'quotes' ? 'quoted' : 'orders';
      ovRef.current?.set({
        walls: (r.walls ?? []).map((w) => ({ ...w, label: `${w.side === 'buy' ? 'Buy' : 'Sell'} ${word} ${sizeText(w.size)} ${sizeUnit(base)}` })),
      });
    };
    void load();
    const id = setInterval(() => { void load(); }, 5_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [symbol, walls, chartId]);

  // A click just above or below a bar that carries a trade marker opens that
  // trade's window (the newest, if several share the bar).
  useEffect(() => {
    const chart = chartRef.current;
    const cs = candleRef.current;
    if (!chart || !cs) return undefined;
    const onClick = (param) => {
      if (toolRef.current || !param.point || param.time == null || primRef.current?.hit(param.point)) return;
      const bars = cs.data();
      const bar = bars.find((b) => b.time === param.time);
      if (!bar) return;
      const yHigh = cs.priceToCoordinate(bar.high);
      const yLow = cs.priceToCoordinate(bar.low);
      const py = param.point.y;
      const nearMarker = (yHigh != null && py < yHigh && yHigh - py <= 48) || (yLow != null && py > yLow && py - yLow <= 48);
      if (!nearMarker) return;
      const onBar = (t) => t != null && barAt(bars, t)?.time === bar.time;
      const hits = spansRef.current.filter((s) => onBar(s.from) || onBar(s.to));
      const trade = hits.length ? engine.getTrades().find((t) => t.id === hits[0].id) : null;
      if (!trade) return;
      setTradeOpen(trade);
      if (hits.length > 1) setMessage(`${hits.length} trades on this bar — showing the newest. History lists them all.`);
    };
    chart.subscribeClick(onClick);
    return () => chart.unsubscribeClick(onClick);
  }, [chartId]);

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
}
