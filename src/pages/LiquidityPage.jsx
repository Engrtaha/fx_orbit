import { useEffect, useMemo, useRef, useState } from 'react';
import { ColorType, CrosshairMode, LineSeries, createChart } from 'lightweight-charts';
import { Bell, BellOff, Layers3 } from 'lucide-react';
import { engine, fmt } from '../data/marketEngine';
import { loadSettings } from '../data/settings';
import { fetchContext, fetchDepth, setDepthAlert } from '../data/tvClient';
import { HeatLayer, LADDER_PX } from '../components/heatLayer';
import { wheelScrollsPage } from '../utils/chartWheel';
import { depthTotal, heatScale, sizeText, sizeUnit } from '../utils/depth';

// Where buyers and sellers wait, as a heatmap over time (a "bookmap"). Crypto:
// Coinbase's whole order book, recorded by the bridge while it is being
// watched. FX and metals: a cTrader broker's book when an account is set up
// (README); otherwise, as no shared book exists, the size quoted at the best bid
// and ask. Indices and stocks: neither is published for free.

const PICK_KEY = 'fxorbit-liquidity-symbol';
const MAX_COLS = { hour: 1800, day: 2880 };
// Percent of the price shown on each side: a broker's forex book is a few pips deep.
const REACH = { coinbase: [0.25, 0.5, 1], ctrader: [0.02, 0.05, 0.1] };
const HAS_DATA = new Set(['Crypto', 'Major', 'Cross', 'Exotic', 'Metal']);
const COL_PX = 4; // a column's width once the map is full

const clock = (t) => `${new Date(t * 1000).toISOString().slice(11, 19)} UTC`;

function firstPick(pairs) {
  let saved = null;
  try { saved = localStorage.getItem(PICK_KEY); } catch { /* storage blocked */ }
  const usable = pairs.filter((p) => HAS_DATA.has(p.group));
  return (usable.find((p) => p.symbol === saved) ?? usable.find((p) => p.group === 'Crypto')
    ?? usable.find((p) => p.symbol === loadSettings().defaultPair) ?? usable[0])?.symbol ?? null;
}

