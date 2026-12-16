// ── Chart drawing layer ──────────────────────────────────────────────────────
// A lightweight-charts series primitive: the library calls draw() on every
// repaint (scroll, zoom, price-scale drag, new bar), so drawings never drift
// from the bars they are anchored to. Math lives in utils/drawings.js. Each
// pass also records every drawing's on-screen shape (geoms), which the chart
// hit-tests to select and drag a drawing.

import {
  FIB_CIRCLE_LEVELS, FIB_LEVELS, anchoredVwap, compactVolume, cleanVp, fibPrice, highVolumeNodes, hitTest, mergeRows, positionLevels, timeToLogical, volumeProfile,
} from '../utils/drawings';

// Anchored VWAP bands, in standard deviations: ±1 filled, ±2 dashed (the
// bands TradingView's Anchored VWAP draws by default).
const AVWAP_BANDS = [1, 2];
const DASHES = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };

const COLORS = {
  trendline: '#22d3ee',
  ray: '#a78bfa',
  hline: '#38bdf8',
  rectangle: '#22d3ee',
  fibCircle: '#fbbf24',
  fib: '#f59e0b',
  volumeProfile: '#94a3b8',
  text: '#e9effc',
  long: '#2dd4a7',
  short: '#fb4b6a',
  avwap: '#f472b6',
};
// Inks per chart theme (Settings / the chart's sun-moon button).
const THEMES = {
  dark: {
    colors: COLORS, ink: '#e9effc', muted: '#8291ab', tag: 'rgba(9, 14, 26, 0.92)', cell: '#0b1220',
    grid: 'rgba(148, 163, 184, 0.28)', poc: '#e9effc', edge: '#03060c', buyImb: '#60a5fa', va: '#a78bfa', hvn: '#22d3ee',
  },
  light: {
    colors: {
      ...COLORS, trendline: '#0891b2', ray: '#7c3aed', hline: '#0284c7', rectangle: '#0891b2',
      fibCircle: '#d97706', fib: '#b45309', volumeProfile: '#64748b', text: '#0f172a', avwap: '#db2777',
    },
    ink: '#0f172a', muted: '#475569', tag: 'rgba(255, 255, 255, 0.95)', cell: '#ffffff',
    grid: 'rgba(15, 23, 42, 0.22)', poc: '#111827', edge: '#ffffff', buyImb: '#2563eb', va: '#6d28d9', hvn: '#0e7490',
  },
};
// Footprint numbers: the least row height and cell width that fit them.
const ROW_PX = 13;
const CELL_MIN = 22;
const BUY = 'rgba(45, 212, 167, ';
const SELL = 'rgba(251, 75, 106, ';
const ALERT = '#fbbf24';
const FONT = "10px 'JetBrains Mono', monospace";
const BOLD = "bold 10px 'JetBrains Mono', monospace";
const TEXT_FONT = "12px 'Inter', system-ui, sans-serif";

