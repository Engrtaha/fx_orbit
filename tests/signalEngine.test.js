import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';

// Seed before importing: the engine constructor and loadSettings read localStorage.
seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
const { engine } = await import('../src/data/marketEngine.js');
const mod = await import('../src/data/signalEngine.js');
const { stopTradingForToday, resumeTrading } = await import('../src/data/settings.js');

engine.start();
clearInterval(engine.timer);
engine.timer = null; // keep prices frozen so assertions stay deterministic
engine.markAllTv(true); // signal outcomes require a live mark, never the random walk

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T16:00:00Z')); // Monday, FX open
});
afterEach(() => {
  vi.useRealTimers();
  // Planted bars make a symbol read its fed price (lastLiveMid) instead of
  // s.mid; the other tests move s.mid, so nothing planted outlives its test.
  for (const { s, tf, hadTf, bars, mid, lastLiveMid } of planted.splice(0).reverse()) {
    if (!hadTf) s.liveTfs.delete(tf);
    if (bars) s.candlesByTf.set(tf, bars); else s.candlesByTf.delete(tf);
    Object.assign(s, { mid, lastLiveMid });
  }
});
const planted = [];
// Moves the price of a symbol whose bars were planted.
const move = (s, price) => { s.mid = price; s.lastLiveMid = price; };

const pip = 0.0001;
const sigResult = (symbol, side, entry, slPips, tpPips) => {
  const s = engine.getState(symbol);
  const dir = side === 'LONG' ? 1 : -1;
  return {
    symbol, tf: '15m', side, entry,
    sl: entry - dir * slPips * s.pip,
    tp: entry + dir * tpPips * s.pip,
    slPips, tpPips,
    rr: +(tpPips / slPips).toFixed(2),
    confidence: 60,
    summary: 'test signal',
    decimals: s.decimals,
  };
};

// 300 real-looking bars of `tf` in a steady trend with pullbacks (two bars with
// it, one against), ending at the bar now forming: every check of the desk's
// read holds, so it proposes `dir` (1 long, -1 short).
const plantTrend = (symbol, tf, dir = 1, { n = 300, endMs = Date.now() } = {}) => {
  const s = engine.getState(symbol);
  const step = { '1m': 60, '5m': 300, '15m': 900, '1H': 3600, '4H': 14400 }[tf];
  const t0 = Math.floor(endMs / 1000 / step) * step;
  const bars = [];
  let p = s.mid * (1 - dir * 0.0002 * n);
  for (let i = 0; i < n; i++) {
    const move = (i % 3 === 2 ? -1 : 1) * dir * 0.0006 * s.mid;
    const open = p;
    p += move;
    bars.push({ time: t0 - (n - i) * step, open, close: p, high: Math.max(open, p) + 0.0001 * s.mid, low: Math.min(open, p) - 0.0001 * s.mid, volume: 100 });
  }
  bars.push({ time: t0, open: p, high: p, low: p, close: p, volume: 10 });
  planted.push({ s, tf, hadTf: s.liveTfs.has(tf), bars: s.candlesByTf.get(tf), mid: s.mid, lastLiveMid: s.lastLiveMid });
  s.candlesByTf.set(tf, bars);
  s.liveTfs.add(tf); // planted as real bars: a live symbol never reads the walk
  s.mid = p;
  s.lastLiveMid = p;
  return s;
};

// 300 bars in a tight range, then a last closed bar that closes through it:
// a first close beyond the 20- and 55-bar channels, `dir` 1 up, -1 down.
const plantBreakout = (symbol, tf, dir = 1) => {
  const s = plantTrend(symbol, tf, dir);
  const bars = s.candlesByTf.get(tf);
  const base = bars[0].close;
  const w = 0.0006 * base;
  for (let i = 0; i < bars.length - 2; i++) {
    const open = base + (i % 2 ? w : -w) / 2;
    const close = base + (i % 2 ? -w : w) / 2;
    Object.assign(bars[i], { open, close, high: Math.max(open, close) + w / 2, low: Math.min(open, close) - w / 2 });
  }
  const close = base + dir * 3 * w;
  Object.assign(bars[bars.length - 2], { open: base, close, high: Math.max(base, close) + w / 4, low: Math.min(base, close) - w / 4 });
  Object.assign(bars[bars.length - 1], { open: close, high: close, low: close, close });
  s.mid = close;
  s.lastLiveMid = close;
  return s;
};

describe('the rules propose', () => {
  it('proposes the trend side with an ATR stop of the signal timeframe', () => {
    const s = plantTrend('EUR/USD', '15m', 1);
    const out = mod.proposeSignal(s, '15m');
    expect(out).toMatchObject({ side: 'LONG', kind: 'read' });
    const bars = engine.liveCandles('EUR/USD', '15m').slice(0, -1);
    expect(out.slPips).toBeCloseTo(1.5 * out.atrPips, 0);
    expect(out.atrPips).toBeGreaterThan(5); // the 15m chart's own range, not 1-minute noise
    expect(out.rr).toBeCloseTo(2.5, 2);
    expect(out.sl).toBeLessThan(out.entry);
    expect(out.tp).toBeCloseTo(out.entry + out.tpPips * pip, 4);
    expect(bars.length).toBe(300);
    expect(out.reasons.join(' ')).toContain('Trend up');
  });

  it('trades a picked strategy by its own setup, at its own R:R', () => {
    const s = plantBreakout('EUR/USD', '15m', -1);
    const book = { name: 'B', rules: 'Sell the breakout of the range. TP at 1:4.5 risk to reward', setup: 'breakout' };
    const out = mod.proposeSignal(s, '15m', book);
    expect(out).toMatchObject({ side: 'SHORT', kind: 'breakout', rule: { name: '20-bar breakout', origin: 'strategy' } });
    expect(out.reasons[0]).toContain('20-bar breakout triggered SHORT');
    // The same bars with no breakout: the strategy's rule has no trigger.
    expect(mod.proposeSignal(plantTrend('US100', '15m', -1), '15m', book)).toMatchObject({ side: 'WAIT', why: 'setup' });
    // Long only: a short trigger is not taken.
    expect(mod.proposeSignal(s, '15m', { ...book, directions: ['bull'] })).toMatchObject({ side: 'WAIT', why: 'setup' });
    // Price has left the trigger bar behind: too late.
    const { mid } = s;
    s.mid = mid - 0.004 * mid;
    expect(mod.proposeSignal(s, '15m', book)).toMatchObject({ side: 'WAIT', why: 'late' });
    s.mid = mid;
    expect(out.sl).toBeGreaterThan(out.entry);
    expect(out.rr).toBe(4.5);
    expect(out.tpPips / out.slPips).toBeCloseTo(4.5, 1);
  });

  it('waits, without levels, when the bars are not loaded or show no trend', () => {
    const s = engine.getState('US100');
    s.liveTfs.delete('4H');
    expect(mod.proposeSignal(s, '4H')).toMatchObject({ side: 'WAIT', why: 'bars', sl: null, tp: null, rr: null });
    const flat = plantTrend('US100', '1H', 1);
    const bars = flat.candlesByTf.get('1H');
    for (const b of bars) { b.open = b.close = bars[0].close; b.high = b.close * 1.0005; b.low = b.close * 0.9995; }
    expect(mod.proposeSignal(flat, '1H')).toMatchObject({ side: 'WAIT', why: 'setup' });
  });

  it('refuses a trade whose costs are too large a share of its risk', () => {
    const s = plantTrend('EUR/USD', '15m', 1);
    const { spread } = s;
    s.spread = 4; // 4 pips against a stop of about 13
    try {
      const out = mod.proposeSignal(s, '15m');
      expect(out).toMatchObject({ side: 'WAIT', why: 'cost' });
      expect(out.reasons[0]).toContain('% of the risk');
    } finally { s.spread = spread; }
  });

  it('lets the model veto a proposal but never flip or invent one', () => {
    const base = mod.proposeSignal(plantTrend('EUR/USD', '15m', 1), '15m');
    expect(mod.applyVerdict(base, { decision: 'TAKE', summary: 'Fine.' })).toMatchObject({ side: 'LONG', sl: base.sl, tp: base.tp, summary: 'Fine.' });
    expect(mod.applyVerdict(base, { side: 'LONG' }).side).toBe('LONG'); // an older reply shape
    for (const raw of [{ decision: 'WAIT', reasons: ['a', 'b', 'c', 'd'] }, { side: 'SHORT', slPips: 1, tpPips: 99 }, {}, null]) {
      const out = mod.applyVerdict(base, raw);
      expect(out).toMatchObject({ side: 'WAIT', why: 'model', vetoed: 'LONG', sl: null, tp: null });
      expect(out.reasons.length).toBeGreaterThan(0);
      expect(out.reasons.length).toBeLessThanOrEqual(3);
    }
  });
});

