import { useRef, useState } from 'react';

// Small SVG charts for trade results: an equity curve with its drawdown below,
// a histogram of results in R, and a best-vs-worst-move scatter. Marks are
// drawn in a stretched viewBox; text and the tooltip are HTML on top, so they
// never stretch. Win/loss use the app's up/down colours, always next to a label
// or a shape (filled = win, hollow = loss), never colour alone.

// The tooltip is centred on the hovered point; near either edge it would be
// half cut off by the card's overflow, so keep its centre 10-90% across.
const tipLeft = (pct) => `${Math.min(90, Math.max(10, pct))}%`;

const UP = '#2dd4a7';
const DOWN = '#fb4b6a';
const GRID = 'rgba(148, 163, 184, 0.16)';

const signed = (v, unit) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}${unit === 'R' ? 'R' : ` ${unit}`}`;
const dateOf = (t) => (t ? new Date(t > 1e12 ? t : t * 1000).toISOString().slice(0, 10) : '');

// Hover index from the pointer's x over `n` evenly spaced points.
function useHover(n) {
  const ref = useRef(null);
  const [i, setI] = useState(null);
  const onMove = (e) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || n < 1) return;
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    setI(Math.round(x * (n - 1)));
  };
  return { ref, i, onMove, onLeave: () => setI(null) };
}

// points: [{ t, v, dd }] (see equitySeries). Two plots sharing the x axis, each
// with its own y: equity on top, drawdown from the running peak below.
export function EquityChart({ points, unit = 'R', height = 150, label = 'Equity' }) {
  const { ref, i: hoverAt, onMove, onLeave } = useHover(points?.length ?? 0);
  if (!points || points.length < 2) return <div className="eq-empty">Close more trades to draw the equity curve.</div>;
  const W = 600;
  const top = height * 0.68;
  const gap = 8;
  const bottom = height - top - gap;
  const vs = points.map((p) => p.v);
  const lo = Math.min(0, ...vs);
  const hi = Math.max(0, ...vs);
  const span = hi - lo || 1;
  const worst = Math.min(...points.map((p) => p.dd)) || -1;
  const x = (k) => (k / (points.length - 1)) * W;
  const yV = (v) => 4 + (1 - (v - lo) / span) * (top - 8);
  const yD = (d) => top + gap + (d / worst) * bottom;
  const line = points.map((p, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${yV(p.v).toFixed(1)}`).join('');
  const dd = `M0,${top + gap}${points.map((p, k) => `L${x(k).toFixed(1)},${yD(p.dd).toFixed(1)}`).join('')}L${W},${top + gap}Z`;
  const end = points[points.length - 1].v;
  const h = hoverAt == null ? null : points[hoverAt];
  return (
    <div className="tc-wrap" style={{ height }}>
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="tc-svg"
        onMouseMove={onMove} onMouseLeave={onLeave} role="img"
        aria-label={`${label}: ${signed(end, unit)} over ${points.length} points, deepest drawdown ${signed(worst, unit)}`}>
        <line x1="0" x2={W} y1={yV(0)} y2={yV(0)} stroke={GRID} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        <path d={dd} fill={DOWN} opacity="0.28" />
        <path d={line} fill="none" stroke={end >= 0 ? UP : DOWN} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {h && <line x1={x(hoverAt)} x2={x(hoverAt)} y1="0" y2={height} stroke="rgba(233,239,252,0.35)" vectorEffect="non-scaling-stroke" />}
      </svg>
      <span className="tc-axis" style={{ top: 2 }}>{signed(hi, unit)}</span>
      <span className="tc-axis" style={{ top: top + gap }}>drawdown {signed(worst, unit)}</span>
      {h && (
        <div className="tc-tip" style={{ left: tipLeft((hoverAt / (points.length - 1)) * 100) }}>
          <b>{dateOf(h.t)}</b>
          <span>{label} {signed(h.v, unit)}</span>
          <span>Drawdown {signed(h.dd, unit)}</span>
        </div>
      )}
    </div>
  );
}

