import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK, DepthQuotes, createCtrader, ctraderConfig, matchSymbol, tokenStore } from '../server/ctrader.js';
import { BookRecorder } from '../server/orderBook.js';

// Against a stand-in server that answers as cTrader's documentation describes.
// Never the real one: that needs the user's own keys.
const KEYS = { CTRADER_CLIENT_ID: 'id', CTRADER_CLIENT_SECRET: 'secret', CTRADER_ACCESS_TOKEN: 'tok', CTRADER_REFRESH_TOKEN: 'ref' };
const cfg = ctraderConfig(KEYS);

function server({ accounts = [{ ctidTraderAccountId: 7, isLive: false, traderLogin: 99 }], expired = false } = {}) {
  const s = { socks: [], got: [] };
  let bad = expired;
  s.connect = () => {
    const sock = Object.assign(new EventEmitter(), { readyState: 1, terminate() { this.readyState = 3; this.emit('close'); } });
    const say = (payloadType, payload) => sock.emit('message', JSON.stringify({ payloadType, payload }));
    sock.say = say;
    sock.send = (raw) => {
      const { payloadType: t, payload } = JSON.parse(raw);
      s.got.push([t, payload]);
      if (t === ASK.app) say(2101, {});
      if (t === ASK.accounts) { if (bad) { bad = false; say(2142, { errorCode: 'CH_ACCESS_TOKEN_INVALID', description: 'expired' }); } else say(2150, { ctidTraderAccount: accounts }); }
      if (t === ASK.refresh) say(2174, { accessToken: 'tok2', refreshToken: 'ref2' });
      if (t === ASK.account) say(2103, {});
      if (t === ASK.symbols) say(2115, { symbol: [{ symbolId: 1, symbolName: 'EURUSD' }, { symbolId: 2, symbolName: 'XAUUSD' }] });
    };
    s.socks.push(sock);
    return sock;
  };
  return s;
}
const asked = (s) => s.got.map(([t]) => t).filter((t) => t !== ASK.beat);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('cTrader depth (read only)', () => {
  it('is off without keys', () => {
    expect(ctraderConfig({})).toBeNull();
    expect(ctraderConfig({ ...KEYS, CTRADER_CLIENT_SECRET: '' })).toBeNull();
  });

  it('can send nothing that trades', () => {
    // cTrader's order messages: new, cancel, amend, close, stop and target (2106 to 2111).
    for (const t of Object.values(ASK)) expect(t >= 2106 && t <= 2111).toBe(false);
  });

  it('signs in, subscribes and keeps the book from quotes added and removed by id', () => {
    const s = server();
    const c = createCtrader(cfg, { connect: s.connect });
    const rec = new BookRecorder({ fraction: 1e-5 });
    const onError = vi.fn();
    const f = c.follow('EUR/USD', rec, onError);
    s.socks[0].emit('open');
    expect(asked(s)).toEqual([ASK.app, ASK.accounts, ASK.account, ASK.symbols, ASK.spots, ASK.depth]);
    expect(s.got.at(-1)[1]).toEqual({ ctidTraderAccountId: 7, symbolId: [1] });
    const q = (id, side, price, size) => ({ id, [side]: price, size });
    s.socks[0].say(2155, { symbolId: 1, newQuotes: [q(1, 'bid', 107110, 1e8), q(2, 'bid', 107110, 5e7), q('3', 'ask', 107113, 2e8)] });
    expect(rec.bids).toEqual(new Map([[1.0711, 1_500_000]])); // two providers at one price
    expect(rec.asks).toEqual(new Map([[1.07113, 2_000_000]]));
    expect(rec.ready).toBe(true);
    expect(rec.sample(0)).toBe(true);
    s.socks[0].say(2155, { symbolId: 1, newQuotes: [q(2, 'bid', 107109, 5e7)], deletedQuotes: [1] });
    expect(rec.bids).toEqual(new Map([[1.07109, 500_000]]));
    s.socks[0].say(2155, { symbolId: 2, newQuotes: [q(9, 'bid', 1, 1)] }); // another symbol's
    expect(rec.bids.size).toBe(1);
    f.stop();
    expect(s.socks[0].readyState).toBe(3); // nobody looks: disconnected
    vi.advanceTimersByTime(60_000);
    expect(s.socks).toHaveLength(1);
  });

  it('renews an expired token once, and keeps it for the next start', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-ct-'));
    const file = path.join(dir, 't.json');
    try {
      const s = server({ expired: true });
      createCtrader(cfg, { connect: s.connect, store: tokenStore(file, cfg) }).follow('EUR/USD', new BookRecorder(), () => {});
      s.socks[0].emit('open');
      expect(asked(s)).toEqual([ASK.app, ASK.accounts, ASK.refresh, ASK.accounts, ASK.account, ASK.symbols, ASK.spots, ASK.depth]);
      expect(tokenStore(file, cfg).load()).toMatchObject({ accessToken: 'tok2', refreshToken: 'ref2' });
      expect(tokenStore(file, { ...cfg, accessToken: 'new' }).load().accessToken).toBe('new'); // .env was changed
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never uses a live account, and says what is missing', () => {
    const s = server({ accounts: [{ ctidTraderAccountId: 8, isLive: true }] });
    const onError = vi.fn();
    createCtrader(cfg, { connect: s.connect }).follow('EUR/USD', new BookRecorder(), onError);
    s.socks[0].emit('open');
    expect(asked(s)).toEqual([ASK.app, ASK.accounts]);
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('no demo account'));
  });

  it('comes back after a drop and subscribes again', () => {
    const s = server();
    const rec = new BookRecorder();
    createCtrader(cfg, { connect: s.connect }).follow('XAU/USD', rec, () => {});
    s.socks[0].emit('open');
    s.socks[0].terminate();
    expect(rec.ready).toBe(false);
    vi.advanceTimersByTime(6000);
    s.socks[1].emit('open');
    expect(s.got.at(-1)).toEqual([ASK.depth, { ctidTraderAccountId: 7, symbolId: [2] }]);
  });

  it('finds the broker\'s name for a pair', () => {
    const list = [{ symbolName: 'EURUSDT' }, { symbolName: 'EUR/USD' }, { symbolName: 'GBPUSD.x' }];
    expect(matchSymbol('EUR/USD', list).symbolName).toBe('EUR/USD');
    expect(matchSymbol('GBP/USD', list).symbolName).toBe('GBPUSD.x');
    expect(matchSymbol('USD/JPY', list)).toBeNull();
    const q = new DepthQuotes();
    q.apply({ newQuotes: [{ id: 1, size: 100 }] }); // neither side: ignored
    expect(q.book().bids.size + q.book().asks.size).toBe(0);
  });
});
