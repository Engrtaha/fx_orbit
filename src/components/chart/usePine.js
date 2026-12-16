// A Pine Script on the chart (utils/pine.js): its lines on the price pane or a
// pane of their own, its shapes and strategy trades as markers. Re-run when
// the bars load and when a bar closes, not on every tick.
/* oxlint-disable react-hooks/exhaustive-deps -- the refs passed in never change */
import { useEffect, useState } from 'react';
import { HistogramSeries, LineSeries, LineStyle } from 'lightweight-charts';
import { runPine } from '../../utils/pine';

export function usePine({ chartRef, candleRef, volRef, drawnRef, pineMarksRef, pineRef, pushMarkers, pip, on, code, chartId }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !on) { setResult(null); return undefined; }
    let series = [];
    let run = 0;
    const clear = () => {
      const panes = new Set(series.map((s) => s.getPane()));
      for (const s of series) chart.removeSeries(s);
      series = [];
      // A pane left empty goes too; the price pane (0) always stays.
      for (const p of [...panes].sort((a, b) => b.paneIndex() - a.paneIndex())) {
        if (p.paneIndex() > 0 && !p.getSeries().length) chart.removePane(p.paneIndex());
      }
    };
    const draw = async () => {
      const id = ++run;
      const vol = new Map((volRef.current?.data() ?? []).map((v) => [v.time, v.value]));
      const bars = (candleRef.current?.data() ?? []).map((b) => ({ ...b, volume: vol.get(b.time) ?? 0 }));
      const out = await runPine(code, bars, pip);
      if (id !== run || chartRef.current !== chart) return; // a newer run or another chart
      clear();
      setResult(out);
      pineMarksRef.current = out.marks ?? [];
      const below = (out.series ?? []).some((s) => !s.overlay);
      const pane = chart.panes().length; // a pane of its own for plots off the price
      const { priceFormat } = candleRef.current.options();
      for (const s of out.series ?? []) {
        const opts = {
          color: s.color, title: s.title, priceLineVisible: false, lastValueVisible: true,
          ...(s.overlay ? { priceFormat } : {}),
          ...(s.kind === 'line' ? { lineWidth: 2, crosshairMarkerVisible: false, lineStyle: s.dashed ? LineStyle.Dashed : LineStyle.Solid } : {}),
        };
        const added = chart.addSeries(s.kind === 'hist' ? HistogramSeries : LineSeries, opts, s.overlay ? 0 : pane);
        added.setData(s.points);
        series.push(added);
      }
      if (below) chart.panes()[pane]?.setHeight(110);
      pushMarkers();
    };
    pineRef.current = () => { void draw(); };
    if (drawnRef.current) void draw();
    return () => {
      run += 1;
      pineRef.current = () => {};
      pineMarksRef.current = [];
      if (chartRef.current !== chart) return; // the chart itself is gone
      clear();
      pushMarkers();
    };
  }, [on, code, pip, chartId, pushMarkers]);
  return on ? result : null;
}