describe('the board', () => {
  const day = 86400;
  const t0 = 1_700_000_000 - (1_700_000_000 % day);
  // 300 quiet daily bars around 100, then whatever closes are appended.
  const daily = (...closes) => [...Array.from({ length: 300 }, (_, i) => 100 + (i % 2) * 0.4), ...closes]
    .map((c, i) => ({ time: t0 + i * day, open: c - 0.1, high: c + 0.3, low: c - 0.3, close: c, volume: 1 }));
  const turtle = { setup: 'donchian55', directions: ['bull'] };
  const now = (bars) => (bars.at(-1).time + 2 * day) * 1000;

  it('says what close a breakout is waiting for, and when it last fired', () => {
    const bars = daily();
    const row = mod.boardRow(turtle, bars, now(bars));
    expect(row).toMatchObject({ state: 'waiting', barsAgo: null, lastAt: null, price: 100.4 });
    expect(row.level).toBeCloseTo(100.7, 6); // the highest high of the last 55 bars
    expect(row.away).toBeCloseTo(0.3 / 100.4, 6);
  });

  it('reports a trigger on the last closed bar, then counts the bars since', () => {
    const fired = daily(103);
    expect(mod.boardRow(turtle, fired, now(fired))).toMatchObject({ state: 'trigger', side: 'BUY', barsAgo: 0, price: 103 });
    const later = daily(103, 102.5, 102.8);
    const row = mod.boardRow(turtle, later, now(later));
    expect(row).toMatchObject({ state: 'waiting', side: 'BUY', barsAgo: 2, lastAt: fired.at(-1).time });
    expect(row.level).toBeCloseTo(103.3, 6); // back under the breakout bar's high
  });

  it('does not read a bar that is still forming, or a side the book does not trade', () => {
    const bars = daily(103);
    expect(mod.boardRow(turtle, bars, (bars.at(-1).time + day / 2) * 1000)).toMatchObject({ state: 'waiting', barsAgo: null });
    expect(mod.boardRow({ setup: 'donchian55', directions: ['bear'] }, bars, now(bars))).toMatchObject({ state: 'waiting', barsAgo: null });
    expect(mod.boardRow(turtle, bars.slice(0, 100), now(bars))).toEqual({ state: 'nodata' });
    // A closed bar after a weekend gap is read: the spacing is not taken from that gap.
    const gapped = bars.map((b, i) => (i === bars.length - 1 ? { ...b, time: b.time + 2 * day } : b));
    expect(mod.boardRow(turtle, gapped, (gapped.at(-1).time + day + 60) * 1000)).toMatchObject({ state: 'trigger', barsAgo: 0 });
  });
});

describe('the playbook', () => {
  it('trades the tested rule where the study supports one, and the read elsewhere', () => {
    expect(mod.deskBook('XAU/USD', '1D')).toMatchObject({ origin: 'playbook', book: { setup: 'donchian55', directions: ['bull'] } });
    expect(mod.deskBook('BTC/USD', '1D').origin).toBe('playbook');
    expect(mod.deskBook('XAU/USD', '15m')).toMatchObject({ origin: 'read', book: { setup: 'read' } });
    expect(mod.deskBook('EUR/USD', '1D').origin).toBe('read');
    const mine = { name: 'x', setup: 'keltner' };
    expect(mod.deskBook('XAU/USD', '1D', mine)).toEqual({ book: mine, origin: 'strategy' });

    const up = mod.proposeSignal(plantBreakout('XAU/USD', '1D', 1), '1D');
    expect(up).toMatchObject({ side: 'LONG', kind: 'donchian55', rr: 2.5, rule: { origin: 'playbook' } });
    expect(up.slPips).toBeCloseTo(2 * up.atrPips, 0);
    // The study found shorting gold loses: a downside break is not traded.
    expect(mod.proposeSignal(plantBreakout('XAU/USD', '1D', -1), '1D')).toMatchObject({ side: 'WAIT', why: 'setup' });
  });

  it('says what the study found for a market', async () => {
    mod.resetSignalBook();
    plantTrend('EUR/USD', '15m', 1);
    expect((await mod.generateAiSignal('EUR/USD', '15m', null)).note).toContain('No rule tested has an edge on EUR/USD');
    plantTrend('XAU/USD', '15m', 1);
    expect((await mod.generateAiSignal('XAU/USD', '15m', null)).note).toContain('The one that does is on 1D');
  });

  it('scans every rule on an instrument, long and short apart, best first', async () => {
    const s = plantTrend('EUR/USD', '1H', 1, { n: 900 });
    engine.backtestLoader = async () => ({ candles: s.candlesByTf.get('1H'), source: 'dukascopy' });
    try {
      const seen = [];
      const rows = await mod.researchScan('EUR/USD', { tfs: ['1H'], onProgress: (done, total) => seen.push([done, total]) });
      expect(rows).toHaveLength(mod.SCAN_SETUPS.length * 2);
      expect(seen.at(-1)).toEqual([rows.length, rows.length]);
      expect(rows.map((r) => r.t)).toEqual([...rows.map((r) => r.t)].sort((a, b) => b - a));
      expect(rows[0]).toMatchObject({ side: 'LONG', tf: '1H', source: 'dukascopy' }); // a planted uptrend pays the long side
      expect(rows.find((r) => r.setup === 'read' && r.side === 'SHORT').count).toBe(0);
      expect(mod.scanNote(rows)).toContain(`${rows.length} results tried`);
      // A row saved as a book trades the rule, timeframe and side it was tested on.
      const { normalizeStrategy } = await import('../src/data/strategyBook');
      expect(mod.scanOffers(rows).every((r) => r.verdict === 'passing' && r.setup !== 'read')).toBe(true);
      for (const [side, dirs] of [['LONG', ['bull']], ['SHORT', ['bear']]]) {
        for (const r of rows.filter((x) => x.side === side && x.setup !== 'read')) {
          const book = normalizeStrategy(mod.scanBook('EUR/USD', r, rows.length));
          expect(book).toMatchObject({ pair: 'EUR/USD', timeframes: ['1H'], setup: r.setup, rr: r.rr, directions: dirs, origin: 'market', sweepTrials: rows.length, armed: false, backtest: null });
        }
      }
    } finally { engine.backtestLoader = null; }
    engine.backtestLoader = null;
    await expect(mod.researchScan('EUR/USD')).rejects.toThrow('not connected');
  });
});

