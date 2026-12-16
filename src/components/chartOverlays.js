// ── Chart overlay layer ──────────────────────────────────────────────────────
// A second series primitive under the drawings: session and kill-zone boxes,
// fair value gaps, previous day/week levels, high volume nodes, the order
// book's biggest resting orders, your trades' entry, stop, target and exit, and
// high-impact news times. Read-only: nothing here is hit-tested
// or dragged. The PriceChart works out what to show (utils/overlays.js) and
// hands it over with set(); draw() only paints it.

import { timeToLogical } from '../utils/drawings';

const FONT = "10px 'JetBrains Mono', monospace";
// Per chart theme: on the white chart the amber, grey and violet labels take
// darker steps, or they would not read against white.
const INK = {
  dark: {
    ink: '#e9effc', muted: '#8291ab', tag: 'rgba(9, 14, 26, 0.88)', news: '#fbbf24', hvn: '#22d3ee',
    levels: { PDH: '#f59e0b', PDL: '#f59e0b', PDC: '#94a3b8', PWH: '#a78bfa', PWL: '#a78bfa' },
  },
  light: {
    ink: '#0f172a', muted: '#475569', tag: 'rgba(255, 255, 255, 0.92)', news: '#b45309', hvn: '#0e7490',
    levels: { PDH: '#b45309', PDL: '#b45309', PDC: '#475569', PWH: '#6d28d9', PWL: '#6d28d9' },
  },
};
const GREEN = '#2dd4a7';
const RED = '#fb4b6a';

