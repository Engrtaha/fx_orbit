import { useState } from 'react';
import { Hourglass, X } from 'lucide-react';
import { engine, fmt } from '../data/marketEngine';
import { orderName } from '../data/orders';

// The paper orders still waiting (one instrument's, or all of them): change the
// price or cancel. Its pages re-render on every price, so the distance is live.
export default function PendingOrders({ symbol = null }) {
  const [error, setError] = useState('');
  const orders = engine.orders.filter((o) => !symbol || o.symbol === symbol);
  if (!orders.length) return null;
  const move = (o, input) => {
    const price = Number(input.value);
    if (price === o.price) return;
    const why = engine.moveOrder(o.id, 'entry', price);
    setError(why ? `Not moved: ${why}.` : '');
    if (why) input.value = o.price;
  };
  return (
    <>
    <ul className="pending-orders" aria-label="Orders waiting">
      {orders.map((o) => {
        const s = engine.getState(o.symbol);
        const dec = s?.decimals ?? 5;
        const pip = engine.pipFor(o.symbol);
        const dir = o.side === 'BUY' ? 1 : -1;
        const live = s?.tv ? engine.lastLivePrice(s) : null;
        return (
          <li key={o.id}>
            <Hourglass size={12} />
            <b className={o.side === 'BUY' ? 'up' : 'dn'}>{orderName(o)}</b>
            <span>{o.symbol}</span>
            <input type="number" className="num" step={10 ** -dec} defaultValue={o.price} key={o.price} aria-label={`Price of ${orderName(o)} ${o.symbol}`}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => move(o, e.target)} />
            <span className="dim num">SL {fmt(o.price - dir * o.slPips * pip, dec)} · TP {fmt(o.price + dir * o.tpPips * pip, dec)}</span>
            <span className="dim num">{live == null ? 'no live price' : `${fmt(Math.abs(live - o.price) / pip, 1)} pips away`}</span>
            <button type="button" className="draw-btn" onClick={() => engine.cancelOrder(o.id)}
              aria-label={`Cancel ${orderName(o)} ${o.symbol} at ${fmt(o.price, dec)}`}>
              <X size={12} /> Cancel
            </button>
          </li>
        );
      })}
    </ul>
    {error && <p className="checklist-refusal" role="status">{error}</p>}
    </>
  );
}