// A tool's own colour in a theme (#rrggbb), for the colour picker.
export const toolColor = (type, theme) => (THEMES[theme] ?? THEMES.dark).colors[type] ?? '#22d3ee';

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
    this.selectedIds = new Set(); // further selected drawings (Shift+click)
    this.footprint = null; // Map(candle time -> footprintCandle result)
    this.fpZones = []; // stacked imbalances (utils/overlays.js), drawn with the footprint
    this.fpDivergences = []; // delta divergences, likewise
    this.theme = 'dark';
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

  get pal() { return THEMES[this.theme] ?? THEMES.dark; }

  // Each anchored VWAP's current value on the price axis, as TradingView shows it.
  priceAxisViews() {
    if (!this.series || !this.isLive()) return [];
    const series = this.series;
    const bars = this.getVolumeBars?.() ?? [];
    const color = this.pal.colors.avwap;
    return this.drawings.filter((d) => d.type === 'avwap' && !d.hidden).map((d) => {
      const last = anchoredVwap(bars, d.points[0].time).at(-1);
      if (!last) return null;
      return {
        coordinate: () => series.priceToCoordinate(last.value) ?? -100,
        text: () => series.priceFormatter().format(last.value),
        textColor: () => '#ffffff',
        backColor: () => color,
        visible: () => true,
        tickVisible: () => true,
      };
    }).filter(Boolean);
  }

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
      if (this.footprint) this.drawFootprint(ctx, data, ts, y, mediaSize);
      for (const d of this.preview ? [...this.drawings, this.preview] : this.drawings) {
        if (d.hidden) continue; // not drawn, so not in geoms: cannot be clicked either
        const pts = d.points.map((p) => ({ x: x(p.time), y: y(p.price) }));
        if (pts.some((p) => p.x == null || p.y == null || !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
        const [p1, p2 = p1] = pts;
        const selected = d.id != null && (d.id === this.selectedId || this.selectedIds.has(d.id));
        const g = { handles: pts.map((p, k) => ({ ...p, part: `p${k}` })) };
        ctx.globalAlpha = d === this.preview ? 0.6 : 1;
        const color = d.color ?? this.pal.colors[d.type];
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = (d.width ?? 1.5) + (selected ? 1 : 0);
        ctx.setLineDash(DASHES[d.dash] ?? []);
        if (d.type === 'trendline') { this.line(ctx, p1, p2); g.segments = [[p1, p2]]; }
        else if (d.type === 'ray') g.segments = [this.ray(ctx, p1, p2, mediaSize)];
        else if (d.type === 'hline') this.hline(ctx, d, p1, mediaSize, g);
        else if (d.type === 'rectangle') { this.rect(ctx, p1, p2); g.boxes = [{ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }]; }
        else if (d.type === 'fibCircle') g.circles = this.fibCircle(ctx, d, p1, p2);
        else if (d.type === 'fib') this.fib(ctx, d, p1, p2, y, mediaSize, g);
        else if (d.type === 'volumeProfile') g.boxes = this.profile(ctx, d, p1, p2, y);
        else if (d.type === 'text') this.text(ctx, d, p1, g);
        else if (d.type === 'long' || d.type === 'short') this.position(ctx, d, p1, p2, y, g);
        else if (d.type === 'avwap') this.avwap(ctx, d, x, y, g);
        if (d.alert?.armed) this.bell(ctx, d.type === 'hline' ? { x: mediaSize.width - 90, y: p1.y } : p2);
        // Handles: dots normally, squares on the selected drawing.
        ctx.setLineDash([]);
        for (const h of g.handles) {
          ctx.fillStyle = color;
          ctx.beginPath();
          if (selected) ctx.rect(h.x - 4, h.y - 4, 8, 8); else ctx.arc(h.x, h.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
          if (selected) { ctx.strokeStyle = this.pal.edge; ctx.lineWidth = 1; ctx.stroke(); }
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
    ctx.fillStyle = '#03060c'; // dark on the line's colour, in either theme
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
  fibCircle(ctx, d, p1, p2) {
    const r = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const levels = d.levels ?? FIB_CIRCLE_LEVELS;
    ctx.lineWidth -= 0.5;
    for (const level of levels) {
      ctx.beginPath();
      ctx.setLineDash(level === 1 ? [] : [4, 3]);
      ctx.arc(p1.x, p1.y, r * level, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(String(level), p1.x + r * level + 3, p1.y - 3); // on the right: the radii spread the labels out
    }
    ctx.setLineDash([]);
    return levels.map((level) => ({ x: p1.x, y: p1.y, r: r * level }));
  }

  // Fib retracement: a line per level between the two points' bars, 1 at the
  // first point and 0 at the second, each labelled with its level and price;
  // the zones between levels lightly shaded.
  fib(ctx, d, p1, p2, y, size, g) {
    const levels = d.levels ?? FIB_LEVELS;
    const left = Math.min(p1.x, p2.x);
    const right = Math.max(p1.x, p2.x, left + 40);
    const ys = levels.map((l) => ({ l, y: y(fibPrice(d, l)) })).filter((v) => v.y != null);
    if (!ys.length) return;
    const fmt = this.series?.priceFormatter();
    const alpha = ctx.globalAlpha;
    for (let k = 1; k < ys.length; k++) {
      ctx.globalAlpha = alpha * (k % 2 ? 0.07 : 0.12);
      ctx.fillRect(left, Math.min(ys[k - 1].y, ys[k].y), right - left, Math.abs(ys[k].y - ys[k - 1].y));
    }
    ctx.globalAlpha = alpha;
    ctx.lineWidth = Math.max(1, ctx.lineWidth - 0.5);
    g.segments = [];
    for (const { l, y: ly } of ys) {
      ctx.setLineDash(l === 0 || l === 1 ? [] : [5, 3]);
      this.line(ctx, { x: left, y: ly }, { x: right, y: ly });
      g.segments.push([{ x: left, y: ly }, { x: right, y: ly }]);
      ctx.fillText(`${l} (${fmt ? fmt.format(fibPrice(d, l)) : fibPrice(d, l).toFixed(2)})`, left + 4, ly - 3);
    }
    ctx.setLineDash([]);
    // The trend line from the first point to the second, as TradingView draws it.
    ctx.globalAlpha = alpha * 0.5;
    this.line(ctx, p1, p2);
    ctx.globalAlpha = alpha;
    g.segments.push([p1, p2]);
  }

  // Fixed range volume profile: rows of buy (green) and sell (red) volume from
  // the range's left edge, the value area brighter, the POC as a yellow line,
  // and the levels picked in the edit bar (value area high and low, HVNs).
  profile(ctx, d, p1, p2, y) {
    const left = Math.min(p1.x, p2.x);
    const width = Math.abs(p2.x - p1.x);
    if (!this.isLive()) {
      this.line(ctx, { x: left, y: p1.y }, { x: left + width, y: p1.y });
      ctx.fillText('Volume profile: needs real bars', left + 3, p1.y - 4);
      return [{ x1: p1.x, y1: p1.y - 6, x2: p2.x, y2: p1.y + 6 }];
    }
    const bars = this.getVolumeBars?.() ?? [];
    const mark = cleanVp(d.vp);
    const vp = volumeProfile(bars, d.points[0].time, d.points[1].time, 24, mark.va / 100);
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
    const fmt = this.series.priceFormatter();
    const level = (price, name, color, below = false) => {
      const ly = y(price);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(left, ly);
      ctx.lineTo(left + width, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      const label = `${name} ${fmt.format(price)}`;
      ctx.fillStyle = this.pal.tag;
      ctx.fillRect(left + width + 2, ly - (below ? 1 : 12), ctx.measureText(label).width + 8, 13);
      ctx.fillStyle = color;
      ctx.fillText(label, left + width + 6, ly + (below ? 9 : -2));
    };
    if (mark.vah) level(vp.vah, 'VAH', this.pal.va);
    if (mark.val) level(vp.val, 'VAL', this.pal.va, true);
    if (mark.hvn) {
      const times = d.points.map((p) => p.time).sort((a, b) => a - b);
      for (const n of highVolumeNodes(bars, ...times)) level(n.price, 'HVN', this.pal.hvn);
    }
    return [{ x1: left, y1: top, x2: left + width, y2: bottom }];
  }

  // A note on a dark tag, anchored at its top-left corner.
  text(ctx, d, p, g) {
    ctx.font = TEXT_FONT;
    const lines = (d.text || 'Note').split('\n').slice(0, 6);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
    const h = lines.length * 15 + 8;
    const ink = ctx.fillStyle;
    ctx.fillStyle = this.pal.tag;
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
    ctx.strokeStyle = this.pal.ink;
    this.line(ctx, { x: x1, y: ye }, { x: x2, y: ye });
    ctx.lineWidth = lw;
    // Labels inside the target zone, next to the entry line.
    const lines = this.describePosition?.(d) ?? [];
    const up = yt < ye;
    ctx.fillStyle = this.pal.ink;
    lines.forEach((l, k) => ctx.fillText(l, x1 + 4, up ? ye - 6 - (lines.length - 1 - k) * 12 : ye + 13 + k * 12));
    g.handles = [{ x: x1, y: ye, part: 'p0' }, { x: x2, y: ys, part: 'p1' }, { x: x2, y: yt, part: 'target' }];
    g.boxes = [{ x1, y1: Math.min(ys, yt), x2, y2: Math.max(ys, yt) }];
  }

  // Anchored VWAP, as on TradingView: the volume-weighted average price from
  // the anchor bar to the latest, with ±1σ (filled) and ±2σ (dashed) bands.
  // The handle sits where the line starts; the value is on the price axis.
  avwap(ctx, d, x, y, g) {
    g.segments = [];
    if (!this.isLive()) {
      const a = { x: x(d.points[0].time), y: y(d.points[0].price) };
      ctx.fillText('AVWAP: needs real bars (connect the TradingView bridge)', a.x + 6, a.y - 6);
      return;
    }
    const line = anchoredVwap(this.getVolumeBars?.() ?? [], d.points[0].time);
    const pts = line.map((v) => ({
      x: x(v.time), y: y(v.value),
      bands: AVWAP_BANDS.map((k) => [y(v.value + k * v.sd), y(v.value - k * v.sd)]),
    })).filter((p) => p.x != null && p.y != null && p.bands.every(([u, l]) => u != null && l != null));
    if (!pts.length) return;
    const path = (get) => { ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, get(p)) : ctx.moveTo(p.x, get(p)))); };
    const alpha = ctx.globalAlpha;
    // ±1σ: a filled band.
    ctx.beginPath();
    pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.bands[0][0]) : ctx.moveTo(p.x, p.bands[0][0])));
    for (let k = pts.length - 1; k >= 0; k--) ctx.lineTo(pts[k].x, pts[k].bands[0][1]);
    ctx.closePath();
    ctx.globalAlpha = alpha * 0.1;
    ctx.fill();
    // Band edges: ±1σ thin, ±2σ dashed.
    const lw = ctx.lineWidth;
    ctx.lineWidth = 1;
    AVWAP_BANDS.forEach((_, b) => {
      ctx.globalAlpha = alpha * (b ? 0.5 : 0.65);
      ctx.setLineDash(b ? [4, 4] : []);
      for (const side of [0, 1]) { path((p) => p.bands[b][side]); ctx.stroke(); }
    });
    ctx.setLineDash([]);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lw + 0.5;
    path((p) => p.y);
    ctx.stroke();
    ctx.lineWidth = lw;
    for (let k = 1; k < pts.length; k++) g.segments.push([pts[k - 1], pts[k]]);
    g.handles = [{ x: pts[0].x, y: pts[0].y, part: 'p0' }];
    const last = pts[pts.length - 1];
    ctx.textAlign = 'right'; // left of the last bar, never cut off at the edge
    ctx.fillText('AVWAP', last.x - 6, last.y - 6);
    ctx.textAlign = 'left';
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

  // Footprint, like an exchange footprint chart. Zoomed in: per candle a grid
  // of price rows, sell (left) and buy (right) volume in each, shaded by the
  // row's volume; the busiest row boxed; imbalance numbers bold (red: sellers
  // 3x, blue: buyers 3x); the candle's body as a thin bar beside the cells; a
  // boxed delta under it; and a statistics table along the bottom. Zoomed out:
  // a two-sided histogram per candle and the delta.
  drawFootprint(ctx, data, ts, y, size) {
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const spacing = ts.options().barSpacing;
    const from = Math.max(0, Math.floor(range.from));
    const to = Math.min(data.length - 1, Math.ceil(range.to));
    const half = Math.min((spacing * 0.9) / 2, 80); // cells stay compact when zoomed far in
    const cellW = half - 3;
    // Numbers need a row about 13 px tall: zoomed out, neighbouring rows are
    // drawn added together (2, 3, ... at a time) instead of hiding the numbers.
    const table = [];
    const tx = (time) => ts.logicalToCoordinate(timeToLogical(data, time));
    // Stacked imbalances first, so the opaque cells cover them inside the candle
    // and they run out to the right until price came back.
    for (const z of this.fpZones) {
      const [x1, y1, y2] = [tx(z.from), y(z.hi), y(z.lo)];
      const x2 = z.until != null ? tx(z.until) : size.width;
      if ([x1, x2, y1, y2].some((v) => v == null) || x2 < 0) continue;
      ctx.fillStyle = z.side === 'buy' ? this.pal.buyImb : '#fb4b6a';
      ctx.globalAlpha = z.until != null ? 0.1 : 0.2;
      ctx.fillRect(x1, y1, x2 - x1, Math.max(1, y2 - y1));
      ctx.globalAlpha = 1;
    }
    for (let i = from; i <= to; i++) {
      const fp = this.footprint.get(data[i].time);
      const cx = ts.logicalToCoordinate(i);
      if (cx == null) continue;
      // The candle series is hidden under the footprint: this layer draws every candle.
      if (!fp) { this.candle(ctx, data[i], cx, Math.max(1, Math.min(spacing * 0.7, 14)), y); continue; }
      const rowH = Math.abs(y(fp.rows[0].lo) - y(fp.rows[0].hi));
      const shown = mergeRows(fp, Math.max(1, Math.ceil(ROW_PX / Math.max(rowH, 0.01))));
      if (cellW >= CELL_MIN && Math.abs(y(shown.rows[0].lo) - y(shown.rows[0].hi)) >= ROW_PX - 1) {
        this.footprintCells(ctx, data[i], shown, cx, half, y);
        table.push({ cx, fp });
      } else if (spacing >= 12) {
        this.footprintBars(ctx, shown, cx, half, y);
        this.candle(ctx, data[i], cx, 3, y);
      } else {
        this.candle(ctx, data[i], cx, Math.max(1, Math.min(spacing * 0.7, 14)), y);
      }
      if (spacing >= 22 && cellW < CELL_MIN) {
        const below = y(fp.rows[0].lo);
        if (below == null) continue;
        ctx.textAlign = 'center';
        ctx.fillStyle = fp.delta >= 0 ? '#2dd4a7' : '#fb4b6a';
        ctx.fillText(`${fp.delta >= 0 ? '+' : ''}${compactVolume(fp.delta)}`, cx, below + 13);
      }
    }
    ctx.textAlign = 'left';
    // Delta divergence: a new high that sellers won (red, above) or a new low
    // that buyers won (green, below).
    ctx.textAlign = 'center';
    for (const dv of this.fpDivergences) {
      const [dx, dy] = [tx(dv.time), y(dv.price)];
      if (dx == null || dy == null) continue;
      const bear = dv.side === 'bear';
      const yy = bear ? dy - 8 : dy + 8;
      ctx.fillStyle = bear ? '#fb4b6a' : '#2dd4a7';
      ctx.beginPath();
      ctx.moveTo(dx - 4, yy + (bear ? -4 : 4));
      ctx.lineTo(dx + 4, yy + (bear ? -4 : 4));
      ctx.lineTo(dx, yy + (bear ? 2 : -2));
      ctx.closePath();
      ctx.fill();
      ctx.fillText('Δ÷', dx, bear ? yy - 7 : yy + 15);
    }
    ctx.textAlign = 'left';
    if (table.length) this.footprintTable(ctx, table, half, size);
  }

  footprintCells(ctx, bar, fp, cx, half, y) {
    const left = cx - half;
    const x0 = left + 6; // the body bar sits in the first 6 px
    const cellW = (cx + half - x0) / 2;
    const maxTotal = Math.max(...fp.rows.map((r) => r.buy + r.sell)) || 1;
    ctx.lineWidth = 1;
    fp.rows.forEach((r, k) => {
      const y1 = y(r.hi);
      const y2 = y(r.lo);
      if (y1 == null || y2 == null) return;
      const h = y2 - y1;
      ctx.fillStyle = this.pal.cell; // opaque: nothing under the grid shows through
      ctx.fillRect(x0, y1, cellW * 2, h);
      ctx.fillStyle = `rgba(196, 150, 110, ${0.08 + 0.42 * ((r.buy + r.sell) / maxTotal)})`;
      ctx.fillRect(x0, y1, cellW * 2, h);
      ctx.strokeStyle = this.pal.grid;
      ctx.strokeRect(x0 + 0.5, y1 + 0.5, cellW - 1, h - 1);
      ctx.strokeRect(x0 + cellW + 0.5, y1 + 0.5, cellW - 1, h - 1);
      if (k === fp.poc) {
        ctx.strokeStyle = this.pal.poc;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x0 + 0.75, y1 + 0.75, cellW * 2 - 1.5, h - 1.5);
        ctx.lineWidth = 1;
      }
      const mid = y1 + h / 2 + 3.5;
      ctx.textAlign = 'center';
      ctx.font = r.imb === 'sell' ? BOLD : FONT;
      ctx.fillStyle = r.imb === 'sell' ? '#fb4b6a' : this.pal.ink;
      ctx.fillText(compactVolume(r.sell), x0 + cellW / 2, mid);
      ctx.font = r.imb === 'buy' ? BOLD : FONT;
      ctx.fillStyle = r.imb === 'buy' ? this.pal.buyImb : this.pal.ink;
      ctx.fillText(compactVolume(r.buy), x0 + cellW * 1.5, mid);
    });
    ctx.font = FONT;
    // The candle: wick and a thin open-close body beside the cells.
    const up = bar.close >= bar.open;
    const color = up ? '#2dd4a7' : '#fb4b6a';
    const [yh, yl, yo, yc] = [y(bar.high), y(bar.low), y(bar.open), y(bar.close)];
    if ([yh, yl, yo, yc].some((v) => v == null)) return;
    ctx.fillStyle = color;
    ctx.fillRect(left + 2, yh, 1, yl - yh);
    ctx.fillRect(left, Math.min(yo, yc), 5, Math.max(1, Math.abs(yc - yo)));
    // Delta in a box under the column.
    const label = `D ${fp.delta >= 0 ? '' : '-'}${compactVolume(Math.abs(fp.delta))}`;
    const by = y(fp.rows[0].lo) + 6;
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = this.pal.tag;
    ctx.fillRect(cx - w / 2, by, w, 15);
    ctx.strokeStyle = fp.delta >= 0 ? 'rgba(45, 212, 167, 0.7)' : 'rgba(251, 75, 106, 0.7)';
    ctx.strokeRect(cx - w / 2 + 0.5, by + 0.5, w - 1, 14);
    ctx.fillStyle = fp.delta >= 0 ? '#2dd4a7' : '#fb4b6a';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, by + 11);
    ctx.textAlign = 'left';
  }

  // A plain candle, `w` px wide, centred on cx.
  candle(ctx, bar, cx, w, y) {
    const [yh, yl, yo, yc] = [y(bar.high), y(bar.low), y(bar.open), y(bar.close)];
    if ([yh, yl, yo, yc].some((v) => v == null)) return;
    ctx.fillStyle = bar.close >= bar.open ? '#2dd4a7' : '#fb4b6a';
    ctx.fillRect(Math.round(cx) - 0.5, yh, 1, yl - yh);
    ctx.fillRect(cx - w / 2, Math.min(yo, yc), w, Math.max(1, Math.abs(yc - yo)));
  }

  // Zoomed out: sell to the left, buy to the right, an amber tick on imbalances.
  footprintBars(ctx, fp, cx, half, y) {
    const rowMax = Math.max(...fp.rows.map((r) => Math.max(r.buy, r.sell))) || 1;
    const w = Math.min(half, 40); // rows stay a histogram, not a wall, at mid zoom
    for (const r of fp.rows) {
      const y1 = y(r.hi);
      const y2 = y(r.lo);
      if (y1 == null || y2 == null) continue;
      const h = Math.max(1, y2 - y1 - 1);
      ctx.fillStyle = `${SELL}0.55)`;
      ctx.fillRect(cx - (r.sell / rowMax) * w, y1, (r.sell / rowMax) * w, h);
      ctx.fillStyle = `${BUY}0.55)`;
      ctx.fillRect(cx, y1, (r.buy / rowMax) * w, h);
      if (r.imb) {
        const len = ((r.imb === 'buy' ? r.buy : r.sell) / rowMax) * w;
        ctx.fillStyle = ALERT;
        ctx.fillRect(r.imb === 'buy' ? cx + len : cx - len - 2, y1, 2, h);
      }
    }
  }

  // Statistics per candle along the bottom of the chart, labels on the left.
  footprintTable(ctx, cols, half, size) {
    const rows = [
      ['Delta', (fp) => fp.delta, 'sign'],
      ['Max Δ', (fp) => fp.maxDelta, 'sign'],
      ['Min Δ', (fp) => fp.minDelta, 'sign'],
      ['Volume', (fp) => fp.volume, 'volume'],
      ['Δ %', (fp) => (fp.volume ? (fp.delta / fp.volume) * 100 : 0), 'pct'],
    ];
    const rh = 16;
    const top = size.height - rows.length * rh - 2;
    ctx.textAlign = 'center';
    for (const { cx, fp } of cols) {
      rows.forEach(([, get, kind], k) => {
        const v = get(fp);
        const yy = top + k * rh;
        ctx.fillStyle = kind === 'volume' ? 'rgba(34, 211, 238, 0.16)'
          : v >= 0 ? 'rgba(45, 212, 167, 0.2)' : 'rgba(251, 75, 106, 0.2)';
        ctx.fillRect(cx - half, yy, half * 2, rh - 1);
        ctx.fillStyle = this.pal.ink;
        ctx.fillText(kind === 'pct' ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}%` : compactVolume(v), cx, yy + 11.5);
      });
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = this.pal.tag;
    ctx.fillRect(0, top, 52, rows.length * rh);
    ctx.fillStyle = this.pal.muted;
    rows.forEach(([label], k) => ctx.fillText(label, 5, top + k * rh + 11.5));
  }
}