// The columns for one instrument, kept up to date from the bridge. `kind` is
// 'book' (waiting orders) or 'quotes' (sizes at the best price), as it answers.
function useDepth(symbol, crypto, range) {
  const [state, setState] = useState({
    columns: [], step: null, walls: [], error: null, loading: true, kind: crypto ? 'book' : 'quotes', source: crypto ? 'coinbase' : 'dukascopy', alert: null, broker: null,
  });
  useEffect(() => {
    let cancelled = false;
    let busy = false;
    let columns = [];
    let step = null;
    let kind = null;
    let nextAt = 0;
    const load = async () => {
      if (busy || Date.now() < nextAt) return;
      busy = true;
      try {
        const r = await fetchDepth(symbol, { since: kind === 'book' ? columns.at(-1)?.t ?? 0 : 0, range });
        if (cancelled) return;
        // The quotes come whole; the book comes as what is new. After a bridge
        // restart its rows can have another height, and a broker's book can take
        // over from the quotes: start over.
        const more = r.kind === 'book' && kind === 'book' && r.step === step;
        if (!more && r.kind === 'book' && kind !== null && columns.length) { columns = []; kind = null; return; }
        columns = more ? [...columns, ...r.columns].slice(-MAX_COLS[range]) : r.columns;
        step = r.step;
        kind = r.kind;
        nextAt = Date.now() + (kind === 'book' ? (range === 'day' ? 10_000 : 0) : 15_000);
        setState({
          columns, step, walls: r.walls ?? [], error: r.error ?? null, loading: kind === 'book' && !r.ready, kind, source: r.source ?? (crypto ? 'coinbase' : 'dukascopy'),
          alert: r.alert ?? null, broker: r.broker ?? null,
        });
      } catch (err) {
        if (!cancelled) setState((s) => ({ ...s, error: err.message, loading: false }));
      } finally {
        busy = false;
      }
    };
    void load();
    const id = setInterval(() => { void load(); }, 2_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [symbol, crypto, range]);
  return state;
}

// A message when a big order appears in the book, is reached or goes away.
function DepthAlert({ symbol, unit, alert, walls }) {
  const [min, setMin] = useState(null); // what is typed; null: the saved size, or a fitting one
  const [note, setNote] = useState('');
  const [armed, setArmed] = useState(null); // what was just set here, until the bridge's answer catches up
  const on = armed ?? alert;
  // The middle one of the big orders now: big for this instrument, not one in a thousand.
  const sizes = walls.map((w) => w.size).sort((a, b) => a - b);
  const typed = min ?? (on || null) ?? (sizes.length ? +sizes[Math.floor(sizes.length / 2)].toPrecision(2) : '');
  const set = async (value) => {
    try {
      const r = await setDepthAlert(symbol, value);
      setArmed(r.alert ?? 0);
      setNote(!value ? 'Alert off.' : `Alert on: a note here${r.telegram ? ' and a Telegram message, also with the browser closed' : '. For Telegram messages, set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env'}.`);
    } catch (err) {
      setNote(`Not saved: ${err.message}`);
    }
  };
  return (
    <span className="liq-alert">
      <label title="Tells you when an order this big has waited 20 seconds within 2% of the price, when the price reaches it, and when it goes away first">
        Alert on orders from
        <input type="number" min="0" step="any" aria-label={`Least order size in ${unit}`} value={typed} onChange={(e) => setMin(e.target.value)} /> {unit}
      </label>
      <button type="button" className={`draw-btn${on ? ' on' : ''}`} aria-pressed={!!on} disabled={!on && !(Number(typed) > 0)}
        onClick={() => set(on ? 0 : Number(typed))}>
        {on ? <Bell size={13} /> : <BellOff size={13} />} {on ? 'Alert on' : 'Alert off'}
      </button>
      {note && <span className="dim" role="status">{note}</span>}
    </span>
  );
}

function Heatmap({ pair }) {
  const { symbol, base, decimals } = pair;
  const [range, setRange] = useState('hour');
  const { columns, step, walls, error, loading, kind, source, alert, broker } = useDepth(symbol, pair.group === 'Crypto', range);
  const book = kind === 'book';
  const [hidden, setHide] = useState(null);
  const hide = hidden ?? (source === 'coinbase' ? 50 : 0);
  const [reachPick, setReach] = useState(null);
  const choices = REACH[source] ?? REACH.coinbase;
  const reach = choices.includes(reachPick) ? reachPick : choices[1];
  const [hover, setHover] = useState(null); // { t, price }
  const boxRef = useRef(null);
  const chartRef = useRef(null);
  const reachRef = useRef(reach);
  const scale = useMemo(() => heatScale(columns, hide), [columns, hide]);

  useEffect(() => {
    const el = boxRef.current;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8291ab', fontFamily: "'JetBrains Mono', monospace", fontSize: 10, attributionLogo: false },
      crosshair: { mode: CrosshairMode.Normal },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderColor: 'rgba(148, 163, 184, 0.12)' },
      timeScale: { borderColor: 'rgba(148, 163, 184, 0.12)', timeVisible: true, secondsVisible: book && range === 'hour', rightOffsetPixels: LADDER_PX + 8, minBarSpacing: 0.2, maxBarSpacing: 24 },
      localization: { timeFormatter: clock },
    });
    const line = chart.addSeries(LineSeries, {
      color: '#e9effc', lineWidth: 1, priceLineStyle: 2, crosshairMarkerVisible: false,
      priceFormat: { type: 'price', precision: decimals, minMove: 10 ** -decimals },
      // Wide enough to see the orders around the price, not only the price.
      autoscaleInfoProvider: (original) => {
        const info = original();
        if (!info?.priceRange) return info;
        const { minValue: lo, maxValue: hi } = info.priceRange;
        const pad = book ? ((lo + hi) / 2) * (reachRef.current / 100) : (hi - lo) * 0.08;
        return { ...info, priceRange: { minValue: lo - pad, maxValue: hi + pad } };
      },
    });
    const layer = new HeatLayer();
    line.attachPrimitive(layer);
    chart.subscribeCrosshairMove((p) => {
      const price = p.point && p.time != null ? line.coordinateToPrice(p.point.y) : null;
      setHover(price == null ? null : { t: p.time, price });
    });
    // The map fills the width until it is full or the user moves it.
    chartRef.current = { chart, line, layer, filling: true };
    const hold = () => { if (chartRef.current) chartRef.current.filling = false; };
    el.addEventListener('pointerdown', hold, true);
    const release = wheelScrollsPage(el);
    return () => { el.removeEventListener('pointerdown', hold, true); release(); chart.remove(); chartRef.current = null; };
  }, [symbol, book, range, decimals]);

  useEffect(() => {
    const c = chartRef.current;
    if (!c || !columns.length) return;
    c.line.setData(columns.map((x) => ({ time: x.t, value: (x.bid + x.ask) / 2 })));
    const ladder = book ? columns.at(-1) : depthTotal(columns);
    // The book's bars top out with the colours, so one giant order does not flatten the rest.
    const ladderMax = book ? scale?.hi ?? 0 : Math.max(...ladder.b.map((v, k) => v + (ladder.a[ladder.blo + k - ladder.alo] ?? 0)), ...ladder.a);
    c.layer.set({ columns, step, scale, ladder, ladderMax });
    if (!c.filling) return;
    const ts = c.chart.timeScale();
    if (!book || columns.length * COL_PX < ts.width() - LADDER_PX) ts.fitContent();
    else { c.filling = false; ts.applyOptions({ barSpacing: COL_PX }); ts.scrollToPosition(LADDER_PX / COL_PX + 2, false); }
  }, [columns, step, scale, book]);

  useEffect(() => {
    reachRef.current = reach;
    chartRef.current?.chart.priceScale('right').applyOptions({ autoScale: true });
  }, [reach]);

  const last = columns.at(-1);
  const within = (list, from, side) => {
    if (!last) return 0;
    const mid = (last.bid + last.ask) / 2;
    return list.reduce((s, v, k) => {
      const p = (from + k + (side === 'buy' ? 0 : 1)) * step;
      return Math.abs(p - mid) <= mid * (reach / 100) ? s + v : s;
    }, 0);
  };
  const buyers = last ? within(last.b, last.blo, 'buy') : 0;
  const sellers = last ? within(last.a, last.alo, 'sell') : 0;
  const share = buyers + sellers > 0 ? Math.round((buyers / (buyers + sellers)) * 100) : 50;

  const at = hover ? columns.find((c) => c.t === hover.t) : null;
  const row = at ? Math.floor(hover.price / step + 1e-6) : 0;
  const hb = at?.b[row - at.blo] ?? 0;
  const ha = at?.a[row - at.alo] ?? 0;
  const unit = sizeUnit(base);
  const word = book ? 'waiting' : 'quoted';
  const readout = at
    ? `${clock(at.t)} · ${fmt(row * step, decimals)} · buyers ${hb ? `${sizeText(hb)} ${unit}` : 'none'} · sellers ${ha ? `${sizeText(ha)} ${unit}` : 'none'}`
    : `Move over the map to read the size ${word} at a price · drag to move, zoom on the axes`;

  return (
    <>
      <div className="stat-tiles liq-tiles">
        <div className="stat-tile"><div className="k">Best bid / ask</div><div className="v">{last ? `${fmt(last.bid, Math.max(2, decimals))} / ${fmt(last.ask, Math.max(2, decimals))}` : '—'}</div></div>
        <div className="stat-tile"><div className="k">{book ? `Buyers waiting (${reach}%)` : 'Quoted to buy now'}</div><div className="v up">{last ? `${sizeText(book ? buyers : last.b.at(-1) ?? 0)} ${unit}` : '—'}</div></div>
        <div className="stat-tile"><div className="k">{book ? `Sellers waiting (${reach}%)` : 'Quoted to sell now'}</div><div className="v down">{last ? `${sizeText(book ? sellers : last.a[0] ?? 0)} ${unit}` : '—'}</div></div>
        {book && (
          <div className="stat-tile">
            <div className="k">Buyers / sellers</div>
            <div className="v">{last ? `${share}% / ${100 - share}%` : '—'}</div>
            <div className="liq-balance" aria-hidden="true"><i style={{ width: `${share}%` }} /></div>
          </div>
        )}
      </div>

      <div className="liq-controls">
        {book && (
          <label>Time
            <select className="draw-select" aria-label="Time range" value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="hour">Last hour</option>
              <option value="day">Last 24 hours</option>
            </select>
          </label>
        )}
        {book && (
          <label>Show
            <select className="draw-select" aria-label="Price range" value={reach} onChange={(e) => setReach(Number(e.target.value))}>
              {choices.map((r) => <option key={r} value={r}>±{r}%</option>)}
            </select>
          </label>
        )}
        <label title="Leave out the smaller sizes, so the big ones stand out">Hide small sizes
          <input type="range" min="0" max="95" step="5" aria-label="Hide small sizes" value={hide} onChange={(e) => setHide(Number(e.target.value))} />
          <span className="num">{hide}%</span>
        </label>
        {scale && (
          <span className="liq-legend">
            {[['Buyers', 'buy'], ['Sellers', 'sell']].map(([name, k]) => <span key={k}>{name} <i className={k} aria-hidden="true" /></span>)}
            <span className="num">{sizeText(scale.lo)} to {sizeText(scale.hi)}+ {unit} per row</span>
            <span>{book ? 'Circles: trades · bars at the right: waiting now' : 'Bars at the right: total over the 6 hours'}</span>
          </span>
        )}
      </div>

      {book && <DepthAlert symbol={symbol} unit={unit} alert={alert} walls={walls} />}
      <p className="liq-readout num" role="status">{error ?? readout}</p>
      <div className="liq-map" ref={boxRef} role="img"
        aria-label={`${symbol} liquidity heatmap: size ${word} by buyers (green, below the price) and sellers (red, above it) over time`}>
        {!columns.length && <p className="liq-wait">{error ?? (loading ? 'Loading the market\'s orders…' : range === 'day' ? 'The first 30 seconds are being recorded.' : 'Nothing recorded yet.')}</p>}
      </div>

      {book ? (
        <p className="dim liq-note">
          {source === 'coinbase' ? 'Every order waiting on Coinbase' : 'The order book of your cTrader broker, one of many in forex'}, sampled every 2 seconds.
          Past order books are not published, so it is recorded while this page or a chart of it is open, or an alert is on: the last 24 hours are kept,
          with gaps where nothing was recorded. Orders can be pulled before the price reaches them.
        </p>
      ) : (
        <p className="dim liq-note">
          Not an order book: {base === 'XAU' || base === 'XAG' ? 'metals trade' : 'forex trades'} between banks, with no shared list of waiting orders.
          This is the size Dukascopy quoted at its best buy and sell price, averaged over each 2 minutes of the last 6 hours. The real market is deeper.
          {broker && <b> Your cTrader book is not showing: {broker}.</b>}
        </p>
      )}

      {walls.length > 0 && (
        <div className="liq-walls">
          {(book ? [['buy', 'Biggest buy orders waiting, within 3%'], ['sell', 'Biggest sell orders waiting, within 3%']]
            : [['buy', 'Biggest buy sizes quoted below the price, last 6 hours'], ['sell', 'Biggest sell sizes quoted above the price, last 6 hours']]).map(([side, title]) => (
            <table key={side} className="watch">
              <caption>{title}</caption>
              <thead><tr><th>Price</th><th>Size</th>{!book && <th>Quoted at</th>}<th>Away</th></tr></thead>
              <tbody>
                {walls.filter((w) => w.side === side).map((w) => (
                  <tr key={w.price}>
                    <td className="num">{fmt(w.price, decimals)}</td>
                    <td className="num">{sizeText(w.size)} {unit}</td>
                    {!book && <td className="num">{clock(w.t).replace(/:\d\d UTC/, ' UTC')}</td>}
                    <td className="num">{last ? `${(((w.price / ((last.bid + last.ask) / 2)) - 1) * 100).toFixed(2)}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      )}
    </>
  );
}

// OANDA's order and position books (server/marketData.js): where OANDA
// clients' pending orders and open positions sit around the price, as the
// percent of the whole book at each price. One broker's clients, refreshed
// every 20 minutes; needs OANDA_PRACTICE_TOKEN in .env.
const BOOK_ROWS = 14; // each side of the price

function OandaBooks({ symbol, decimals }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    const load = () => fetchContext(`/api/books?symbol=${encodeURIComponent(symbol)}`).then(
      (r) => { if (live) setState(r); },
      (err) => { if (live) setState({ error: err.message }); },
    );
    load();
    const id = setInterval(load, 5 * 60e3);
    return () => { live = false; clearInterval(id); };
  }, [symbol]);
  if (state.loading) return null;
  if (!state.ok) {
    return (
      <p className="dim liq-note">
        {state.off ? <>OANDA&apos;s order and position books: add <code>OANDA_PRACTICE_TOKEN</code> (an OANDA practice account&apos;s API token) to <code>.env</code> and restart <code>npm run dev</code>.</>
          : `OANDA's books are not showing: ${state.error}`}
      </p>
    );
  }
  const books = [['orders', 'OANDA clients\' pending orders', 'Buy', 'Sell'], ['positions', 'OANDA clients\' open positions', 'Long', 'Short']];
  return (
    <>
    <div className="liq-walls">
      {books.map(([key, title, up, dn]) => {
        const b = state[key];
        if (!b?.buckets?.length) return null;
        const near = [...b.buckets].sort((x, y) => Math.abs(x.price - b.price) - Math.abs(y.price - b.price)).slice(0, BOOK_ROWS * 2)
          .sort((x, y) => y.price - x.price);
        const max = Math.max(...near.map((r) => Math.max(r.long, r.short)), 0.01);
        return (
          <table key={key} className="watch oanda-book">
            <caption>
              {title} · {Math.round(b.longShare * 100)}% {up.toLowerCase()} overall
              {b.time ? ` · ${new Date(b.time).toISOString().slice(11, 16)} UTC` : ''}
            </caption>
            <thead><tr><th>Price</th><th>{up} %</th><th>{dn} %</th></tr></thead>
            <tbody>
              {near.map((r) => (
                <tr key={r.price} className={Math.abs(r.price - b.price) < b.width / 2 ? 'at-price' : ''}>
                  <td className="num">{fmt(r.price, decimals)}</td>
                  <td className="num"><span className="ob-bar up" style={{ width: `${(r.long / max) * 60}px` }} />{r.long.toFixed(2)}</td>
                  <td className="num"><span className="ob-bar dn" style={{ width: `${(r.short / max) * 60}px` }} />{r.short.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
    </div>
    <p className="dim liq-note">
      One broker&apos;s clients, mostly retail, updated every 20 minutes. Buy orders below the price and sell orders above are mostly limits;
      the other way round, mostly stops. The row at the price is marked.
    </p>
    </>
  );
}

export default function LiquidityPage() {
  // Subscribed, not read once: after a hard reload the page can paint before the engine has started.
  const [pairs, setPairs] = useState(() => engine.getSnapshot());
  useEffect(() => engine.subscribe(setPairs), []);
  const [picked, setSymbol] = useState(null);
  const symbol = picked ?? firstPick(pairs);
  const pair = pairs.find((p) => p.symbol === symbol);
  const pick = (s) => {
    setSymbol(s);
    try { localStorage.setItem(PICK_KEY, s); } catch { /* storage blocked */ }
  };
  return (
    <div className="page">
      <div className="pair-chips rise" role="group" aria-label="Instrument">
        {pairs.filter((p) => HAS_DATA.has(p.group)).map((p) => (
          <button key={p.symbol} type="button" className={`pair-chip${p.symbol === symbol ? ' on' : ''}`} aria-pressed={p.symbol === symbol} onClick={() => pick(p.symbol)}>
            {p.symbol}
          </button>
        ))}
      </div>
      <section className="panel liq-panel rise">
        <div className="panel-head">
          <span className="panel-title"><Layers3 size={14} /> {symbol ?? 'Liquidity'}</span>
          <span className="panel-sub">{pair?.group === 'Crypto' ? 'Live order book · Coinbase' : 'Broker order book with cTrader, else quoted size from Dukascopy'} · indices and stocks publish neither</span>
        </div>
        {pair ? <Heatmap key={symbol} pair={pair} /> : <p className="dim">Enable a crypto, forex or metal instrument in Settings to see its liquidity.</p>}
        {pair && pair.group !== 'Crypto' && <OandaBooks key={`ob-${symbol}`} symbol={symbol} decimals={pair.decimals} />}
      </section>
    </div>
  );
}
