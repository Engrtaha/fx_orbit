// A stand-in for the bridge (server/index.js) inside the browser tests: REST
// and WebSocket answers with generated bars, so the features that only work
// over real bars (footprint, overlays, correlation, strength lines, volatility)
// can be tested without the network. Nothing leaves the test browser.

const TF_SEC = {
  '1m': 60, '2m': 120, '3m': 180, '5m': 300, '10m': 600, '15m': 900, '30m': 1800, '1H': 3600, '4H': 14400, '1D': 86400, '1W': 604800,
};

const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) / 4294967295;
const basePrice = (sym) => (/^[A-Z]{2,5}$/.test(sym) && !/^US\d/.test(sym) ? 240 : sym.startsWith('XAU') ? 2400 : sym.startsWith('XAG') ? 30 : /JPY/.test(sym) ? 150
  : /^(US|BTC|ETH|SOL)/.test(sym) ? 20000 : 1.1);

// The price at a moment: a few slow waves, the same for every timeframe, so a
// 1H bar and the 5m bars inside it agree.
const priceAt = (sym, t) => {
  const h = hash(sym) * 10;
  return basePrice(sym) * (1 + 0.012 * Math.sin(t / 86400 + h) + 0.004 * Math.sin(t / 7200 + 2 * h) + 0.0015 * Math.sin(t / 900 + 3 * h));
};

// `count` bars of `tf` ending at the bar open now.
export function bars(symbol, tf, count, now = Date.now() / 1000) {
  const step = TF_SEC[tf] ?? 60;
  const end = Math.floor(now / step) * step;
  const out = [];
  for (let k = count - 1; k >= 0; k--) {
    const t = end - k * step;
    const samples = Array.from({ length: 7 }, (_, i) => priceAt(symbol, t + (i / 6) * step));
    out.push({
      time: t, open: samples[0], close: samples[6], high: Math.max(...samples), low: Math.min(...samples),
      volume: Math.round((50 + 40 * Math.abs(Math.sin(t / step + hash(symbol) * 5))) * step / 60),
    });
  }
  return out;
}

// An order book (crypto) or quoted sizes (the rest) around the price, as
// /api/depth answers: steady sizes with one big order on each side.
function depth(symbol, since, wallsOnly) {
  const book = /^(BTC|ETH|SOL)/.test(symbol);
  const step = basePrice(symbol) * 1e-4;
  const now = Math.floor(Date.now() / 2000) * 2;
  const columns = [];
  for (let k = 59; k >= 0; k--) {
    const t = now - k * 2;
    if (t <= since) continue;
    const mid = priceAt(symbol, t);
    const alo = Math.floor(mid / step) + 1;
    const size = (r) => (r === 12 ? 40 : 1 + (r % 5));
    columns.push({
      t, blo: alo - 100, b: Array.from({ length: 100 }, (_, i) => size(99 - i)), alo, a: Array.from({ length: 100 }, (_, i) => size(i)),
      bid: mid - step / 4, ask: mid + step / 4, tr: k % 6 ? null : [0.5, mid, 0.2, mid],
    });
  }
  const mid = priceAt(symbol, now);
  const walls = book ? [{ side: 'buy', price: mid * 0.99, size: 40 }, { side: 'sell', price: mid * 1.01, size: 55 }] : [{ side: 'buy', price: mid * 0.998, size: 300, t: now - 600 }, { side: 'sell', price: mid * 1.002, size: 250, t: now - 900 }];
  return { ok: true, kind: book ? 'book' : 'quotes', step, colSec: 2, ready: true, error: null, walls, ...(wallsOnly ? {} : { columns }) };
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };

export async function fakeBridge(context, { trades = [] } = {}) {
  const now = Math.floor(Date.now() / 1000);
  let alert = null; // the big-order alert set on the Liquidity page
  const calendar = [
    { id: 'cal-1', feed: 'calendar', kind: 'release', time: now - 3 * 3600, impact: 'high', currency: 'USD', title: 'CPI m/m' },
    { id: 'cal-2', feed: 'calendar', kind: 'release', time: now + 6 * 3600, impact: 'high', currency: 'EUR', title: 'ECB rate decision' },
  ];
  await context.route(/^https?:\/\/(localhost|127\.0\.0\.1):517[89]\//, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
    const get = req.method() === 'GET';
    switch (url.pathname) {
      case '/api/status': return json({ ok: true, service: 'fxorbit-tv-bridge', db: 'up', sockets: 1 });
      case '/api/candles': {
        const symbol = url.searchParams.get('symbol');
        const tf = url.searchParams.get('tf');
        const count = Math.min(5000, Number(url.searchParams.get('count')) || 300);
        return json({ ok: true, source: 'tradingview', candles: bars(symbol, tf, count) });
      }
      case '/api/depth': return json({ ...depth(url.searchParams.get('symbol'), Number(url.searchParams.get('since')) || 0, url.searchParams.get('walls') === '1'), alert });
      case '/api/depth/alert': {
        const { min } = JSON.parse(req.postData() ?? '{}');
        alert = min > 0 ? min : null;
        return json({ ok: true, alert, telegram: false });
      }
      case '/api/orders': return json({ ok: true, orders: 0, telegram: false });
      case '/api/news': return json({ ok: true, items: calendar });
      case '/api/trades': return json(get ? { ok: true, db: 'up', trades } : { ok: true });
      case '/api/drawings': return json(get ? { ok: true, drawings: [], more: false } : { ok: true, stored: 0, accepted: 0 });
      default: return json({ ok: false, error: `${url.pathname} is not in the test bridge` }, 404);
    }
  });
  await context.routeWebSocket(/^wss?:\/\/(localhost|127\.0\.0\.1):517[89]\/ws/, (ws) => {
    ws.onMessage((raw) => {
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (msg.type !== 'subscribe') return;
      for (const symbol of msg.symbols ?? []) {
        const h = bars(symbol, '1m', 300);
        ws.send(JSON.stringify({ type: 'history', symbol, tf: '1m', candles: h }));
        const price = h.at(-1).close;
        const changePct = (priceAt(symbol, now) / priceAt(symbol, now - 86400) - 1) * 100;
        ws.send(JSON.stringify({ type: 'tick', symbol, price, bid: price * 0.99999, ask: price * 1.00001, change: price * changePct / 100, changePct }));
      }
    });
  });
}