// buckets: [{ from, to, count }] (see rBuckets). Bars right of 0R are wins.
export function RHistogram({ buckets, height = 130 }) {
  const { ref, i: hoverAt, onMove, onLeave } = useHover(buckets?.length ?? 0);
  const total = buckets?.reduce((a, b) => a + b.count, 0) ?? 0;
  if (!total) return <div className="eq-empty">No closed trades with a stop yet.</div>;
  const W = 600;
  const max = Math.max(...buckets.map((b) => b.count));
  const bw = W / buckets.length;
  const h = hoverAt == null ? null : buckets[hoverAt];
  const zeroAt = buckets.findIndex((b) => b.from >= 0); // first bucket above 0R
  const edgeLabel = (b, k) => (k === 0 ? `≤ ${b.to}R` : k === buckets.length - 1 ? `> ${b.from}R` : `over ${b.from} to ${b.to}R`);
  return (
    <div className="tc-wrap" style={{ height: height + 18 }}>
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="tc-svg" style={{ height }}
        onMouseMove={onMove} onMouseLeave={onLeave} role="img"
        aria-label={`Results in R: ${total} trades, ${buckets.filter((b) => b.from >= 0).reduce((a, b) => a + b.count, 0)} at or above 0R`}>
        {buckets.map((b, k) => {
          const bh = (b.count / max) * (height - 4);
          return b.count ? (
            <rect key={k} x={k * bw + 1} width={bw - 2} y={height - bh} height={bh} rx="2"
              fill={b.from >= 0 ? UP : DOWN} opacity={hoverAt === k ? 1 : 0.8} />
          ) : null;
        })}
      </svg>
      <div className="tc-ticks abs">
        <span style={{ left: 0 }}>≤ {buckets[0].to}R</span>
        {zeroAt > 0 && zeroAt < buckets.length && <span style={{ left: `${(zeroAt / buckets.length) * 100}%`, transform: 'translateX(-50%)' }}>0R</span>}
        <span style={{ right: 0 }}>&gt; {buckets.at(-1).from}R</span>
      </div>
      {h && (
        <div className="tc-tip" style={{ left: tipLeft(((hoverAt + 0.5) / buckets.length) * 100) }}>
          <b>{edgeLabel(h, hoverAt)}</b>
          <span>{h.count} trade{h.count === 1 ? '' : 's'} ({Math.round((h.count / total) * 100)}%)</span>
        </div>
      )}
    </div>
  );
}

// dots: [{ id, mae, mfe, r }] — how far each closed trade went against (x) and
// for (y) its entry, in R, before it closed at r. Winners left of -1R show a
// stop that was nearly hit; losers high on y gave back a move they had.
export function ExcursionScatter({ dots, height = 170 }) {
  const [tip, setTip] = useState(null);
  if (!dots?.length) return <div className="eq-empty">Trades record their best and worst move when they close.</div>;
  const W = 600;
  const maxX = Math.max(1.5, ...dots.map((d) => -d.mae));
  const maxY = Math.max(2, ...dots.map((d) => d.mfe));
  const px = (mae) => 10 + (-mae / maxX) * (W - 20);
  const py = (mfe) => height - 10 - (mfe / maxY) * (height - 20);
  return (
    <div className="tc-wrap" style={{ height: height + 18 }}>
      <svg viewBox={`0 0 ${W} ${height}`} className="tc-svg" style={{ height }} role="img"
        aria-label={`Best and worst move of ${dots.length} trades`} onMouseLeave={() => setTip(null)}>
        <line x1={px(-1)} x2={px(-1)} y1="0" y2={height} stroke={GRID} strokeDasharray="3 4" />
        <line x1="0" x2={W} y1={py(1)} y2={py(1)} stroke={GRID} strokeDasharray="3 4" />
        {dots.map((d) => {
          const win = d.r > 0;
          return (
            <g key={d.id} onMouseEnter={() => setTip(d)}>
              <circle cx={px(d.mae)} cy={py(d.mfe)} r="9" fill="transparent" />
              <circle cx={px(d.mae)} cy={py(d.mfe)} r="4.5" fill={win ? UP : 'none'} stroke={win ? '#0d1424' : DOWN} strokeWidth={win ? 1.5 : 2} />
            </g>
          );
        })}
      </svg>
      <div className="tc-ticks"><span>0R against</span><span>worst move against →</span><span>{maxX.toFixed(1)}R</span></div>
      <span className="tc-axis" style={{ top: 2 }}>best move {maxY.toFixed(1)}R</span>
      <div className="tc-legend"><span><i className="dot win" /> win</span><span><i className="dot loss" /> loss</span></div>
      {tip && (
        <div className="tc-tip" style={{ left: tipLeft((px(tip.mae) / W) * 100), top: `${(py(tip.mfe) / height) * 100}%` }}>
          <b>{tip.id}</b>
          <span>Closed {signed(tip.r, 'R')}</span>
          <span>Best {signed(tip.mfe, 'R')} · worst {signed(tip.mae, 'R')}</span>
        </div>
      )}
    </div>
  );
}