describe('a signal\'s track record', () => {
  it('replays the read with live costs and names a clear loser', () => {
    const s = plantTrend('EUR/USD', '15m', 1, { n: 1200 });
    const r = mod.recordOf('EUR/USD', s.candlesByTf.get('15m'), { setup: 'read' }, 2.5);
    expect(r.count).toBeGreaterThan(0);
    expect(r.avgR).toBeGreaterThan(0); // a planted one-way trend pays a trend rule
    expect(mod.recordText(r)).toContain('R a trade after costs');
    expect(mod.recordText(null)).toContain('not ready');
    expect(r.held.count).toBeGreaterThan(0); // the last 30% of the history, reported apart
    expect(mod.recordText({ ...r, count: 80, avgR: -0.4, verdict: 'losing' })).toContain('clearly loses');
  });

  it('turns a proposal into a WAIT where the rule has clearly lost', async () => {
    plantTrend('EUR/USD', '15m', 1);
    mod.resetSignalBook();
    // A history where every trend entry fails: up-legs that collapse.
    const bars = [];
    let p = 1.08;
    for (let i = 0; i < 3000; i++) {
      const up = i % 40 < 30;
      const open = p;
      p += (up ? (i % 3 === 2 ? -0.0002 : 0.0004) : -0.0022);
      bars.push({ time: 1_700_000_000 + i * 900, open, close: p, high: Math.max(open, p) + 0.0001, low: Math.min(open, p) - 0.0001, volume: 1 });
    }
    engine.backtestLoader = async () => ({ candles: bars });
    try {
      const rec = await mod.signalRecord('EUR/USD', '15m', { setup: 'read' }, 2.5);
      const out = await mod.generateAiSignal('EUR/USD', '15m', null);
      if (rec.verdict === 'losing') expect(out).toMatchObject({ side: 'WAIT', why: 'record', vetoed: 'LONG' });
      else expect(out.side).toBe('LONG');
      expect(out.record).toEqual(rec);
    } finally { engine.backtestLoader = null; mod.resetSignalBook(); }
  });
});

describe('Qwen signal adapter', () => {
  it('returns the engine signal quickly when the model is slow', async () => {
    seedStorage({
      pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100',
      aiProvider: 'ollama', aiModel: 'qwen3-vl:8b', aiBaseUrl: 'http://localhost:11434/v1',
    });
    vi.stubGlobal('fetch', vi.fn((_url, init = {}) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')));
    })));
    try {
      plantTrend('EUR/USD', '15m', 1);
      const out = await mod.generateAiSignal('EUR/USD', '15m', null, { fast: true });
      expect(out.simulated).toBe(true);
      expect(out.fastFallback).toBe(true);
      expect(out.side).toBe('LONG'); // the rules' proposal stands, unreviewed
      expect(out.aiError).toContain('unreviewed');
    } finally {
      vi.unstubAllGlobals();
      const state = engine.getState('EUR/USD');
      state.detail = null;
      state.detailTick = -1;
      seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    }
  });

  it('shows the model the news read for the instrument, and keeps it on the signal', async () => {
    seedStorage({
      pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100',
      aiProvider: 'ollama', aiModel: 'qwen3-vl:8b', aiBaseUrl: 'http://localhost:11434/v1',
    });
    const news = { bias: -0.4, upcoming: [{ currency: 'USD', title: 'CPI m/m', inMinutes: 20 }], recent: [] };
    const asked = [];
    engine.newsContextFor = (symbol, aheadSec) => { asked.push([symbol, aheadSec]); return news; };
    let sent;
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      sent = JSON.parse(JSON.parse(init.body).messages[1].content.split('\n\n/no_think')[0]);
      return { ok: true, json: async () => ({ message: { content: JSON.stringify({ decision: 'WAIT', reasons: ['CPI due in 20 min'] }) } }) };
    }));
    try {
      plantTrend('EUR/USD', '15m', 1);
      const out = await mod.generateAiSignal('EUR/USD', '15m');
      expect(asked).toEqual([['EUR/USD', 3600]]); // two 15m bars, floored at an hour
      expect(sent.news).toEqual(news);
      expect(out).toMatchObject({ side: 'WAIT', why: 'model', vetoed: 'LONG', news });
    } finally {
      vi.unstubAllGlobals();
      delete engine.newsContextFor;
      const state = engine.getState('EUR/USD');
      state.detail = null;
      state.detailTick = -1;
      seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    }
  });

  it('routes Qwen3-VL 8B through native CPU-only ChatML', async () => {
    seedStorage({
      pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100',
      aiProvider: 'ollama', aiModel: 'qwen3-vl:8b', aiBaseUrl: 'http://localhost:11434/v1',
    });
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return {
        ok: true,
        json: async () => ({
          message: {
            content: JSON.stringify({ decision: 'TAKE', reasons: ['RSI 58 agrees'], summary: 'Trend intact.' }),
          },
        }),
      };
    }));
    try {
      plantTrend('EUR/USD', '15m', 1);
      const out = await mod.generateAiSignal('EUR/USD', '15m');
      expect(out.simulated).toBe(false);
      expect(out).toMatchObject({ side: 'LONG', summary: 'Trend intact.' });
      expect(JSON.parse(calls[0].body.messages[1].content.split('\n\n/no_think')[0]).proposal).toMatchObject({ side: 'LONG', rule: 'Desk read' });
      expect(calls[0].url).toBe('http://localhost:11434/api/chat');
      expect(calls[0].body).toMatchObject({
        model: 'qwen3-vl:8b', raw: true, think: false, format: 'json',
        options: { num_gpu: 0, use_mmap: true, temperature: 0.2 },
      });
      expect(calls[0].body.messages.at(-1)).toEqual({
        role: 'assistant', content: '<think>\n\n</think>\n\n',
      });
      expect(calls[0].body.messages[1].content).toContain('\n\n/no_think');
    } finally {
      vi.unstubAllGlobals();
      const state = engine.getState('EUR/USD');
      state.detail = null;
      state.detailTick = -1;
      seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    }
  });
});

