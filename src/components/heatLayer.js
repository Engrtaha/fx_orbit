// ── Liquidity heatmap layer ──────────────────────────────────────────────────
// A lightweight-charts series primitive: the library keeps panning, zooming and
// both axes; this paints the waiting size behind the price line, one image
// pixel per column and price row, stretched over the chart. Trades are circles
// and bars at the right edge show the ladder: the book now, or the quotes' total.

import { heatOf } from '../utils/depth';

const BUY = [45, 212, 167];
const SELL = [251, 75, 106];
const MAX_ROWS = 4000;
export const LADDER_PX = 70; // they sit in the chart's right offset
const MAX_BUBBLES = 160;

// Faint to full colour, then toward white for the very biggest.
const shade = (rgb, h) => {
  const w = Math.max(0, (h - 0.7) / 0.3) * 0.6;
  return rgb.map((c) => Math.round(c + (255 - c) * w));
};

export class HeatLayer {
  constructor() {
    this.columns = [];
    this.step = null;
    this.scale = null;
    this.ladder = null; // { blo, b, alo, a }: the bars at the right edge
    this.ladderMax = 0; // the size a full-length bar stands for
    this.image = null;
    const view = (zOrder, fn) => ({
      zOrder: () => zOrder,
      renderer: () => ({ draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => { context.save(); fn(context, mediaSize); context.restore(); }) }),
    });
    this.views = [view('bottom', (c, s) => this.drawHeat(c, s)), view('top', (c, s) => this.drawTrades(c, s))];
  }

  attached({ chart, series, requestUpdate }) { this.chart = chart; this.series = series; this.requestUpdate = requestUpdate; }

  detached() { this.chart = null; this.series = null; this.requestUpdate = null; }

  paneViews() { return this.views; }

  set(patch) {
    Object.assign(this, patch);
    this.image = this.build();
    this.requestUpdate?.();
  }

  build() {
    const { columns, scale } = this;
    if (!columns.length || !scale) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of columns) {
      lo = Math.min(lo, c.blo, c.alo);
      hi = Math.max(hi, c.alo + c.a.length - 1, c.blo + c.b.length - 1);
    }
    // A very long move: keep the rows around the newest price.
    if (hi - lo + 1 > MAX_ROWS) {
      const mid = columns.at(-1).alo;
      lo = Math.max(lo, mid - MAX_ROWS / 2);
      hi = Math.min(hi, lo + MAX_ROWS - 1);
    }
    const w = columns.length;
    const h = hi - lo + 1;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const px = img.data;
    columns.forEach((c, i) => {
      const put = (from, list, rgb, other) => {
        for (let k = 0; k < list.length; k++) {
          const row = from + k;
          if (row < lo || row > hi) continue;
          // Quoted sizes can sit on one row from both sides: the bigger shows.
          if (other && (other.list[row - other.from] ?? 0) >= list[k]) continue;
          const heat = heatOf(list[k], scale);
          if (!heat) continue;
          const o = ((hi - row) * w + i) * 4;
          const [r, g, b] = shade(rgb, heat);
          px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = Math.round(255 * heat);
        }
      };
      put(c.blo, c.b, BUY, null);
      put(c.alo, c.a, SELL, { from: c.blo, list: c.b });
    });
    ctx.putImageData(img, 0, 0);
    return { canvas, lo, hi };
  }

  drawHeat(ctx, size) {
    if (!this.image || !this.chart) return;
    const ts = this.chart.timeScale();
    const { canvas, lo, hi } = this.image;
    const x0 = ts.logicalToCoordinate(0);
    const top = this.series.priceToCoordinate((hi + 1) * this.step);
    const bottom = this.series.priceToCoordinate(lo * this.step);
    if (x0 == null || top == null || bottom == null) return;
    const bar = ts.options().barSpacing;
    ctx.imageSmoothingEnabled = bar < 1;
    ctx.drawImage(canvas, x0 - bar / 2, top, canvas.width * bar, bottom - top);
    const c = this.ladder;
    if (!c) return;
    const most = this.ladderMax;
    if (!(most > 0)) return;
    ctx.globalAlpha = 0.8;
    // Both sides on one row (quoted sizes): the second starts where the first ends.
    const bars = (from, list, rgb, under = null) => {
      ctx.fillStyle = `rgb(${rgb.join()})`;
      list.forEach((v, k) => {
        if (!(v > 0)) return;
        const y1 = this.series.priceToCoordinate((from + k + 1) * this.step);
        const y2 = this.series.priceToCoordinate((from + k) * this.step);
        if (y1 == null || y2 == null || y2 < 0 || y1 > size.height) return;
        const len = Math.min(1, v / most) * LADDER_PX;
        const start = Math.min(1, (under?.b[from + k - under.blo] ?? 0) / most) * LADDER_PX;
        ctx.fillRect(size.width - start - len, y1, len, Math.max(1, y2 - y1 - (y2 - y1 > 3 ? 1 : 0)));
      });
    };
    bars(c.blo, c.b, BUY);
    bars(c.alo, c.a, SELL, c);
  }

  // Trades: green where buyers took sellers' orders, red where sellers hit buyers'.
  drawTrades(ctx, size) {
    if (!this.chart) return;
    const ts = this.chart.timeScale();
    const seen = [];
    this.columns.forEach((c, i) => {
      if (!c.tr) return;
      const x = ts.logicalToCoordinate(i);
      if (x == null || x < 0 || x > size.width) return;
      if (c.tr[0] > 0) seen.push({ x, q: c.tr[0], p: c.tr[1], rgb: BUY });
      if (c.tr[2] > 0) seen.push({ x, q: c.tr[2], p: c.tr[3], rgb: SELL });
    });
    seen.sort((a, b) => b.q - a.q);
    const most = seen[0]?.q ?? 1;
    for (const t of seen.slice(0, MAX_BUBBLES)) {
      const y = this.series.priceToCoordinate(t.p);
      const r = 14 * Math.sqrt(t.q / most);
      if (y == null || r < 2) continue;
      ctx.beginPath();
      ctx.arc(t.x, y, r, 0, 2 * Math.PI);
      ctx.fillStyle = `rgba(${t.rgb.join()}, 0.55)`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(3, 6, 12, 0.9)';
      ctx.stroke();
    }
  }
}
