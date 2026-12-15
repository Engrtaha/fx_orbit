import { describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';
import { alertTarget } from '../server/security.js';

seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD' });
const { alertPayload, sendAlert } = await import('../src/data/alerts.js');

describe('webhook alerts', () => {
  it('reads as one line for people and carries fields for scripts', () => {
    const p = alertPayload('trade_closed', { symbol: 'XAU/USD', side: 'SELL', entry: 2400, sl: 2410, tp: 2355, pnl: -12.5, exitReason: 'SL Hit' });
    expect(p.text).toBe('FX Orbit · Trade closed: SELL XAU/USD · entry 2400 · SL 2410 · TP 2355 · P&L -12.50');
    expect(p.content).toBe(p.text);
    expect(p).toMatchObject({ event: 'trade_closed', side: 'SELL', pnl: -12.5, reason: 'SL Hit' });
    expect(alertPayload('signal_opened', { symbol: 'EUR/USD', side: 'LONG', entry: 1.1 }).side).toBe('BUY');
  });

  it('sends only events the user picked, through the bridge, and never throws', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('{"ok":true}', { status: 200 }); }));
    try {
      const settings = { tvBackendUrl: 'http://localhost:5178', webhookUrl: 'https://hooks.example/x', webhookEvents: ['trade_opened'] };
      expect(await sendAlert('trade_closed', { symbol: 'X', side: 'BUY' }, settings)).toBeNull();
      await sendAlert('trade_opened', { symbol: 'XAU/USD', side: 'BUY', entry: 1 }, settings);
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('http://localhost:5178/api/alert');
      expect(calls[0].body.url).toBe('https://hooks.example/x');
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      expect(await sendAlert('trade_opened', { symbol: 'X', side: 'BUY' }, settings)).toBeNull();
      expect(await sendAlert('trade_opened', { symbol: 'X', side: 'BUY' }, { ...settings, webhookUrl: '' })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the bridge forwards only to https, or to plain http on this machine', () => {
    expect(alertTarget('https://discord.com/api/webhooks/1/abc')).toBe('https://discord.com/api/webhooks/1/abc');
    expect(alertTarget('http://127.0.0.1:9000/hook')).toBe('http://127.0.0.1:9000/hook');
    expect(alertTarget('http://localhost/hook')).toBe('http://localhost/hook');
    expect(alertTarget('http://192.168.1.4/hook')).toBeNull();
    expect(alertTarget('file:///etc/passwd')).toBeNull();
    expect(alertTarget('https://user:pw@example.com')).toBeNull();
    expect(alertTarget('not a url')).toBeNull();
    // Never the bridge itself: that would reach its trade and broker routes as loopback.
    expect(alertTarget('http://127.0.0.1:5178/api/broker/orders', 5178)).toBeNull();
    expect(alertTarget('https://localhost:5178/api/trades', 5178)).toBeNull();
    expect(alertTarget('http://127.0.0.1:9000/hook', 5178)).toBe('http://127.0.0.1:9000/hook');
  });

  it('a closed signal sends its result', () => {
    const p = alertPayload('signal_closed', { symbol: 'EUR/USD', side: 'SHORT', entry: 1.1, sl: 1.101, tp: 1.098, pnl: 4.2, exitReason: 'TP Hit' });
    expect(p.text).toContain('Signal closed: SELL EUR/USD');
    expect(p.text).toContain('P&L +4.20');
    expect(p.reason).toBe('TP Hit');
  });

  it('a drawing alert has its own text, and goes out without an event switch', async () => {
    const p = alertPayload('drawing_alert', { symbol: 'EUR/USD', text: 'EUR/USD crossed above the horizontal line at 1.10000', price: 1.1001, level: 1.1, direction: 'above' });
    expect(p.text).toBe('FX Orbit · Drawing alert: EUR/USD crossed above the horizontal line at 1.10000');
    expect(p).toMatchObject({ event: 'drawing_alert', symbol: 'EUR/USD', level: 1.1, direction: 'above' });
    expect(p.side).toBeUndefined(); // never mislabelled SELL
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push(JSON.parse(init.body)); return new Response('{"ok":true}', { status: 200 }); }));
    try {
      await sendAlert('drawing_alert', { symbol: 'EUR/USD', text: 'x' }, { webhookUrl: 'https://hooks.example/x', webhookEvents: [] });
      expect(calls).toHaveLength(1);
      expect(await sendAlert('drawing_alert', { symbol: 'EUR/USD', text: 'x' }, { webhookUrl: '', webhookEvents: [] })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