// A signal's trade is closed by the engine (its tick checks TP/SL on the live
// price), then tickSignals hands the result to the signal: the app's order.
const settle = async () => { engine.tick(); await mod.tickSignals(); };

describe('active signal lifecycle', () => {
  beforeEach(() => {
    for (const sig of [...mod.activeSignals()]) mod.discardSignal(sig.id);
  });

  it('stores one tradable signal per symbol, skips WAIT and blocks replacement', async () => {
    expect(mod.saveSignal({ side: 'WAIT', sl: null, tp: null, symbol: 'US100' }, 'ai')).toBeNull();

    const s = engine.getState('US100');
    const first = mod.saveSignal(sigResult('US100', 'LONG', s.mid, 1000, 1000), 'ai');
    const blocked = mod.saveSignal(sigResult('US100', 'SHORT', s.mid, 1000, 1000), 'my');
    mod.saveSignal(sigResult('XAU/USD', 'LONG', engine.getState('XAU/USD').mid, 1000, 1000), 'ai');

    expect(blocked).toBeNull();
    expect(mod.activeSignals()).toHaveLength(2);
    expect(mod.activeSignalFor('US100').id).toBe(first.id);
    expect(mod.activeSignalFor('US100').side).toBe('LONG');
    expect(mod.activeSignalFor('US100').mode).toBe('ai');
    expect(first.lastPrice).toBeCloseTo(s.mid, 8);
    expect(await mod.generateAiSignal('US100', '15m', null, { fast: true })).toBeNull();
    expect(JSON.parse(localStorage.getItem('fxorbit-signals')).active).toHaveLength(2);
  });

  it('blocks signal generation and storage while a real trade is open', async () => {
    engine.setTvLive('EUR/USD', true);
    const s = engine.getState('EUR/USD');
    const trade = engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 20, tpPips: 50 });
    expect(trade).not.toBeNull();
    expect(await mod.generateAiSignal('EUR/USD', '15m', null, { fast: true })).toBeNull();
    expect(mod.saveSignal(sigResult('EUR/USD', 'LONG', s.mid, 20, 50), 'ai')).toBeNull();
    expect(mod.activeSignalFor('EUR/USD')).toBeNull();
    engine.closeTrade(trade, trade.entry, 'cleanup');
  });

  it('pauses new signals and regeneration but still closes an active signal at TP', async () => {
    const st = engine.getState('US100');
    st.score = 2;
    const plan = mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai');
    stopTradingForToday();
    try {
      expect(mod.saveSignal(sigResult('EUR/USD', 'LONG', engine.getState('EUR/USD').mid, 20, 50), 'ai')).toBeNull();
      expect(await mod.generateAiSignal('EUR/USD', '15m', null, { fast: true })).toBeNull();

      st.mid = plan.tp;
      await settle();
      expect(mod.recentOutcomes(10).find((o) => o.id === plan.id)).toMatchObject({ status: 'tp', pips: 80 });
      expect(mod.activeSignalFor('US100')).toBeNull();
    } finally {
      resumeTrading();
    }
  });

  it('closes a signal manually at the live mark and books the realized P&L without regenerating', async () => {
    const st = engine.getState('US100');
    const plan = mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai');
    const exit = plan.entry + 5 * st.pip;
    engine.applyTvTick('US100', { price: exit });

    const closed = await mod.closeSignalManually(plan.id);
    expect(closed).toMatchObject({ id: plan.id, status: 'manual', exitPrice: exit, pips: 5 });
    expect(mod.activeSignalFor('US100')).toBeNull();
    expect(engine.getTrades().find((t) => t.id === plan.id)).toMatchObject({ status: 'closed', exitReason: 'Manual Close', pips: 5 });
  });

  it('refuses to manually close a signal without a live or retained mark', async () => {
    const st = engine.getState('US100');
    const plan = mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai');
    delete plan.lastPrice;
    engine.setTvLive('US100', false);
    st.lastLiveMid = null;
    try {
      expect(await mod.closeSignalManually(plan.id)).toBeNull();
      expect(mod.activeSignalFor('US100')?.id).toBe(plan.id);
      expect(mod.recentOutcomes(10).find((o) => o.id === plan.id)).toBeUndefined();
    } finally {
      engine.setTvLive('US100', true);
      mod.discardSignal(plan.id);
    }
  });

  it('keeps a signal open while price stays between SL and TP', async () => {
    const before = mod.activeSignals().length;
    const outcomesBefore = mod.recentOutcomes(50).filter((o) => o.symbol === 'US100').length;
    await settle();
    expect(mod.activeSignals()).toHaveLength(before);
    expect(mod.recentOutcomes(50).filter((o) => o.symbol === 'US100')).toHaveLength(outcomesBefore);
  });

  it('closes a LONG at TP, records the outcome and reads again only after the next bar closes', async () => {
    mod.resetSignalBook();
    const st = plantTrend('XAU/USD', '15m', 1);
    const plan = sigResult('XAU/USD', 'LONG', st.mid, 50, 80);
    const saved = mod.saveSignal(plan, 'ai');
    const oldId = saved.id;

    move(st, plan.tp + 10 * st.pip); // gap through take profit
    await settle();

    const hit = mod.recentOutcomes(10).find((o) => o.symbol === 'XAU/USD' && o.status === 'tp');
    expect(hit).toBeDefined();
    expect(hit.pips).toBe(80);
    expect(hit.exitPrice).toBeCloseTo(saved.tp, 6); // a target is a limit: filled at its level
    const booked = engine.getTrades().find((t) => t.id === oldId);
    expect(booked).toMatchObject({ status: 'closed', exitReason: 'TP Hit', pips: 80, source: 'Trade Signal' });
    expect(booked.pnl).toBeGreaterThan(0);
    const tradeCount = engine.getTrades().length;
    expect(mod.syncSignalOutcomes()).toBe(0);
    expect(engine.getTrades()).toHaveLength(tradeCount);

    // No instant re-entry: the bars are the ones that produced the last trade.
    expect(mod.activeSignalFor('XAU/USD')).toBeNull();
    expect(mod.pendingSignals().map((p) => p.symbol)).toEqual(['XAU/USD']);
    expect(mod.reentryHold('XAU/USD', '15m')).toContain('next read comes when the bar closes');
    expect((await mod.generateAiSignal('XAU/USD', '15m', null)).why).toBe('discipline');
    await mod.tickSignals();
    expect(mod.activeSignalFor('XAU/USD')).toBeNull();

    vi.setSystemTime(new Date(Date.now() + 16 * 60e3)); // a 15m bar has closed since
    plantTrend('XAU/USD', '15m', 1);
    await mod.tickSignals();
    const next = mod.activeSignalFor('XAU/USD');
    expect(next).not.toBeNull();
    expect(next.id).not.toBe(oldId);
    expect(next.entry).toBeCloseTo(engine.getState('XAU/USD').mid + st.spread * st.pip, 6); // a long pays the spread
    expect(next.context).toMatchObject({ setup: 'read', origin: 'rules', tf: '15m' });
    expect(mod.pendingSignals()).toEqual([]);
  });

  it('counts an open signal\'s loss toward the daily loss limit', () => {
    const st = engine.getState('EUR/USD');
    const { mid, lastLiveMid } = st;
    const before = engine.dailyResult().open;
    const plan = sigResult('EUR/USD', 'LONG', st.mid, 40, 80);
    const sig = mod.saveSignal(plan, 'ai');
    expect(sig).not.toBeNull();
    st.mid = sig.entry - 20 * st.pip;
    st.lastLiveMid = st.mid;
    try {
      expect(engine.dailyResult().open).toBeLessThan(before);
    } finally {
      mod.discardSignal(sig.id);
      Object.assign(st, { mid, lastLiveMid });
    }
  });

  it('widens an AI stop that sits inside the spread, keeping the R:R', () => {
    const st = engine.getState('EUR/USD');
    const plan = sigResult('EUR/USD', 'LONG', st.mid, st.spread / 2, st.spread);
    const sig = mod.saveSignal(plan, 'ai');
    expect(sig.slPips).toBeCloseTo(2 * st.spread, 6);
    expect((sig.entry - sig.sl) / st.pip).toBeCloseTo(2 * st.spread, 6);
    expect((sig.tp - sig.entry) / (sig.entry - sig.sl)).toBeCloseTo(2, 6);
    mod.discardSignal?.(sig.id);
  });

  it('fills a SHORT stop at its level after the signal went unmarked for a while', async () => {
    const st = engine.getState('EUR/USD');
    st.score = -2;
    const plan = sigResult('EUR/USD', 'SHORT', st.mid, 40, 60);
    const sig = mod.saveSignal(plan, 'ai');
    // Laptop asleep for two hours: the engine last checked the signal's trade then.
    engine.getTrades().find((t) => t.id === sig.id).checkedAt = Date.now() - 2 * 3600_000;
    const live = mod.activeSignalFor('EUR/USD');
    st.mid = plan.sl + 300 * st.pip; // price far past the stop on wake
    await settle();
    const hit = mod.recentOutcomes(10).find((o) => o.id === sig.id || o.symbol === 'EUR/USD' && o.status === 'sl');
    expect(hit.exitPrice).toBeCloseTo(live.sl, 6);
  });

  it('closes a SHORT at SL and books the loss', async () => {
    mod.resetSignalBook();
    const st = plantTrend('EUR/USD', '15m', -1);
    const plan = sigResult('EUR/USD', 'SHORT', st.mid, 40, 60);
    const oldId = mod.saveSignal(plan, 'ai').id;

    move(st, plan.sl + 10 * st.pip); // gap through the stop
    await settle();

    // A stop is a market order: the 10-pip gap is lost on top of the planned 40,
    // and the short sold at the bid, so the spread is lost too.
    const lost = -(50 + st.spread);
    const hit = mod.recentOutcomes(10).find((o) => o.symbol === 'EUR/USD' && o.status === 'sl');
    expect(hit).toBeDefined();
    expect(hit.pips).toBeCloseTo(lost, 1);
    const booked = engine.getTrades().find((t) => t.id === oldId);
    expect(booked).toMatchObject({ status: 'closed', exitReason: 'SL Hit', source: 'Trade Signal' });
    expect(booked.pips).toBeCloseTo(lost, 1);
    expect(booked.pnl).toBeLessThan(0);
    expect(mod.activeSignalFor('EUR/USD')).toBeNull(); // no re-entry on the bar that stopped it
    expect(mod.pendingSignals()).toHaveLength(1);
  });

  it('stops reading an instrument after two stops in a row on one day', async () => {
    mod.resetSignalBook();
    const st = plantTrend('EUR/USD', '15m', -1);
    const before = new Set(engine.getTrades().map((t) => t.id));
    for (let k = 0; k < 2; k++) {
      const plan = sigResult('EUR/USD', 'SHORT', st.mid, 40, 60);
      expect(mod.saveSignal(plan, 'ai')).not.toBeNull();
      move(st, plan.sl + st.pip);
      await settle();
      vi.setSystemTime(new Date(Date.now() + 16 * 60e3));
      plantTrend('EUR/USD', '15m', -1);
      if (k === 0) { await mod.tickSignals(); const again = mod.activeSignalFor('EUR/USD'); if (again) mod.discardSignal(again.id); }
    }
    await mod.tickSignals();
    expect(mod.activeSignalFor('EUR/USD')).toBeNull();
    expect(mod.pendingSignals()).toEqual([]);
    expect(mod.reentryHold('EUR/USD', '15m')).toContain('2 stops in a row');
    const out = await mod.generateAiSignal('EUR/USD', '15m', null);
    expect(out).toMatchObject({ side: 'WAIT', why: 'discipline' });
    vi.setSystemTime(new Date(Date.now() + 24 * 3600e3)); // the next UTC day
    plantTrend('EUR/USD', '15m', -1);
    expect(mod.reentryHold('EUR/USD', '15m')).toBeNull();
    mod.resetSignalBook();
    // Its two losses must not trip the daily loss limit for the tests after it.
    engine.trades = engine.trades.filter((t) => before.has(t.id));
    engine.tradesVersion += 1;
    resumeTrading();
  });

  it('closes an FX signal at the weekend close, books live P&L and does not regenerate', async () => {
    vi.setSystemTime(new Date('2026-10-09T20:59:00Z'));
    const st = engine.getState('US100');
    const plan = mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai');
    const exit = plan.entry + 12 * st.pip;
    engine.applyTvTick('US100', { price: exit });
    const tradesBefore = engine.getTrades().length;

    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    await settle();

    const hit = mod.recentOutcomes(10).find((o) => o.id === plan.id);
    expect(hit).toMatchObject({ status: 'weekend', exitPrice: exit, pips: 12 });
    const booked = engine.getTrades().find((t) => t.id === plan.id);
    expect(booked).toMatchObject({ status: 'closed', exitReason: 'Weekend Close', pips: 12, source: 'Trade Signal' });
    expect(booked.pnl).toBeGreaterThan(0);
    expect(mod.activeSignalFor('US100')).toBeNull();
    expect(engine.getTrades()).toHaveLength(tradesBefore); // its trade was booked when the signal was saved
  });

  it('blocks new FX signals and generation throughout the weekend', async () => {
    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    const st = engine.getState('US100');
    expect(mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai')).toBeNull();
    expect(await mod.generateAiSignal('US100', '15m', null, { fast: true })).toBeNull();
    expect(mod.activeSignalFor('US100')).toBeNull();
  });

  it('turns a signal saved before signals opened trades into its trade', async () => {
    const st = engine.getState('US100');
    const plan = mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai');
    // Legacy: saved before signals opened their own trade.
    delete plan.trade;
    engine.trades = engine.trades.filter((t) => t.id !== plan.id);
    const ready = engine.bookReady;
    engine.bookReady = false; // the archive is still loading: wait, an id may be in it
    await mod.tickSignals();
    expect(engine.getTrades().some((t) => t.id === plan.id)).toBe(false);
    engine.bookReady = ready;
    await mod.tickSignals();
    expect(engine.getTrades().find((t) => t.id === plan.id)).toMatchObject({ status: 'open', source: 'Trade Signal', entry: plan.entry, sl: plan.sl });
    expect(mod.activeSignalFor('US100')).toMatchObject({ id: plan.id, trade: true });
    mod.discardSignal(plan.id);
  });

  it('closes at the retained live mark when the feed disconnects before the weekend', async () => {
    vi.setSystemTime(new Date('2026-10-09T20:59:00Z'));
    const st = engine.getState('XAU/USD');
    const plan = mod.saveSignal(sigResult('XAU/USD', 'SHORT', st.mid, 50, 80), 'ai');
    const exit = plan.entry - 12 * st.pip;
    engine.applyTvTick('XAU/USD', { price: exit });
    await settle(); // retain Friday's live mark on the signal
    expect(plan.lastPrice).toBe(exit);
    engine.setTvLive('XAU/USD', false); // the engine keeps the last real price (lastLiveMid)

    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    await settle();

    const hit = mod.recentOutcomes(10).find((o) => o.id === plan.id);
    expect(hit).toMatchObject({ status: 'weekend', exitPrice: exit, pips: 12 });
    expect(mod.activeSignalFor('XAU/USD')).toBeNull();
    engine.setTvLive('XAU/USD', true);
  });

  it('keeps crypto signals on the normal TP/SL cycle during the weekend', async () => {
    vi.setSystemTime(new Date('2026-10-10T16:00:00Z'));
    engine.applyUniverse(['US100', 'XAU/USD', 'EUR/USD', 'BTC/USD']);
    engine.setTvLive('BTC/USD', true);
    const st = engine.getState('BTC/USD');
    const plan = mod.saveSignal(sigResult('BTC/USD', 'LONG', st.mid, 150, 400), 'ai');
    st.mid = plan.tp + st.pip;
    st.lastLiveMid = st.mid;

    await settle();

    const hit = mod.recentOutcomes(10).find((o) => o.id === plan.id);
    expect(hit).toMatchObject({ status: 'tp', pips: 400 });
    expect(engine.getTrades().find((t) => t.id === plan.id)?.exitReason).toBe('TP Hit');
    engine.applyUniverse(['US100', 'XAU/USD', 'EUR/USD']);
  });

  it('reports live pips and the entry-to-target fraction', () => {
    const st = engine.getState('US100');
    const entry = st.mid;
    const sig = mod.saveSignal(sigResult('US100', 'LONG', entry, 20, 20), 'ai');
    st.mid = sig.entry + 10 * st.pip; // halfway from the fill to the target
    st.lastLiveMid = st.mid; // as the feed would have sent it

    const prog = mod.signalProgress(mod.activeSignalFor('US100'));
    expect(prog.pips).toBeCloseTo(10, 1);
    expect(prog.frac).toBeCloseTo(0.5, 5);

    st.mid = entry; // restore so later ticks stay between levels
    st.lastLiveMid = null;
  });
});

