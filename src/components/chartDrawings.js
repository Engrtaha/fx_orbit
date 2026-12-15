// ── Chart drawing layer ──────────────────────────────────────────────────────
// A lightweight-charts series primitive: the library calls draw() on every
// repaint (scroll, zoom, price-scale drag, new bar), so drawings never drift
// from the bars they are anchored to. Math lives in utils/drawings.js. Each
// pass also records every drawing's on-screen shape (geoms), which the chart
// hit-tests to select and drag a drawing.

import {
  FIB_CIRCLE_LEVELS, anchoredVwap, compactVolume, hitTest, positionLevels, timeToLogical, volumeProfile,
} from '../utils/drawings';

const COLORS = {
  trendline: '#22d3ee',
  ray: '#a78bfa',
  hline: '#38bdf8',
  rectangle: 'rgba(34, 211, 238, 0.9)',
  fibCircle: '#fbbf24',
  volumeProfile: '#94a3b8',
  text: '#e9effc',
  long: '#2dd4a7',
  short: '#fb4b6a',
  avwap: '#f472b6',
};
const BUY = 'rgba(45, 212, 167, ';
const SELL = 'rgba(251, 75, 106, ';
const ALERT = '#fbbf24';
const FONT = "10px 'JetBrains Mono', monospace";
const TEXT_FONT = "12px 'Inter', system-ui, sans-serif";

export class DrawingsPrimitive {
  // getVolumeBars: the displayed bars with volume (the series holds OHLC only).
  // isLive(): whether those bars are market data; the volume tools draw nothing
  // from the simulated walk's made-up volume.
  // describePosition(d): label lines for a position box (lots need the engine).
  constructor({ getVolumeBars, isLive = () => true, describePosition = null }) {
    this.getVolumeBars = getVolumeBars;
    this.isLive = isLive;
    this.describePosition = describePosition;
    this.drawings = [];
    this.preview = null;
    this.selectedId = null;
    this.footprint = null; // Map(candle time -> footprintCandle result)
    this.geoms = new Map(); // drawing id -> on-screen shape, from the last draw
    this.view = { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) };
    this.views = [this.view];
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews() { return this.views; }

  set(patch) {
    Object.assign(this, patch);
    this.requestUpdate?.();
  }

  // The drawing (and which part of it) under a point, topmost first.
  hit(p) {
    for (const d of [...this.drawings].reverse()) {
      const part = hitTest(this.geoms.get(d.id), p);
      if (part) return { drawing: d, part };
    }
    return null;
  }

