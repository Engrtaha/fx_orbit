import { Hourglass, X } from 'lucide-react';
import { engine, fmt } from '../data/marketEngine';

// The paper limit orders still waiting (one instrument's, or all of them), each
// with a cancel button. Its pages re-render on every price, so the distance is live.
export default function PendingOrders({ symbol = null }) {
  const orders = engine.orders.filter((o) => !symbol || o.symbol === symbol);
  if (!orders.length) return null;
  return (
    <ul className="pending-orders" aria-label="Limit orders waiting">
      {orders.map((o) => {
        const s = engine.getState(o.symbol);
        const dec = s?.decimals ?? 5;
        const pip = engine.pipFor(o.symbol);
        const dir = o.side === 'BUY' ? 1 : -1;
        const live = s?.tv ? engine.lastLivePrice(s) : null;
        return (
          <li key={o.id}>
            <Hourglass size={12} />
            <b className={o.side === 'BUY' ? 'up' : 'dn'}>{o.side} LIMIT</b>
            <span>{o.symbol}</span>
            <b className="num">{fmt(o.price, dec)}</b>
            <span className="dim num">SL {fmt(o.price - dir * o.slPips * pip, dec)} · TP {fmt(o.price + dir * o.tpPips * pip, dec)}</span>
            <span className="dim num">{live == null ? 'no live price' : `${fmt(Math.abs(live - o.price) / pip, 1)} pips away`}</span>
            <button type="button" className="draw-btn" onClick={() => engine.cancelOrder(o.id)}
              aria-label={`Cancel ${o.side} limit ${o.symbol} at ${fmt(o.price, dec)}`}>
              <X size={12} /> Cancel
            </button>
          </li>
        );
      })}
    </ul>
  );
}