describe('strategy reward:risk', () => {
  it('reads the R:R a strategy writes in its own rules', async () => {
    const { strategyRewardRisk, rrLabel } = await import('../src/utils/riskReward.js');
    expect(strategyRewardRisk('Take profit at 1:4.5 risk to reward')).toBe(4.5);
    expect(strategyRewardRisk('Target 4.5R from the sweep wick')).toBe(4.5);
    expect(strategyRewardRisk('R:R 1:3 minimum')).toBe(3);
    expect(strategyRewardRisk('Use a risk-reward ratio of 3')).toBe(3);
    expect(strategyRewardRisk('Move SL to break-even at 1:1 R, final target 1:4.5')).toBe(4.5);
    expect(strategyRewardRisk({ riskRules: ['Stop beyond the wick', 'TP 1 : 4.5'] })).toBe(4.5);
    expect(strategyRewardRisk({ name: 'X', rules: 'Risk 0.5–1% of equity per trade; daily loss cap of 3%' })).toBeNull();
    expect(strategyRewardRisk('Exit the target at 11:30 London time')).toBeNull();
    expect(strategyRewardRisk('Take profit at 2.4× ATR(14)')).toBeNull();
    expect(strategyRewardRisk('')).toBeNull();
    // a position fraction is no ratio; a slash ratio with R:R words still is
    expect(strategyRewardRisk('Close 1/2 at the first target, TP at 1:1.5')).toBe(1.5);
    expect(strategyRewardRisk('Close 1/2 at the first target')).toBeNull();
    expect(strategyRewardRisk('Target 1/3 R:R')).toBe(3);
    expect(strategyRewardRisk('R:R 1/3 minimum')).toBe(3);
    expect(strategyRewardRisk('Risk-reward ratio of 1/4.5')).toBe(4.5);
    expect(rrLabel(4.5)).toBe('1:4.5');
    expect(rrLabel(2.5)).toBe('1:2.5');
  });

  it('builds the engine signal at the strategy R:R', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    mod.resetSignalBook();
    plantTrend('XAU/USD', '15m', 1);
    const plain = await mod.generateAiSignal('XAU/USD', '15m', null);
    expect(plain).toMatchObject({ simulated: true, side: 'LONG' });
    expect(plain.rr).toBeCloseTo(mod.DEFAULT_RR, 1);
    plantBreakout('XAU/USD', '15m', 1);
    const booked = await mod.generateAiSignal('XAU/USD', '15m', { name: 'Range break', rules: 'Buy the breakout. TP at 1:4.5 risk to reward', setup: 'breakout' });
    expect(booked).toMatchObject({ side: 'LONG', kind: 'breakout' });
    expect(booked.note).toBeUndefined(); // the study's note goes with the desk's own pick only
    expect(booked.rr).toBeCloseTo(4.5, 2);
    expect(booked.tpPips / booked.slPips).toBeCloseTo(4.5, 1);
  });
});

