// The refs and state setters arrive as arguments, so the rule cannot see they are stable;
// the dependency arrays are the ones these effects had inside PriceChart.
/* oxlint-disable react-hooks/exhaustive-deps */
import { useCallback, useEffect, useRef } from 'react';
import { HistogramSeries } from 'lightweight-charts';
import { engine, tfPeriodMs } from '../../data/marketEngine';
import { loadSettings } from '../../data/settings';
import { fetchBacktestBars } from '../../data/tvClient';
import { fetchJson } from '../../utils/http';
import {
  alignFootprint, cumulativeDelta, footprintCandle, footprintSource, niceStep, scaleVolumes,
} from '../../utils/drawings';
import { isLiveTf } from './chartShared';

// Candle colours. With a footprint on screen the series is hidden (CANDLE_HIDDEN)
// and the footprint layer draws each candle beside its cells.
const CANDLE_SOLID = { upColor: '#2dd4a7', downColor: '#fb4b6a', wickUpColor: '#2dd4a7', wickDownColor: '#fb4b6a' };
// Hidden while the footprint draws the candles itself (beside its cells).
const CANDLE_HIDDEN = {
  upColor: 'rgba(0, 0, 0, 0)', downColor: 'rgba(0, 0, 0, 0)', wickUpColor: 'rgba(0, 0, 0, 0)', wickDownColor: 'rgba(0, 0, 0, 0)',
};
// Candle spacing (px) with the footprint on: wide enough for the sell x buy
// numbers, as a footprint chart opens on TradingView.
export const FP_SPACING = 96;
const SOURCE_LABEL = { '1m': 'one-minute', '5m': 'five-minute', '15m': '15-minute', '1H': 'hourly', '1D': 'daily' };

// 1-minute history for the fine footprint, kept 10 minutes per instrument and
// size: a chart repaints often, and a deep download takes a while.
const fineCache = new Map();
function fineBars(symbol, count) {
  const key = `${symbol}:${count}`;
  const hit = fineCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.promise;
  const promise = fetchBacktestBars(loadSettings().tvBackendUrl, symbol, '1m', { deep: true, count }).then((r) => r.candles);
  promise.catch(() => fineCache.delete(key));
  fineCache.set(key, { at: Date.now(), promise });
  return promise;
}