  draw(target) {
    if (!this.chart || !this.series) return;
    const data = this.series.data();
    if (data.length < 2) return;
    const ts = this.chart.timeScale();
    const x = (time) => ts.logicalToCoordinate(timeToLogical(data, time));
    const y = (price) => this.series.priceToCoordinate(price);
    const geoms = new Map();
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      ctx.font = FONT;
      if (this.footprint) this.drawFootprint(ctx, data, ts, y);
      for (const d of this.preview ? [...this.drawings, this.preview] : this.drawings) {
        const pts = d.points.map((p) => ({ x: x(p.time), y: y(p.price) }));
        if (pts.some((p) => p.x == null || p.y == null || !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
        const [p1, p2 = p1] = pts;
        const selected = d.id != null && d.id === this.selectedId;
        const g = { handles: pts.map((p, k) => ({ ...p, part: `p${k}` })) };
        ctx.globalAlpha = d === this.preview ? 0.6 : 1;
        ctx.strokeStyle = COLORS[d.type];
        ctx.fillStyle = COLORS[d.type];
        ctx.lineWidth = selected ? 2.5 : 1.5;
        ctx.setLineDash([]);
        if (d.type === 'trendline') { this.line(ctx, p1, p2); g.segments = [[p1, p2]]; }
        else if (d.type === 'ray') g.segments = [this.ray(ctx, p1, p2, mediaSize)];
        else if (d.type === 'hline') this.hline(ctx, d, p1, mediaSize, g);
        else if (d.type === 'rectangle') { this.rect(ctx, p1, p2); g.boxes = [{ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }]; }
        else if (d.type === 'fibCircle') g.circles = this.fibCircle(ctx, p1, p2);
        else if (d.type === 'volumeProfile') g.boxes = this.profile(ctx, d, p1, p2, y);
        else if (d.type === 'text') this.text(ctx, d, p1, g);
        else if (d.type === 'long' || d.type === 'short') this.position(ctx, d, p1, p2, y, g);
        else if (d.type === 'avwap') this.avwap(ctx, d, x, y, g);
        if (d.alert?.armed) this.bell(ctx, d.type === 'hline' ? { x: mediaSize.width - 90, y: p1.y } : p2);
        // Handles: dots normally, squares on the selected drawing.
        for (const h of g.handles) {
          ctx.fillStyle = COLORS[d.type];
          ctx.beginPath();
          if (selected) ctx.rect(h.x - 4, h.y - 4, 8, 8); else ctx.arc(h.x, h.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
          if (selected) { ctx.strokeStyle = '#03060c'; ctx.lineWidth = 1; ctx.stroke(); }
        }
        if (d !== this.preview && d.id != null) geoms.set(d.id, g);
      }
      ctx.restore();
    });
    this.geoms = geoms;
  }

  line(ctx, p1, p2) {
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  // From the first point through the second, on to the edge of the chart.
  ray(ctx, p1, p2, size) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const far = (size.width + size.height) * 2;
    const end = { x: p1.x + (dx / len) * far, y: p1.y + (dy / len) * far };
    this.line(ctx, p1, end);
    return [p1, end];
  }

  // Across the whole chart, its price on the right.
  hline(ctx, d, p, size, g) {
    this.line(ctx, { x: 0, y: p.y }, { x: size.width, y: p.y });
    const label = String(+d.points[0].price.toPrecision(7));
    const w = ctx.measureText(label).width + 8;
    ctx.fillRect(size.width - w - 2, p.y - 8, w, 16);
    ctx.fillStyle = '#03060c';
    ctx.fillText(label, size.width - w + 2, p.y + 3.5);
    g.hlines = [p.y];
  }

  rect(ctx, p1, p2) {
    ctx.globalAlpha *= 0.12;
    ctx.fillRect(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
    ctx.globalAlpha /= 0.12;
    ctx.strokeRect(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
  }

  // Circles round the first point; the 1 circle passes through the second.
  fibCircle(ctx, p1, p2) {
    const r = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    ctx.lineWidth -= 0.5;
    for (const level of FIB_CIRCLE_LEVELS) {
      ctx.beginPath();
      ctx.setLineDash(level === 1 ? [] : [4, 3]);
      ctx.arc(p1.x, p1.y, r * level, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(String(level), p1.x + r * level + 3, p1.y - 3); // on the right: the radii spread the labels out
    }
    ctx.setLineDash([]);
    return FIB_CIRCLE_LEVELS.map((level) => ({ x: p1.x, y: p1.y, r: r * level }));
  }

  // Fixed range volume profile: rows of buy (green) and sell (red) volume from
  // the range's left edge, the value area brighter, the POC as a yellow line.
  profile(ctx, d, p1, p2, y) {
    const left = Math.min(p1.x, p2.x);
    const width = Math.abs(p2.x - p1.x);
    if (!this.isLive()) {
      this.line(ctx, { x: left, y: p1.y }, { x: left + width, y: p1.y });
      ctx.fillText('Volume profile: needs real bars', left + 3, p1.y - 4);
      return [{ x1: p1.x, y1: p1.y - 6, x2: p2.x, y2: p1.y + 6 }];
    }
    const vp = volumeProfile(this.getVolumeBars?.() ?? [], d.points[0].time, d.points[1].time);
    if (!vp || width < 4) return [{ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }];
    const max = Math.max(...vp.rows.map((r) => r.buy + r.sell)) || 1;
    const top = y(vp.rows[vp.rows.length - 1].hi);
    const bottom = y(vp.rows[0].lo);
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * 0.06;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(left, top, width, bottom - top);
    ctx.globalAlpha = alpha;
    vp.rows.forEach((r, k) => {
      const y1 = y(r.hi);
      const y2 = y(r.lo);
      const h = Math.max(1, y2 - y1 - 1);
      const inVa = r.lo >= vp.val - 1e-12 && r.hi <= vp.vah + 1e-12;
      const a = inVa ? 0.55 : 0.25;
      const wBuy = (r.buy / max) * width * 0.7;
      const wSell = (r.sell / max) * width * 0.7;
      ctx.fillStyle = `${BUY}${a})`;
      ctx.fillRect(left, y1, wBuy, h);
      ctx.fillStyle = `${SELL}${a})`;
      ctx.fillRect(left + wBuy, y1, wSell, h);
      if (k === vp.poc) {
        const py = (y1 + y2) / 2;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(left, py);
        ctx.lineTo(left + width, py);
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.fillText(`POC · ${vp.bars} bars`, left + 3, py - 3);
      }
    });
    return [{ x1: left, y1: top, x2: left + width, y2: bottom }];
  }

  // A note on a dark tag, anchored at its top-left corner.
  text(ctx, d, p, g) {
    ctx.font = TEXT_FONT;
    const lines = (d.text || 'Note').split('\n').slice(0, 6);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
    const h = lines.length * 15 + 8;
    const ink = ctx.fillStyle;
    ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
    ctx.fillRect(p.x, p.y, w, h);
    ctx.strokeRect(p.x, p.y, w, h);
    ctx.fillStyle = ink;
    lines.forEach((l, k) => ctx.fillText(l, p.x + 6, p.y + 16 + k * 15));
    ctx.font = FONT;
    g.boxes = [{ x1: p.x, y1: p.y, x2: p.x + w, y2: p.y + h }];
  }

  // Long/short position: entry line, a green target zone and a red stop zone,
  // from the entry's bar to the stop click's (at least 120 px wide).
  position(ctx, d, p1, p2, y, g) {
    const lv = positionLevels(d);
    const ye = y(lv.entry);
    const ys = y(lv.stop);
    const yt = y(lv.target);
    if ([ye, ys, yt].some((v) => v == null)) return;
    const x1 = p1.x;
    const x2 = p2.x - p1.x >= 20 ? p2.x : p1.x + 120;
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * 0.16;
    ctx.fillStyle = '#2dd4a7';
    ctx.fillRect(x1, Math.min(ye, yt), x2 - x1, Math.abs(yt - ye));
    ctx.fillStyle = '#fb4b6a';
    ctx.fillRect(x1, Math.min(ye, ys), x2 - x1, Math.abs(ys - ye));
    ctx.globalAlpha = alpha;
    const lw = ctx.lineWidth;
    ctx.lineWidth = lw - 0.5;
    ctx.strokeStyle = '#2dd4a7';
    this.line(ctx, { x: x1, y: yt }, { x: x2, y: yt });
    ctx.strokeStyle = '#fb4b6a';
    this.line(ctx, { x: x1, y: ys }, { x: x2, y: ys });
    ctx.strokeStyle = '#e9effc';
    this.line(ctx, { x: x1, y: ye }, { x: x2, y: ye });
    ctx.lineWidth = lw;
    // Labels inside the target zone, next to the entry line.
    const lines = this.describePosition?.(d) ?? [];
    const up = yt < ye;
    ctx.fillStyle = '#e9effc';
    lines.forEach((l, k) => ctx.fillText(l, x1 + 4, up ? ye - 6 - (lines.length - 1 - k) * 12 : ye + 13 + k * 12));
    g.handles = [{ x: x1, y: ye, part: 'p0' }, { x: x2, y: ys, part: 'p1' }, { x: x2, y: yt, part: 'target' }];
    g.boxes = [{ x1, y1: Math.min(ys, yt), x2, y2: Math.max(ys, yt) }];
  }

  // Anchored VWAP: from the anchor bar to the last one.
  avwap(ctx, d, x, y, g) {
    g.segments = [];
    if (!this.isLive()) {
      const a = { x: x(d.points[0].time), y: y(d.points[0].price) };
      ctx.fillText('AVWAP: needs real bars', a.x + 6, a.y - 6);
      return;
    }
    const line = anchoredVwap(this.getVolumeBars?.() ?? [], d.points[0].time);
    const pts = line.map((v) => ({ x: x(v.time), y: y(v.value) })).filter((p) => p.x != null && p.y != null);
    if (pts.length < 2) return;
    ctx.beginPath();
    pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    for (let k = 1; k < pts.length; k++) g.segments.push([pts[k - 1], pts[k]]);
    const last = pts[pts.length - 1];
    ctx.fillText('AVWAP', last.x + 4, last.y - 4);
  }

  // A small amber badge: this line's alert is armed.
  bell(ctx, p) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = ALERT;
    ctx.beginPath();
    ctx.arc(p.x + 10, p.y - 10, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#03060c';
    ctx.font = "bold 9px 'Inter', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText('!', p.x + 10, p.y - 6.5);
    ctx.restore();
  }

  // Footprint: per candle, sell (left, red) and buy (right, green) volume per
  // price row, numbers when there is room, and the delta under the candle.
  // Imbalance rows (one side 3x the other) get an amber outline or tick.
  drawFootprint(ctx, data, ts, y) {
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const spacing = ts.options().barSpacing;
    const from = Math.max(0, Math.floor(range.from));
    const to = Math.min(data.length - 1, Math.ceil(range.to));
    for (let i = from; i <= to; i++) {
      const fp = this.footprint.get(data[i].time);
      const cx = ts.logicalToCoordinate(i);
      if (!fp || cx == null) continue;
      const half = (spacing * 0.86) / 2;
      if (spacing >= 12) {
        const rowMax = Math.max(...fp.rows.map((r) => Math.max(r.buy, r.sell))) || 1;
        for (const r of fp.rows) {
          const y1 = y(r.hi);
          const y2 = y(r.lo);
          if (y1 == null || y2 == null) continue;
          const h = Math.max(1, y2 - y1 - 1);
          if (spacing >= 64 && h >= 11) {
            ctx.fillStyle = r.buy >= r.sell ? `${BUY}${0.12 + 0.4 * (r.buy / rowMax)})` : `${SELL}${0.12 + 0.4 * (r.sell / rowMax)})`;
            ctx.fillRect(cx - half, y1, half * 2, h);
            if (r.imb) {
              ctx.strokeStyle = ALERT;
              ctx.lineWidth = 1.5;
              ctx.strokeRect(r.imb === 'buy' ? cx : cx - half, y1, half, h);
            }
            ctx.fillStyle = '#e9effc';
            ctx.textAlign = 'right';
            ctx.fillText(compactVolume(r.sell), cx - 2, y1 + h / 2 + 3.5);
            ctx.textAlign = 'left';
            ctx.fillText(compactVolume(r.buy), cx + 2, y1 + h / 2 + 3.5);
          } else {
            const w = Math.min(half, 40); // rows stay a histogram, not a wall, at mid zoom
            ctx.fillStyle = `${SELL}0.55)`;
            ctx.fillRect(cx - (r.sell / rowMax) * w, y1, (r.sell / rowMax) * w, h);
            ctx.fillStyle = `${BUY}0.55)`;
            ctx.fillRect(cx, y1, (r.buy / rowMax) * w, h);
            if (r.imb) {
              // A tick at the outer end of the dominant side.
              const len = ((r.imb === 'buy' ? r.buy : r.sell) / rowMax) * w;
              ctx.fillStyle = ALERT;
              ctx.fillRect(r.imb === 'buy' ? cx + len : cx - len - 2, y1, 2, h);
            }
          }
        }
      }
      if (spacing >= 22) {
        const below = y(fp.rows[0].lo);
        if (below == null) continue;
        ctx.textAlign = 'center';
        ctx.fillStyle = fp.delta >= 0 ? '#2dd4a7' : '#fb4b6a';
        ctx.fillText(`${fp.delta >= 0 ? '+' : ''}${compactVolume(fp.delta)}`, cx, below + 13);
      }
    }
    ctx.textAlign = 'left';
  }
}