describe('reversal signals', () => {
  const plantSweep = (symbol, tf) => {
    const s = engine.getState(symbol);
    const bars = engine.getCandles(symbol, tf);
    const p = s.mid;
    const step = bars[1].time - bars[0].time;
    const t0 = bars[bars.length - 1].time;
    bars.length = 0;
    // A quiet range, then a bar that runs the range high and closes back inside,
    // then the bar now forming.
    for (let i = 0; i < 30; i++) {
      bars.push({ time: t0 - (31 - i) * step, open: p * 0.9998, high: p * 1.001, low: p * 0.998, close: p * 1.0002, volume: 100 });
    }
    bars.push({ time: t0 - step, open: p * 1.0008, high: p * 1.004, low: p * 0.9992, close: p * 0.9995, volume: 300 });
    bars.push({ time: t0, open: p * 0.9995, high: p * 0.9998, low: p * 0.9993, close: p * 0.9996, volume: 50 });
    s.liveTfs.add(tf); // planted as real bars: a live symbol never reads the walk
    return s;
  };

  it('signals SHORT on a swept high, with the stop beyond the sweep', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    mod.resetSignalBook();
    const s = plantSweep('XAU/USD', '5m');
    const sig = await mod.generateAiSignal('XAU/USD', '5m', { name: 'Sweep', rules: 'Fade the liquidity sweep', setup: 'reversal' });
    expect(sig.kind).toBe('reversal');
    expect(sig.side).toBe('SHORT');
    expect(sig.reversal).toMatchObject({ side: 'SHORT', kind: 'sweep' });
    expect(sig.sl).toBeGreaterThan(s.mid * 1.004); // beyond the swept extreme
    expect(sig.tp).toBeLessThan(sig.entry);
    expect(sig.reasons[0]).toContain('reversal');
  });

  it('never trades a reversal for a trend book, or with no book: it stops the read instead', async () => {
    mod.resetSignalBook();
    const s = plantTrend('XAU/USD', '1H', 1);
    const bars = s.candlesByTf.get('1H');
    // Two quiet bars under the old high, then a bar that runs it and closes back below.
    const i = bars.length - 2;
    const hi = Math.max(...bars.slice(i - 20, i - 2).map((b) => b.high));
    for (const k of [i - 2, i - 1]) Object.assign(bars[k], { open: hi * 0.999, close: hi * 0.999, high: hi * 0.9994, low: hi * 0.9985 });
    Object.assign(bars[i], { open: hi * 0.999, high: hi * 1.002, low: hi * 0.9985, close: hi * 0.9992 });
    move(s, hi * 0.9992);
    for (const book of [null, { name: 'EMA trend', rules: 'Trade with the 21 EMA trend, buy pullbacks' }]) {
      const sig = await mod.generateAiSignal('XAU/USD', '1H', book);
      expect(sig.reversal?.side).toBe('SHORT');
      expect(sig.side).toBe('WAIT');
    }
  });

  it('keeps the reversal on the stored signal for the badge', () => {
    engine.getState('XAU/USD').lastLiveMid = 2400; // saveSignal needs a live price
    const sig = mod.saveSignal({ ...sigResult('XAU/USD', 'SHORT', 2400, 20, 90), reversal: { side: 'SHORT', kind: 'sweep', label: 'x' } });
    expect(sig.reversal).toMatchObject({ side: 'SHORT' });
  });
});

