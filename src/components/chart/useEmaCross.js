// The EMA cross indicator: two lines, a dot where they cross, and the trend now.
/* oxlint-disable react-hooks/exhaustive-deps -- the refs passed in never change */
import { useEffect, useState } from 'react';
import { LineSeries } from 'lightweight-charts';
import { emaCross } from '../../utils/emaCross';

export const EMA_COLORS = { short: '#338ced', long: '#e76624' };

// emaCrossRef.current(tick) redraws from the bars on screen: the chart calls it
// after loading bars (before it fits them, so the lines never hold the last
// timeframe's times) and on every live tick.
export function useEmaCross({ chartRef, candleRef, emaRef, drawnRef, emaMarksRef, emaCrossRef, pushMarkers, cross, chartId }) {
  const { on, short, long } = cross;
  const [up, setUp] = useState(null);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return undefined;
    emaRef.current?.applyOptions({ visible: !on }); // the plain EMA 20 makes room for the pair
    if (!on) return undefined;
    const add = (title, color) => chart.addSeries(LineSeries, {
      color, title, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false,
    });
    const fast = add(`EMA ${short}`, EMA_COLORS.short);
    const slow = add(`EMA ${long}`, EMA_COLORS.long);
    let drawnTo = null;
    const draw = (tick = false) => {
      const bars = candleRef.current?.data() ?? [];
      const r = emaCross(bars, short, long);
      setUp(r.up);
      const last = bars.at(-1)?.time ?? null;
      if (tick && last === drawnTo) { // same bar: only its point moved
        if (r.fast.length) fast.update(r.fast.at(-1));
        if (r.slow.length) slow.update(r.slow.at(-1));
        return;
      }
      drawnTo = last;
      const { priceFormat } = candleRef.current.options();
      for (const [series, line] of [[fast, r.fast], [slow, r.slow]]) {
        series.applyOptions({ priceFormat });
        series.setData(line);
      }
      emaMarksRef.current = r.crosses.map((c) => ({
        time: c.time, position: 'atPriceMiddle', price: c.price, shape: 'circle',
        color: c.up ? '#2dd4a7' : '#fb4b6a', text: c.up ? '▲' : '▼',
      }));
      pushMarkers();
    };
    emaCrossRef.current = draw;
    if (drawnRef.current) draw();
    return () => {
      emaCrossRef.current = () => {};
      emaMarksRef.current = [];
      if (chartRef.current !== chart) return; // the chart itself is gone
      chart.removeSeries(fast);
      chart.removeSeries(slow);
      pushMarkers();
    };
  }, [on, short, long, chartId, pushMarkers]);
  return on ? up : null;
}
