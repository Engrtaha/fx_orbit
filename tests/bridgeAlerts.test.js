import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { alertMessage, alertsConfig, createBridgeAlerts, groupOf, telegramSender } from '../server/alerts.js';

const TOKEN = '123456:ABCDEFGHIJKLMNOPQRSTUV';
const line = (over = {}) => ({
  id: 'D-1', symbol: 'EUR/USD', type: 'hline', points: [{ time: 1, price: 1.1 }], createdAt: 1, updatedAt: 1, alert: { armed: true }, ...over,
});

describe('bridge line alerts', () => {
  it('reads only the Telegram keys from .env, the environment first, and can be switched off', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-env-'));
    const env = path.join(dir, '.env');
    fs.writeFileSync(env, `OTHER_SECRET=x\nTELEGRAM_BOT_TOKEN="${TOKEN}"\nTELEGRAM_CHAT_ID=-100123\n`);
    expect(alertsConfig({}, env)).toEqual({ token: TOKEN, chat: '-100123' });
    expect(alertsConfig({ TELEGRAM_CHAT_ID: '42' }, env)).toEqual({ token: TOKEN, chat: '42' });
    expect(alertsConfig({ FXORBIT_BRIDGE_ALERTS: 'off' }, env)).toBeNull();
    expect(alertsConfig({ TELEGRAM_BOT_TOKEN: 'nonsense', TELEGRAM_CHAT_ID: '1' })).toBeNull();
    expect(alertsConfig({}, path.join(dir, 'missing'))).toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('fires once on a crossing, stores the disarmed line and sends one message', async () => {
    const sent = [];
    const saved = [];
    const stop = vi.fn();
    let feed = null;
    const alerts = createBridgeAlerts({
      loadArmed: async () => [line(), line({ id: 'D-2', symbol: 'XAU/USD', points: [{ time: 1, price: 2400 }] })],
      saveFired: async (d) => { saved.push(d); },
      watch: async (symbols, onPrice) => { feed = { symbols, onPrice }; return { stop }; },
      send: async (text) => { sent.push(text); },
      now: () => 1_000_000,
    });
    await alerts.refresh();
    expect(feed.symbols).toEqual(['EUR/USD', 'XAU/USD']);
    feed.onPrice('EUR/USD', 1.0990); // below the line
    feed.onPrice('EUR/USD', 1.1010); // crossed above
    feed.onPrice('EUR/USD', 1.0980); // and back: disarmed, no second message
    await Promise.resolve();
    expect(sent).toEqual(['FX Orbit · Drawing alert: EUR/USD crossed above the horizontal line at 1.1 (price 1.101)']);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: 'D-1', alert: { armed: false, firedAt: 1_000_000, firedPrice: 1.101 }, updatedAt: 1_000_000 });
    // The same set of instruments: the feed is kept, not rebuilt.
    await alerts.refresh();
    expect(stop).not.toHaveBeenCalled();
    await alerts.stop();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('opens no feed with nothing armed, and sorts instruments by market', async () => {
    const watch = vi.fn();
    const alerts = createBridgeAlerts({ loadArmed: async () => [line({ alert: { armed: false } })], saveFired: vi.fn(), watch, send: vi.fn() });
    await alerts.refresh();
    expect(watch).not.toHaveBeenCalled();
    expect([groupOf('AAPL'), groupOf('BTC/USD'), groupOf('XAU/USD')]).toEqual(['Stock', 'Crypto', 'FX']);
    expect(alertMessage({ drawing: line({ type: 'ray' }), price: 1.2, level: 1.19999999, direction: 'below' })).toContain('crossed below the ray at 1.2');
  });

  it('posts to the Telegram Bot API with the chat id (a stand-in fetch, never the network)', async () => {
    const calls = [];
    const send = telegramSender({ token: TOKEN, chat: '42' }, async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true }; });
    await send('hello');
    expect(calls).toEqual([{ url: `https://api.telegram.org/bot${TOKEN}/sendMessage`, body: { chat_id: '42', text: 'hello', disable_web_page_preview: true } }]);
    const failing = telegramSender({ token: TOKEN, chat: '42' }, async () => ({ ok: false, status: 401 }));
    await expect(failing('x')).rejects.toThrow('Telegram 401');
  });
});

describe('waiting orders, announced with the browser closed', () => {
  it('sends once per price, again after the order is moved, and stores nothing in the archive', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { createBridgeAlerts, orderWatch } = await import('../server/alerts.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-orders-'));
    try {
      const orders = orderWatch(path.join(dir, 'o.json'));
      const o = (price) => ({ id: 'L-ABC12', symbol: 'BTC/USD', side: 'BUY', kind: 'limit', price });
      expect(orders.set([o(43000), { id: 'bad id', symbol: 'BTC/USD', price: 1 }, null])).toBe(1);
      const sent = [];
      const saved = [];
      const a = createBridgeAlerts({
        loadArmed: async () => [], saveFired: (d) => saved.push(d), orders, watch: async () => ({ stop() {} }), send: async (t) => sent.push(t),
      });
      await a.refresh();
      a.onPrice('BTC/USD', 43100);
      a.onPrice('BTC/USD', 42990);
      expect(sent).toEqual(['FX Orbit · BUY LIMIT BTC/USD at 43000 was reached (price 42990). The paper trade is booked when FX Orbit is open.']);
      await a.refresh();
      a.onPrice('BTC/USD', 43100);
      a.onPrice('BTC/USD', 42990);
      orders.set([o(43000)]); // the page sends its list again before it booked the fill
      await a.refresh();
      a.onPrice('BTC/USD', 43100);
      expect(sent).toHaveLength(1);
      orders.set([o(42000)]);
      await a.refresh();
      a.onPrice('BTC/USD', 42100);
      a.onPrice('BTC/USD', 41990);
      expect(sent).toHaveLength(2);
      expect(saved).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
