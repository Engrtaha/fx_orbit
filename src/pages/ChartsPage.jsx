import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CandlestickChart, Columns2, Grid2x2, Square } from 'lucide-react';
import { CHART_TIMEFRAMES, engine } from '../data/marketEngine';
import { loadSettings } from '../data/settings';
import { activeSignalFor, subscribeSignals } from '../data/signalEngine';
import PriceChart from '../components/PriceChart';
import { AccountNotice } from '../components/shared';

// 1, 2 or 4 charts; each cell keeps its own instrument and timeframe.
const LAYOUT_KEY = 'fxorbit-chart-layout';
const LAYOUTS = [
  { n: 1, label: 'One chart', Icon: Square },
  { n: 2, label: 'Two charts', Icon: Columns2 },
  { n: 4, label: 'Four charts', Icon: Grid2x2 },
];

function loadLayout(symbols, first) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)) ?? {}; } catch { /* default */ }
  const n = [1, 2, 4].includes(saved.n) ? saved.n : 1;
  // Each cell keeps its saved instrument while it is enabled; the first falls
  // back to the default pair, the others to other instruments (not copies).
  const spare = symbols.filter((s) => s !== first);
  const slots = [0, 1, 2, 3].map((k) => {
    const s = Array.isArray(saved.slots) ? saved.slots[k] : null;
    return {
      symbol: symbols.includes(s?.symbol) ? s.symbol : k === 0 ? first : spare[(k - 1) % Math.max(1, spare.length)] ?? first,
      tf: CHART_TIMEFRAMES.includes(s?.tf) ? s.tf : '15m',
    };
  });
  return { n, slots };
}

export default function ChartsPage() {
  const [pairs, setPairs] = useState(() => engine.getSnapshot());
  const [layout, setLayout] = useState(() => {
    const snap = engine.getSnapshot();
    const { defaultPair } = loadSettings();
    const first = snap.some((s) => s.symbol === defaultPair) ? defaultPair : snap[0]?.symbol ?? 'EUR/USD';
    return loadLayout(snap.map((s) => s.symbol), first);
  });
  const [, setSigV] = useState(0);
  const location = useLocation();
  const [prevNavState, setPrevNavState] = useState(null);

  const setSlot = (k, patch) => setLayout((l) => ({ ...l, slots: l.slots.map((s, i) => (i === k ? { ...s, ...patch } : s)) }));

  // search-box navigation lands here with a target symbol in router state
  if (location.state !== prevNavState) {
    setPrevNavState(location.state);
    const s = location.state?.symbol;
    if (s && engine.getState(s)) setSlot(0, { symbol: s });
  }

  useEffect(() => engine.subscribe(setPairs), []);
  useEffect(() => subscribeSignals(() => setSigV((v) => v + 1)), []);
  useEffect(() => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify({ n: layout.n, slots: layout.slots.map(({ symbol, tf }) => ({ symbol, tf })) })); } catch { /* storage blocked */ }
  }, [layout]);

  const bySymbol = useMemo(() => new Map(pairs.map((p) => [p.symbol, p])), [pairs]);
  const pairOf = (sym) => bySymbol.get(sym) ?? pairs[0];
  const pair = pairOf(layout.slots[0].symbol);
  if (!pair) return null;

  const picker = (
    <div className="layout-pick" role="group" aria-label="Chart layout">
      {LAYOUTS.map(({ n, label, Icon }) => (
        <button key={n} type="button" className={`draw-btn${layout.n === n ? ' on' : ''}`} aria-pressed={layout.n === n}
          aria-label={label} title={label} onClick={() => setLayout((l) => ({ ...l, n }))}>
          <Icon size={13} />
        </button>
      ))}
    </div>
  );

  return (
    <div className="page charts-page">
      <AccountNotice />
      <div className="strat-lead" style={{ display: 'flex', alignItems: 'center' }}>
        <CandlestickChart size={12} style={{ verticalAlign: -2, marginRight: 6 }} />
        Real-time charts for every instrument enabled in your universe
        {picker}
      </div>

      {layout.n === 1 ? (
        <>
          <div className="pair-chips rise">
            {pairs.map((p) => (
              <button
                key={p.symbol}
                className={`pair-chip${p.symbol === pair.symbol ? ' on' : ''}`}
                onClick={() => setSlot(0, { symbol: p.symbol })}
              >
                {p.symbol}
              </button>
            ))}
          </div>
          <PriceChart pair={pair} symbol={pair.symbol} timeframes={CHART_TIMEFRAMES} tf={layout.slots[0].tf} onTfChange={(tf) => setSlot(0, { tf })}
            signal={activeSignalFor(pair.symbol)} />
        </>
      ) : (
        <div className={`chart-grid n${layout.n}`}>
          {layout.slots.slice(0, layout.n).map((slot, k) => {
            const p = pairOf(slot.symbol);
            if (!p) return null;
            return (
              <PriceChart key={k} compact linkGroup="charts-layout" pair={p} symbol={p.symbol} timeframes={CHART_TIMEFRAMES} tf={slot.tf} onTfChange={(tf) => setSlot(k, { tf })}
                signal={activeSignalFor(p.symbol)}
                toolbarExtra={(
                  <select className="chart-slot-pick" aria-label={`Instrument for chart ${k + 1}`} value={p.symbol}
                    onChange={(e) => setSlot(k, { symbol: e.target.value })}>
                    {pairs.map((x) => <option key={x.symbol} value={x.symbol}>{x.symbol}</option>)}
                  </select>
                )} />
            );
          })}
        </div>
      )}
    </div>
  );
}