describe('explicit strategy fields on signals', () => {
  it('uses the book\'s rr field over its text and the default', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    const sig = await mod.generateAiSignal('EUR/USD', '15m', { name: 'B', rules: 'TP at 1:2 risk to reward', rr: 3.5 });
    if (sig.side !== 'WAIT') expect(sig.rr).toBeCloseTo(3.5, 2);
  });

  it('acts on a reversal only for a reversal setup', () => {
    expect(mod.actsOnReversal({ name: 'x', rules: 'Fade the sweep', setup: 'trend' })).toBe(false);
    expect(mod.actsOnReversal({ name: 'x', rules: 'Buy the EMA cross', setup: 'reversal' })).toBe(true);
    expect(mod.actsOnReversal(null)).toBe(false); // no book: the read decides, its record is what is measured
  });
});

describe('signals stay active until TP or SL', () => {
  beforeEach(() => {
    for (const sig of [...mod.activeSignals()]) mod.discardSignal(sig.id);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-12T16:00:00Z')); // Monday, tape open
  });
  afterEach(() => vi.useRealTimers());

  it('ignores elapsed time and legacy expiry fields, then regenerates after TP', async () => {
    const s = engine.getState('EUR/USD');
    s.score = 2;
    const sig = mod.saveSignal(sigResult('EUR/USD', 'LONG', s.mid, 1000, 1000), 'ai');
    expect(sig.expiresAt).toBeUndefined();
    sig.expiresAt = Date.now() - 1000; // legacy records may still carry one

    vi.setSystemTime(new Date(Date.parse('2026-10-12T16:00:00Z') + 30 * 24 * 3600e3));
    s.mid = sig.entry + 7 * engine.pipFor('EUR/USD');
    await settle();
    expect(mod.activeSignalFor('EUR/USD')?.id).toBe(sig.id);
    expect(mod.recentOutcomes(20).find((o) => o.id === sig.id)).toBeUndefined();

    s.mid = sig.tp;
    await settle();
    const out = mod.recentOutcomes(20).find((o) => o.id === sig.id);
    expect(out.status).toBe('tp');
    expect(mod.activeSignalFor('EUR/USD')?.id).not.toBe(sig.id);
  });
});