// The volume footprint and its cumulative-delta pane, for PriceChart.
export function useFootprint({
  chartRef, candleRef, volRef, primRef, cvdRef, footprintOnRef, fpMapRef, refreshRef,
  compact, footprintOn, fineOn, symbol, tf, redraw, setFpStatus,
}) {
  const fpKeyRef = useRef(''); // symbol:tf the footprint last laid out

  // Cumulative delta in its own pane under the chart (pane 1), or none.
  const showCvd = useCallback((points) => {
    const chart = chartRef.current;
    if (!chart) return;
    if (!points?.length) {
      if (cvdRef.current) {
        const pane = cvdRef.current.getPane();
        chart.removeSeries(cvdRef.current);
        cvdRef.current = null;
        if (pane.paneIndex() > 0 && !pane.getSeries().length) chart.removePane(pane.paneIndex());
      }
      return;
    }
    if (!cvdRef.current) {
      const pane = chart.panes().length; // its own pane: a Pine script may hold pane 1
      cvdRef.current = chart.addSeries(HistogramSeries, {
        priceLineVisible: false, lastValueVisible: true, title: 'CVD', priceFormat: { type: 'volume' },
      }, pane);
      chart.panes()[pane]?.setHeight(compact ? 70 : 100);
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
    footprintOnRef.current = footprintOn;
    const key = footprintOn ? `${symbol}:${tf}` : '';
    if (fpKeyRef.current !== key) {
      const ts = chartRef.current?.timeScale();
      // The last pair's or timeframe's delta would sit on this chart's time axis
      // (and throw its fit off) until the new one is worked out.
      cvdRef.current?.setData([]);
      if (ts && footprintOn) { ts.applyOptions({ barSpacing: FP_SPACING, rightOffset: 1 }); ts.scrollToRealTime(); }
      else if (ts && fpKeyRef.current) { ts.applyOptions({ rightOffset: 5 }); ts.fitContent(); } // switched off: back to the whole history
      fpKeyRef.current = key;
    }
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

    // The finest bars that reach back over every candle on screen (1m on 2m
    // to 15m charts, 5m on 30m and 1H, 15m on 4H, 1H on 1D, 1D on 1W): 1m bars alone covered
    // only the last 3.5 days, so most 1H/4H/1D candles had no footprint.
    const src = footprintSource(tf, Math.max(300, cs.data().length));
    let minutes = [];
    let source = '';
    // Fine: 1-minute history where it reaches, the coarser bars before it.
    let fineRaw = null; // as downloaded (Dukascopy's volume units)
    let fine = null; // on TradingView's volume scale, once the coarser bars are in
    let fineNote = '';
    // Re-run on a timer as well as on load: the bars can turn live (or the feed
    // drop) after the 1-minute history arrived, and the forming candle's delta
    // moves every minute. Each run also refreshes the status line.
    const compute = () => {
      if (!isLiveTf(symbol, tf)) { clear(NEEDS_BARS); return; }
      // Another feed: its volume goes on TradingView's scale, from the coarser bars.
      if (fineRaw?.length && !fine) fine = scaleVolumes(fineRaw, minutes, tfPeriodMs(src) / 1000);
      const base = fine?.length ? [...minutes.filter((b) => b.time < fine[0].time), ...fine] : minutes;
      const merged = new Map(base.map((b) => [b.time, b]));
      for (const b of engine.liveCandles(symbol, fine?.length ? '1m' : src) ?? []) merged.set(b.time, b);
      const mins = [...merged.values()].sort((a, b) => a.time - b.time);
      const period = tfPeriodMs(tf) / 1000;
      const candles = cs.data();
      const step = stepFor(candles, 14);
      const map = new Map();
      for (const c of candles) {
        const fp = footprintCandle(c, period, mins, 8, step);
        if (fp) map.set(c.time, fp);
      }
      const from = fine?.length
        ? `${fine.length.toLocaleString()} one-minute bars (fine) and ${SOURCE_LABEL[src]} bars before them`
        : `${mins.length.toLocaleString()} ${SOURCE_LABEL[src]} bars`;
      show(map, `Footprint: ${map.size} of ${candles.length} candles from ${from} (${source})${fineNote} · `
        + 'CVD below covers the same candles');
    };
    fetchBacktestBars(loadSettings().tvBackendUrl, symbol, src, { deep: false, count: 5000 })
      .then((r) => {
        if (cancelled) return;
        minutes = r.candles;
        source = r.source === 'dukascopy' ? 'Dukascopy' : 'TradingView';
        compute();
      })
      .catch((err) => { if (!cancelled) setFpStatus(`Footprint needs ${SOURCE_LABEL[src]} bars from the bridge (${err.message}).`); });
    if (fineOn && src && src !== '1m') {
      fineNote = ' · downloading 1-minute history for the fine footprint (the first time can take a few minutes)';
      const count = Math.min(60_000, Math.round((Math.max(300, cs.data().length) * tfPeriodMs(tf)) / 60_000));
      fineBars(symbol, count)
        .then((bars) => {
          if (cancelled) return;
          fineRaw = bars;
          fineNote = bars.length ? ' · 1-minute volume scaled to TradingView\'s' : ' · no 1-minute history for this instrument';
          if (minutes.length) compute();
        })
        .catch((err) => { if (!cancelled) fineNote = ` · fine footprint unavailable (${err.message})`; });
    }
    const id = setInterval(() => { if (!cancelled && minutes.length) compute(); }, 5_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [footprintOn, fineOn, symbol, tf, redraw, showCvd]);
}
