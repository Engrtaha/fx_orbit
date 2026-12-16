// The real bridge process end to end: access rules, the broker gate and the
// trade archive. It imports the vendored TradingView build, which is not in
// git (README: build it once), so this file skips where that build is missing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const vendorBuilt = fs.existsSync(path.resolve('server/vendor/Tradingview-API/dist/data/index.js'));
const port = 5300 + Math.floor(Math.random() * 400);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-bridge-'));
let proc;

// node:http, not fetch: fetch drops a custom Host header, which the rebinding check needs.
const req = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
    let data = '';
    res.on('data', (c) => { data += c; });
    res.on('end', () => {
      let parsed = null;
      try { parsed = JSON.parse(data); } catch { /* not JSON */ }
      resolve({ status: res.statusCode, body: parsed });
    });
  });
  r.on('error', reject);
  if (body) r.write(body);
  r.end();
});

describe.skipIf(!vendorBuilt)('bridge process', () => {
  beforeAll(async () => {
    proc = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, TV_PORT: String(port), FXORBIT_DB_FILE: path.join(dir, 'bridge.db'), TV_ALLOW_LAN: '1', FXORBIT_LOCAL_DIR: path.join(dir, 'local') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('bridge did not start')), 15000);
      proc.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(t); resolve(); } });
    });
  }, 20000);

  afterAll(() => {
    proc?.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses other websites even in LAN mode, and serves the terminal page', async () => {
    expect((await req('/api/status', { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await req('/api/status', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    const own = await req('/api/status', { headers: { Origin: 'http://localhost:5173' } });
    expect(own.status).toBe(200);
    expect(own.body.ok).toBe(true);
  });

  it('keeps the OANDA routes to JSON from this machine', async () => {
    const form = await req('/api/broker/orders', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
    expect(form.status).toBe(403);
    expect((await req('/api/broker/status', { headers: { Host: `evil.example:${port}` } })).status).toBe(403);
    expect((await req('/api/broker/trades')).status).toBe(404); // removed route
  });

  it('stores trades and never reopens a closed one', async () => {
    const t = { id: 'T-BRIDGE', symbol: 'XAU/USD', side: 'BUY', status: 'open', lots: 0.01, entry: 3000, sl: 2990, tp: 3020, openedAt: 1 };
    const post = (trade) => req('/api/trades', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trades: [trade] }) });
    expect((await post(t)).status).toBe(200);
    await post({ ...t, status: 'closed', exit: 3020, pnl: 20, closedAt: 2 });
    await post(t); // a stale tab
    const got = await req('/api/trades?limit=10');
    expect(got.body.trades.find((x) => x.id === 'T-BRIDGE')).toMatchObject({ status: 'closed', exit: 3020 });
  });

  it('takes comments and small JPEG screenshots on a trade, and refuses anything else', async () => {
    const post = (kind, body) => req(`/api/trades/T-BRIDGE/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect((await post('comments', { author: 'Mentor', body: 'Good patience' })).status).toBe(200);
    expect((await post('comments', { body: '   ' })).status).toBe(400);
    const list = await req('/api/trades/T-BRIDGE/comments');
    expect(list.body.items.map((c) => c.body)).toEqual(['Good patience']);
    expect((await post('shots', { data: 'data:image/png;base64,AAAA' })).status).toBe(400); // JPEG only
    expect((await post('shots', { data: `data:image/jpeg;base64,${'A'.repeat(210 * 1024)}` })).status).toBe(413);
    for (let k = 0; k < 3; k++) expect((await post('shots', { data: 'data:image/jpeg;base64,AAAA' })).status).toBe(200);
    expect((await post('shots', { data: 'data:image/jpeg;base64,AAAA' })).status).toBe(409); // three per trade
  });

  it('deletes a trade for good: a stale tab cannot send it back', async () => {
    const t = { id: 'T-DEL', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.01, entry: 3000, sl: 2990, exit: 2384, pnl: -6, openedAt: 1, closedAt: 2 };
    const post = (path, body) => req(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await post('/api/trades', { trades: [t] });
    expect((await post('/api/trades/delete', {})).status).toBe(400);
    expect((await post('/api/trades/delete', { id: 'T-DEL', reason: 'phantom' })).body).toMatchObject({ ok: true, removed: true });
    await post('/api/trades', { trades: [t] }); // the stale tab
    expect((await req('/api/trades?limit=50')).body.trades.some((x) => x.id === 'T-DEL')).toBe(false);
  });

  it('shares drawings: newer rows win, deletes travel, bad rows are dropped', async () => {
    const post = (drawings) => req('/api/drawings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ drawings }) });
    const line = { id: 'D-BRIDGE', symbol: 'EUR/USD', type: 'trendline', points: [{ time: 1, price: 1.1 }, { time: 2, price: 1.2 }], createdAt: 1, updatedAt: 100 };
    const r = await post([line, { id: 'D-BAD', symbol: 'EUR/USD', type: 'nope', points: [] }]);
    expect(r.body).toMatchObject({ ok: true, stored: 1, accepted: 1, received: 2 });
    expect((await post([{ ...line, updatedAt: 50, points: [line.points[1], line.points[0]] }])).body.stored).toBe(0); // older
    expect((await post([{ ...line, updatedAt: 100 }])).body.stored).toBe(0); // a resend changes nothing
    const first = await req('/api/drawings?since=0');
    const cursor = first.body.drawings[0].storedAt;
    expect(cursor).toBeGreaterThan(1e12); // the archive's own clock, not the editor's
    expect((await req(`/api/drawings?since=${cursor}`)).body.drawings).toEqual([]);
    await post([{ ...line, updatedAt: 200, deleted: true }]);
    const next = await req(`/api/drawings?since=${cursor}`); // a pull from the last cursor sees the delete
    expect(next.body.drawings).toEqual([expect.objectContaining({ id: 'D-BRIDGE', deleted: true, updatedAt: 200 })]);
    expect(next.body.more).toBe(false);
    // Hidden and locked travel with the row.
    await post([{ ...line, id: 'D-HIDDEN', updatedAt: 300, hidden: true, locked: true }]);
    const hid = (await req(`/api/drawings?since=${cursor}`)).body.drawings.find((d) => d.id === 'D-HIDDEN');
    expect(hid).toMatchObject({ hidden: true, locked: true });
    expect((await req('/api/drawings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(400);
  });

  it('forwards an alert to a local webhook receiver and refuses other targets', async () => {
    const got = [];
    const receiver = http.createServer((rq, rs) => {
      let body = '';
      rq.on('data', (c) => { body += c; });
      rq.on('end', () => { got.push({ type: rq.headers['content-type'], body: JSON.parse(body) }); rs.end('ok'); });
    });
    await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
    const hook = `http://127.0.0.1:${receiver.address().port}/hook`;
    try {
      const post = (body) => req('/api/alert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const ok = await post({ url: hook, payload: { text: 'FX Orbit · test', event: 'signal_opened' } });
      expect(ok.status).toBe(200);
      expect(got).toEqual([{ type: 'application/json', body: { text: 'FX Orbit · test', event: 'signal_opened' } }]);
      expect((await post({ url: 'http://10.0.0.5/hook', payload: {} })).status).toBe(400);
      // Aimed at the bridge's own trade route: refused, and nothing is written.
      const own = await post({ url: `http://127.0.0.1:${port}/api/trades`, payload: { trades: [{ id: 'T-EVIL', symbol: 'X', side: 'BUY', status: 'open' }] } });
      expect(own.status).toBe(400);
      expect((await req('/api/trades?limit=50')).body.trades.some((t) => t.id === 'T-EVIL')).toBe(false);
    } finally {
      receiver.close();
    }
  });
});