export class OverlayPrimitive {
  constructor() {
    this.sessions = [];
    this.fvgs = [];
    this.levels = [];
    this.hvns = []; // utils/drawings.js highVolumeNodes
    this.walls = []; // biggest orders waiting or sizes quoted (utils/depth.js)
    this.trades = [];
    this.news = [];
    this.theme = 'dark';
    const view = (zOrder, fn) => ({ zOrder: () => zOrder, renderer: () => ({ draw: (target) => this.paint(target, fn) }) });
    this.views = [view('bottom', (c) => this.drawBoxes(c)), view('normal', (c) => this.drawLines(c))];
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

  get pal() { return INK[this.theme] ?? INK.dark; }

  // Shared set-up: coordinate helpers in media pixels, then the layer itself.
  paint(target, fn) {
    if (!this.chart || !this.series) return;
    const data = this.series.data();
    if (data.length < 2) return;
    const ts = this.chart.timeScale();
    const x = (time) => {
      const v = ts.logicalToCoordinate(timeToLogical(data, time));
      return v == null || !Number.isFinite(v) ? null : v;
    };
    const y = (price) => {
      const v = this.series.priceToCoordinate(price);
      return v == null || !Number.isFinite(v) ? null : v;
    };
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      ctx.font = FONT;
      fn({ ctx, x, y, size: mediaSize, fmt: this.series.priceFormatter() });
      ctx.restore();
    });
  }

  // Under the candles: session and kill-zone boxes, fair value gaps.
  drawBoxes({ ctx, x, y, size }) {
    for (const b of this.sessions) {
      const [x1, x2, y1, y2] = [x(b.from), x(b.to), y(b.high), y(b.low)];
      if ([x1, x2, y1, y2].includes(null) || x2 < 0 || x1 > size.width) continue;
      ctx.fillStyle = b.color;
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = b.kind === 'session' ? 0.07 : 0.05;
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.setLineDash(b.kind === 'session' ? [] : [4, 3]);
      ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, y2 - y1 - 1);
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.9;
      // Session names above the box, kill zones below it (a row each, as they
      // nest), so they never overprint; none for a box that starts off-screen.
      if (x1 >= 0) ctx.fillText(b.name, x1 + 3, b.kind === 'session' ? y1 - 4 : y2 + 11 + (b.row ?? 0) * 11);
    }
    ctx.globalAlpha = 1;
    for (const n of this.hvns) {
      const [y1, y2] = [y(n.hi), y(n.lo)];
      if (y1 == null || y2 == null) continue;
      ctx.fillStyle = this.pal.hvn;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(0, y1, size.width, Math.max(2, y2 - y1));
    }
    ctx.globalAlpha = 1;
    for (const g of this.fvgs) {
      const [x1, y1, y2] = [x(g.from), y(g.hi), y(g.lo)];
      const x2 = g.filledAt != null ? x(g.filledAt) : size.width;
      if ([x1, x2, y1, y2].includes(null) || x2 < 0) continue;
      const color = g.side === 'bull' ? GREEN : RED;
      ctx.fillStyle = color;
      ctx.globalAlpha = g.filledAt != null ? 0.07 : 0.15;
      ctx.fillRect(x1, y1, x2 - x1, Math.max(1, y2 - y1));
      ctx.globalAlpha = g.filledAt != null ? 0.45 : 0.85;
      if (y2 - y1 >= 9) ctx.fillText('FVG', x1 + 3, y1 + 9);
    }
    ctx.globalAlpha = 1;
  }

  // Over the candles: levels, trades, news.
  drawLines({ ctx, x, y, size, fmt }) {
    const pal = this.pal;
    ctx.lineWidth = 1;
    // Previous day / week levels across the chart, named at the right.
    ctx.textAlign = 'right';
    // Labels at least 11 px apart, top to bottom, so close levels stay readable.
    const placed = this.levels.map((l) => ({ l, ly: y(l.price) })).filter((p) => p.ly != null).sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < placed.length; i++) placed[i].ty = Math.max(placed[i].ly, (placed[i - 1].ty ?? placed[i - 1].ly) + 11);
    for (const { l, ly, ty = ly } of placed) {
      const color = pal.levels[l.label] ?? pal.muted;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(size.width, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.fillText(`${l.label} ${fmt.format(l.price)}`, size.width - 6, ty - 3);
    }
    ctx.textAlign = 'left';
    // High volume nodes, named at the left; the first is the busiest (the POC).
    const hline = (ly, color, dash, alpha) => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(size.width, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };
    const tag = (lx, ly, label, color, back = pal.tag) => {
      ctx.fillStyle = back;
      ctx.fillRect(lx, ly - 7, ctx.measureText(label).width + 8, 14);
      ctx.fillStyle = color;
      ctx.fillText(label, lx + 4, ly + 3);
    };
    this.hvns.forEach((n, k) => {
      const ly = y(n.price);
      if (ly == null) return;
      hline(ly, pal.hvn, [], k ? 0.5 : 0.85);
      tag(6, ly - 8, `${k ? 'HVN' : 'HVN · POC'} ${fmt.format(n.price)}`, pal.hvn);
    });
    // Sellers (red) above the price, buyers (green) below it: thicker for bigger.
    const most = Math.max(...this.walls.map((w) => w.size), 0);
    let labelY = -Infinity; // labels 15 px apart, top to bottom, drawn over every line
    const labels = [];
    for (const w of [...this.walls].sort((p, q) => q.price - p.price)) {
      const ly = y(w.price);
      if (ly == null) continue;
      const color = w.side === 'buy' ? GREEN : RED;
      ctx.lineWidth = 1 + 2 * (w.size / most);
      hline(ly, color, [8, 4], 0.7);
      ctx.lineWidth = 1;
      labelY = Math.max(ly, labelY + 15);
      labels.push([labelY, `${w.label} at ${fmt.format(w.price)}`, color]);
    }
    for (const [ly, label, color] of labels) tag(size.width * 0.38, ly, label, '#06121f', color);
    // Trades: stop and target from entry to exit (or now), and a line from the
    // fill to the exit, green for a win and red for a loss.
    for (const t of this.trades) {
      const x1 = x(t.from);
      const x2 = t.to != null ? x(t.to) : size.width;
      const ye = y(t.entry);
      if (x1 == null || x2 == null || ye == null || x2 < 0) continue;
      const seg = (price, color, dash) => {
        const yy = price != null ? y(price) : null;
        if (yy == null) return;
        ctx.strokeStyle = color;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(x1, yy);
        ctx.lineTo(Math.max(x2, x1 + 6), yy);
        ctx.stroke();
      };
      ctx.globalAlpha = t.open ? 0.95 : 0.6;
      seg(t.sl, RED, [3, 3]);
      seg(t.tp, GREEN, [3, 3]);
      seg(t.entry, '#38bdf8', []);
      if (t.exit != null) {
        const yx = y(t.exit);
        if (yx != null) {
          ctx.strokeStyle = t.pnl > 0 ? GREEN : RED;
          ctx.setLineDash([1.5, 2.5]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x1, ye);
          ctx.lineTo(x2, yx);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      if (t.open) {
        const label = `${t.side} open`;
        const w = ctx.measureText(label).width + 8;
        ctx.fillStyle = pal.tag;
        ctx.fillRect(x1 + 4, ye - 16, w, 13);
        ctx.fillStyle = '#38bdf8';
        ctx.fillText(label, x1 + 8, ye - 6);
      }
    }
    // News: a dashed line at each high-impact release, its name in a tag at
    // the top (three rows, so neighbours do not overprint).
    this.news.forEach((n, k) => {
      const nx = x(n.time);
      if (nx == null || nx < 0 || nx > size.width) return;
      ctx.strokeStyle = pal.news;
      ctx.globalAlpha = 0.55;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(nx, 0);
      ctx.lineTo(nx, size.height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      const ty = 30 + (k % 3) * 15;
      const w = ctx.measureText(n.label).width + 8;
      ctx.fillStyle = pal.tag;
      ctx.fillRect(nx + 2, ty - 10, w, 13);
      ctx.fillStyle = pal.news;
      ctx.fillText(n.label, nx + 6, ty);
    });
  }
}
