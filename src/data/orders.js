// ── Paper limit orders waiting for their price ───────────────────────────────
// Kept in this browser (like settings), not in the shared archive: an order is
// only a plan until it fills, and then it becomes a trade there. The engine
// fills and cancels them (marketEngine.checkOrders).

const KEY = 'fxorbit-limit-orders';
export const MAX_ORDERS = 50;

const positive = (v) => Number.isFinite(Number(v)) && Number(v) > 0;

// Checked field by field: localStorage is an outside input.
export function cleanOrder(o) {
  if (!o || typeof o.symbol !== 'string' || !['BUY', 'SELL'].includes(o.side)) return null;
  if (![o.price, o.slPips, o.tpPips].every(positive) || !/^L-[A-Z0-9-]{4,40}$/.test(String(o.id))) return null;
  return {
    id: o.id, symbol: o.symbol, side: o.side, price: Number(o.price), slPips: Number(o.slPips), tpPips: Number(o.tpPips),
    createdAt: Number(o.createdAt) || 0,
    context: o.context && typeof o.context === 'object' ? o.context : null,
  };
}

export function loadOrders() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return (Array.isArray(list) ? list : []).map(cleanOrder).filter(Boolean).slice(0, MAX_ORDERS);
  } catch {
    return [];
  }
}

export function saveOrders(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage blocked: kept in memory */ }
}
