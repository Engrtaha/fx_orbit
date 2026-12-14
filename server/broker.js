// ── Optional OANDA practice (demo) account ───────────────────────────────────
// Mirrors a paper trade onto an OANDA *practice* account for real fills and
// spreads with no money at stake. Off unless OANDA_PRACTICE_TOKEN and
// OANDA_PRACTICE_ACCOUNT are set in the bridge's environment; the token stays
// in the bridge and is never sent to the browser.
//
// Only the practice server is ever called: the host is fixed below and a live
// (fxtrade) host is refused even if configured. Every order is placed by the
// user from the trade's detail view, after a confirmation, one at a time.

export const PRACTICE_HOST = 'https://api-fxpractice.oanda.com';
const MAX_UNITS = 10_000_000;

export function brokerConfig(env = process.env) {
  const token = String(env.OANDA_PRACTICE_TOKEN ?? '').trim();
  const account = String(env.OANDA_PRACTICE_ACCOUNT ?? '').trim();
  const host = String(env.OANDA_PRACTICE_HOST ?? PRACTICE_HOST).replace(/\/$/, '');
  if (!token || !account) return { enabled: false, reason: 'OANDA_PRACTICE_TOKEN and OANDA_PRACTICE_ACCOUNT are not set' };
  if (host !== PRACTICE_HOST) return { enabled: false, reason: 'only the OANDA practice server is allowed' };
  if (!/^[\d-]{5,40}$/.test(account)) return { enabled: false, reason: 'OANDA_PRACTICE_ACCOUNT does not look like an account id' };
  return { enabled: true, token, account, host };
}

// 'EUR/USD' → 'EUR_USD'; FX pairs and metals only (no crypto).
const CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA']);
export function toInstrument(symbol) {
  const m = /^([A-Z]{3})\/([A-Z]{3})$/.exec(String(symbol ?? ''));
  if (!m || CRYPTO.has(m[1])) return null;
  return `${m[1]}_${m[2]}`;
}

// A market order with its stop and target attached, from a validated request.
export function orderBody({ symbol, side, units, sl, tp }) {
  const instrument = toInstrument(symbol);
  const n = Math.round(Number(units));
  if (!instrument) throw new Error('only FX pairs and metals can be sent to OANDA');
  if (side !== 'BUY' && side !== 'SELL') throw new Error('side must be BUY or SELL');
  if (!(n >= 1 && n <= MAX_UNITS)) throw new Error(`units must be 1–${MAX_UNITS}`);
  if (!(Number(sl) > 0)) throw new Error('a stop loss is required');
  // OANDA rejects prices finer than the instrument's precision: 3 decimals for
  // JPY pairs and gold, 5 for other FX pairs and silver.
  const dp = /_JPY$/.test(instrument) || instrument.startsWith('XAU') ? 3 : 5;
  const price = (v) => String(+Number(v).toFixed(dp));
  const order = {
    type: 'MARKET', instrument, units: String(side === 'BUY' ? n : -n), timeInForce: 'FOK', positionFill: 'DEFAULT',
    stopLossOnFill: { price: price(sl), timeInForce: 'GTC' },
  };
  if (Number(tp) > 0) order.takeProfitOnFill = { price: price(tp), timeInForce: 'GTC' };
  return { order };
}

async function call(cfg, path, { method = 'GET', body = null, fetchFn = fetch } = {}) {
  const res = await fetchFn(`${cfg.host}/v3/accounts/${encodeURIComponent(cfg.account)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json', 'Accept-Datetime-Format': 'UNIX' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.errorMessage || `OANDA answered ${res.status}`);
  return data;
}

export async function brokerStatus({ env, fetchFn } = {}) {
  const cfg = brokerConfig(env);
  if (!cfg.enabled) return { enabled: false, reason: cfg.reason };
  const { account } = await call(cfg, '/summary', { fetchFn });
  return {
    enabled: true, practice: true,
    balance: Number(account?.balance), nav: Number(account?.NAV), currency: account?.currency,
    openTrades: Number(account?.openTradeCount) || 0,
  };
}

export async function placeOrder(req, { env, fetchFn } = {}) {
  const cfg = brokerConfig(env);
  if (!cfg.enabled) throw new Error(cfg.reason);
  const data = await call(cfg, '/orders', { method: 'POST', body: orderBody(req), fetchFn });
  const fill = data.orderFillTransaction;
  if (!fill) throw new Error(data.orderCancelTransaction?.reason || 'the order was not filled');
  return { id: fill.tradeOpened?.tradeID ?? fill.id, price: Number(fill.price), units: Number(fill.units) };
}

export async function openTrades({ env, fetchFn } = {}) {
  const cfg = brokerConfig(env);
  if (!cfg.enabled) return [];
  const { trades = [] } = await call(cfg, '/openTrades', { fetchFn });
  return trades.map((t) => ({
    id: t.id, instrument: t.instrument, units: Number(t.currentUnits), price: Number(t.price), pl: Number(t.unrealizedPL),
  }));
}

export async function closeTrade(id, { env, fetchFn } = {}) {
  const cfg = brokerConfig(env);
  if (!cfg.enabled) throw new Error(cfg.reason);
  if (!/^\d{1,20}$/.test(String(id))) throw new Error('bad trade id');
  const data = await call(cfg, `/trades/${id}/close`, { method: 'PUT', body: {}, fetchFn });
  return { price: Number(data.orderFillTransaction?.price), pl: Number(data.orderFillTransaction?.pl) };
}

