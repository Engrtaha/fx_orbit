// ── Pine Script on the chart's bars (PineTS, AGPL-3.0) ───────────────────────
// Runs a TradingView Pine v5/v6 indicator or strategy on the bars the chart
// holds and hands back what the chart can draw: lines and histograms, shape
// marks, and a strategy's closed trades in pips. Labels, boxes, tables, fills
// and background colours are not drawn. PineTS covers most of Pine but not
// all of it; an unknown function fails the run with its message.
// PineTS (~800 KB) is loaded on first use, not with the app.

export const PINE_SAMPLE = `//@version=6
indicator("EMA 50 and RSI 14 under 30", overlay=true)
plot(ta.ema(close, 50), "EMA 50", color=color.orange)
plotshape(ta.crossunder(ta.rsi(close, 14), 30), "RSI < 30", shape.triangleup, location.belowbar, color.teal)
`;
export const PINE_MAX = 20000; // characters

const LINE = new Set([undefined, 'line', 'style_line', 'linebr', 'style_linebr', 'stepline', 'style_stepline', 'hline', 'circles', 'style_circles', 'cross', 'style_cross']);
const HIST = new Set(['histogram', 'style_histogram', 'columns', 'style_columns', 'area', 'style_area']);
const MARK = new Set(['shape', 'char', 'arrow']);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// ctx (PineTS's run result) + pip → { title, overlay, series, marks, strategy, skipped }.
// Times come back in ms; the chart counts seconds.
export function pineOutput(ctx, pip = 1) {
  const overlay = !!ctx.indicator?.overlay;
  const series = [];
  const marks = [];
  const skipped = new Set();
  for (const [key, p] of Object.entries(ctx.plots ?? {})) {
    if (key.startsWith('__')) continue; // labels, lines, boxes, tables: drawing objects
    const style = p.options?.style;
    const onPrice = p.options?.overlay ?? overlay;
    if (MARK.has(style)) {
      const loc = String(p.options?.location ?? '').toLowerCase();
      const pos = loc.includes('below') || loc === 'bottom' ? 'belowBar' : loc.includes('absolute') ? 'inBar' : 'aboveBar';
      const shape = style === 'char' ? 'circle' : /down/.test(p.options?.shape ?? '') ? 'arrowDown' : /up/.test(p.options?.shape ?? '') ? 'arrowUp' : 'circle';
      for (const d of p.data) {
        if (d.value === true || finite(d.value)) {
          marks.push({ time: d.time / 1000, position: pos, shape, color: d.options?.color || p.options?.color || '#2962ff', text: p.title ?? '' });
        }
      }
    } else if (LINE.has(style) || HIST.has(style)) {
      const points = p.data.map((d) => (finite(d.value) ? { time: d.time / 1000, value: d.value } : { time: d.time / 1000 }));
      if (!points.some((x) => 'value' in x)) continue;
      series.push({
        key, title: p.title ?? key, kind: HIST.has(style) ? 'hist' : 'line', dashed: style === 'hline',
        color: p.options?.color || p.data.find((d) => d.options?.color)?.options.color || '#2962ff', overlay: onPrice, points,
      });
    } else skipped.add(style);
  }
  let strategy = null;
  const closed = ctx.strategy?.closedtrades;
  if (Array.isArray(closed) && (closed.length || ctx.strategy?.opentrades?.length)) {
    const trades = closed.map((t) => {
      const dir = t.size < 0 ? -1 : 1;
      return {
        side: dir > 0 ? 'BUY' : 'SELL', entryTime: t.entry_time / 1000, exitTime: t.exit_time / 1000,
        entry: t.entry_price, exit: t.exit_price, pips: +(((t.exit_price - t.entry_price) * dir) / pip).toFixed(1),
      };
    });
    const gain = trades.filter((t) => t.pips > 0).reduce((a, t) => a + t.pips, 0);
    const loss = -trades.filter((t) => t.pips < 0).reduce((a, t) => a + t.pips, 0);
    strategy = {
      trades, count: trades.length, wins: trades.filter((t) => t.pips > 0).length,
      pips: +(gain - loss).toFixed(1), profitFactor: loss > 0 ? +(gain / loss).toFixed(2) : gain > 0 ? null : 0,
      open: ctx.strategy.opentrades?.length ?? 0,
    };
    for (const t of trades) {
      marks.push({ time: t.entryTime, position: t.side === 'BUY' ? 'belowBar' : 'aboveBar', shape: t.side === 'BUY' ? 'arrowUp' : 'arrowDown', color: '#a78bfa', text: t.side === 'BUY' ? 'Pine buy' : 'Pine sell' });
      marks.push({ time: t.exitTime, position: 'inBar', shape: 'square', color: t.pips >= 0 ? '#2dd4a7' : '#fb4b6a', text: `${t.pips >= 0 ? '+' : ''}${t.pips}` });
    }
  }
  skipped.delete(undefined);
  return { title: ctx.indicator?.title ?? '', overlay, series, marks, strategy, skipped: [...skipped] };
}

// code + bars [{time (s), open, high, low, close, volume}] → pineOutput, or { error }.
export async function runPine(code, bars, pip) {
  const src = String(code ?? '');
  if (!src.trim()) return { error: 'Paste a Pine Script first.' };
  if (src.length > PINE_MAX) return { error: `The script is over ${PINE_MAX} characters.` };
  if (!bars?.length) return { error: 'No bars on the chart yet.' };
  try {
    const { PineTS } = await import('pinets');
    const data = bars.map((b) => ({ openTime: b.time * 1000, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 }));
    return pineOutput(await new PineTS(data).run(src), pip);
  } catch (err) {
    return { error: String(err?.message ?? err).slice(0, 300) };
  }
}