describe('saving a signal needs a live price', () => {
  it('refuses on the simulated walk and moves levels onto the live price', () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    const st = engine.getState('EUR/USD');
    for (const sig of mod.activeSignals()) if (sig.symbol === 'EUR/USD') mod.discardSignal(sig.id);
    const keep = { tv: st.tv, lastLiveMid: st.lastLiveMid, liveTfs: st.liveTfs };
    try {
      Object.assign(st, { tv: false, lastLiveMid: null, liveTfs: new Set() });
      expect(mod.saveSignal(sigResult('EUR/USD', 'LONG', st.mid, 20, 40), 'ai')).toBeNull();
      // feed dropped after a live price: the stale price is no entry either
      Object.assign(st, { tv: false, lastLiveMid: 1.2 });
      expect(mod.saveSignal(sigResult('EUR/USD', 'LONG', 1.2, 20, 40), 'ai')).toBeNull();

      Object.assign(st, { tv: true, lastLiveMid: 1.2 });
      const sig = mod.saveSignal(sigResult('EUR/USD', 'LONG', 1.1, 20, 40), 'ai');
      const fill = 1.2 + st.spread * st.pip; // a long buys at the ask
      expect(sig.entry).toBeCloseTo(fill, 10);
      expect(sig.sl).toBeCloseTo(fill - 20 * st.pip, 10);
      expect(sig.tp).toBeCloseTo(fill + 40 * st.pip, 10);
      // one position per symbol: no trade on top of the active signal
      expect(engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 20, tpPips: 40 })).toBeNull();
      mod.discardSignal(sig.id);
    } finally {
      Object.assign(st, keep);
    }
  });
});

describe('signal exits read real 1m wicks', () => {
  it('closes at the target when a bar opened after the signal wicks through it', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    const st = engine.getState('EUR/USD');
    for (const sig of mod.activeSignals()) if (sig.symbol === 'EUR/USD') mod.discardSignal(sig.id);
    const keep = { tv: st.tv, lastLiveMid: st.lastLiveMid, liveTfs: st.liveTfs, mid: st.mid };
    try {
      Object.assign(st, { tv: true, lastLiveMid: 1.2, mid: 1.2, liveTfs: new Set(['1m']) });
      const sig = mod.saveSignal(sigResult('EUR/USD', 'LONG', 1.2, 20, 40), 'ai');
      // The feed's 1m bar: the engine checks the signal's trade against its wick.
      const t = (st.candlesByTf.get('1m')?.at(-1)?.time ?? Math.floor(Date.now() / 60_000) * 60) + 60; // the next minute
      engine.applyTvCandle('EUR/USD', '1m', { time: t, open: 1.2, high: sig.tp + st.pip, low: 1.2, close: 1.2, volume: 1 });
      await mod.tickSignals();
      const hit = mod.recentOutcomes(10).find((o) => o.id === sig.id);
      expect(hit).toMatchObject({ status: 'tp', pips: 40 });
      expect(hit.exitPrice).toBeCloseTo(sig.tp, 10);
    } finally {
      Object.assign(st, keep);
      for (const s of mod.activeSignals()) if (s.symbol === 'EUR/USD') mod.discardSignal(s.id);
    }
  });
});

describe('a higher-timeframe bar is not a price', () => {
  // 24 Nov to 13 Dec: signals opened on live prices closed at the catalog seed
  // (gold 2384 against ~3600) when a 15m bar had marked the symbol live before
  // any 1m bar or tick arrived.
  it('never closes a signal at the seed', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    const st = engine.getState('XAU/USD');
    for (const sig of mod.activeSignals()) if (sig.symbol === 'XAU/USD') mod.discardSignal(sig.id);
    const keep = { tv: st.tv, declaredLive: st.declaredLive, lastLiveMid: st.lastLiveMid, liveTfs: st.liveTfs, mid: st.mid, candles: st.candlesByTf.get('15m') };
    try {
      Object.assign(st, { tv: true, lastLiveMid: 3600 });
      const sig = mod.saveSignal(sigResult('XAU/USD', 'LONG', 3600, 20, 40), 'ai');
      expect(sig).not.toBeNull();
      // A fresh page: the feed's first message is a 15m bar; s.mid is the seed.
      engine.setTvLive('XAU/USD', false);
      Object.assign(st, { lastLiveMid: null, mid: 2384.55 });
      const t = Math.floor(Date.now() / 1000 / 900) * 900;
      engine.applyTvCandle('XAU/USD', '15m', { time: t, open: 3600, high: 3601, low: 3599, close: 3600, volume: 1 });
      expect(st.tv).toBe(true);
      expect(engine.lastLivePrice(st)).toBeNull();
      await settle();
      expect(mod.activeSignalFor('XAU/USD')?.id).toBe(sig.id); // still open, no exit at 2384
      mod.discardSignal(sig.id);
    } finally {
      st.candlesByTf.set('15m', keep.candles);
      delete keep.candles;
      Object.assign(st, keep);
    }
  });
});

describe('a signal is a paper trade from the start', () => {
  it('opens one trade, counts it once, and takes its result when the engine closes it', async () => {
    for (const sig of [...mod.activeSignals()]) mod.discardSignal(sig.id);
    const st = engine.getState('US100');
    const sig = mod.saveSignal(sigResult('US100', 'LONG', st.mid, 50, 80), 'ai');
    const t = engine.getTrades().find((x) => x.id === sig.id);
    expect(t).toMatchObject({ status: 'open', source: 'Trade Signal', side: 'BUY', entry: sig.entry, sl: sig.sl, tp: sig.tp });
    expect(engine.openPositions().filter((p) => p.symbol === 'US100')).toHaveLength(1);
    const was = engine.machine;
    engine.machine = 'M-SIG'; // an id now known, the trade from before owners
    await mod.tickSignals();
    expect(t.context.machine).toBe('M-SIG'); // the machine holding the signal owns its trade
    engine.machine = was;
    const booked = engine.getTrades().length;
    engine.applyTvTick('US100', { price: sig.tp });
    await settle();
    expect(t).toMatchObject({ status: 'closed', exitReason: 'TP Hit' });
    expect(mod.recentOutcomes(10).find((o) => o.id === sig.id)).toMatchObject({ status: 'tp', exitPrice: sig.tp, pips: t.pips });
    expect(engine.getTrades().filter((x) => x.id === sig.id)).toHaveLength(1); // not booked a second time
    expect(mod.syncSignalOutcomes()).toBe(0);
    expect(engine.getTrades().length).toBeGreaterThanOrEqual(booked); // the next signal may have opened its own
    for (const s of [...mod.activeSignals()]) mod.discardSignal(s.id);
  });
});
