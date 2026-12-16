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
afterEach(() => vi.useRealTimers());

const pip = 0.0001;
const makeState = (over = {}) => ({
  symbol: 'EUR/USD',
  mid: 1.085,
  pip,
  decimals: 5,
  score: 2,
  confidence: 61,
  rsi: 58.4,
  momentum: 0.021,
  spread: 0.8,
  changePct: 0.12,
  candlesByTf: new Map([['1m', Array.from({ length: 20 }, () => ({ open: 1.085, high: 1.086, low: 1.084, close: 1.085 }))]]),
  ...over,
});
// 20 candles × (high-low)=0.002 → volatility = 20 pips per bar.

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

describe('normalizeSignal', () => {
  it('builds a LONG signal and lifts a thin target to the 2R minimum', () => {
    const out = mod.normalizeSignal({ side: 'LONG', confidence: 72, slPips: 24, tpPips: 40, reasons: ['RSI 58 bullish', 'momentum rising'], summary: 'Momentum supports longs.' }, makeState(), '15m');
    expect(out.side).toBe('LONG');
    expect(out.confidence).toBe(72);
    expect(out.slPips).toBe(24);
    expect(out.tpPips).toBe(48); // 40 was only 1.67R — lifted to the floor
    expect(out.rr).toBeCloseTo(2, 2);
    expect(out.sl).toBeCloseTo(1.085 - 24 * pip, 5);
    expect(out.tp).toBeCloseTo(1.085 + 48 * pip, 5);
  });

  it('defaults the target to 2.5x the stop when the model omits it', () => {
    const out = mod.normalizeSignal({ side: 'LONG', slPips: 20 }, makeState(), '15m');
    expect(out.tpPips).toBeCloseTo(50, 1);
    expect(out.rr).toBeCloseTo(2.5, 2);
  });

  it('mirrors direction for SHORT — sl above entry, tp below', () => {
    const out = mod.normalizeSignal({ side: 'SHORT', slPips: 30, tpPips: 75 }, makeState(), '5m');
    expect(out.sl).toBeCloseTo(1.085 + 30 * pip, 5);
    expect(out.tp).toBeCloseTo(1.085 - 75 * pip, 5);
  });

  it('keeps WAIT as a levelless signal', () => {
    const out = mod.normalizeSignal({ side: 'WAIT', confidence: 30, slPips: 99, tpPips: 99 }, makeState(), '15m');
    expect(out.side).toBe('WAIT');
    expect(out.sl).toBeNull();
    expect(out.tp).toBeNull();
    expect(out.rr).toBeNull();
  });

  it('falls back to the engine score when the side is invalid', () => {
    expect(mod.normalizeSignal({ side: 'buy' }, makeState({ score: 2 }), '15m').side).toBe('LONG');
    expect(mod.normalizeSignal({}, makeState({ score: -2 }), '15m').side).toBe('SHORT');
    expect(mod.normalizeSignal({}, makeState({ score: 0 }), '15m').side).toBe('WAIT');
  });

  it('clamps stops and targets to the instrument volatility', () => {
    const out = mod.normalizeSignal({ side: 'LONG', slPips: 500, tpPips: 5 }, makeState(), '15m');
    expect(out.slPips).toBeLessThanOrEqual(20 * 3.5);
    expect(out.tpPips).toBeGreaterThanOrEqual(out.slPips * 1.1);
  });

  it('clamps confidence and caps reasons at 3', () => {
    const out = mod.normalizeSignal({ side: 'LONG', confidence: 250, reasons: ['a', 'b', 'c', 'd', 'e'] }, makeState(), '15m');
    expect(out.confidence).toBe(99);
    expect(out.reasons).toHaveLength(3);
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
      const out = await mod.generateAiSignal('EUR/USD', '15m', null, { fast: true });
      expect(out.simulated).toBe(true);
      expect(out.fastFallback).toBe(true);
      expect(out.aiError).toContain('Fast mode');
    } finally {
      vi.unstubAllGlobals();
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
            content: JSON.stringify({
              side: 'LONG', confidence: 70, slPips: 20, tpPips: 50,
              reasons: ['RSI 58 bullish', 'momentum rising'], summary: 'Momentum supports longs.',
            }),
          },
        }),
      };
    }));
    try {
      const out = await mod.generateAiSignal('EUR/USD', '15m');
      expect(out.simulated).toBe(false);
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

  it('closes a LONG at TP, records the outcome and regenerates the next signal', async () => {
    const st = engine.getState('XAU/USD');
    st.score = 2; // deterministic LONG for the engine-fallback regeneration
    const plan = sigResult('XAU/USD', 'LONG', st.mid, 50, 80);
    const saved = mod.saveSignal(plan, 'ai');
    const oldId = saved.id;

    st.mid = plan.tp + 10 * st.pip; // gap through take profit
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

    const next = mod.activeSignalFor('XAU/USD');
    expect(next).not.toBeNull();
    expect(next.id).not.toBe(oldId);
    expect(next.entry).toBeCloseTo(st.mid + st.spread * st.pip, 6); // a long pays the spread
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
    const st = engine.getState('EUR/USD');
    st.score = -2; // deterministic SHORT for the regeneration
    const plan = sigResult('EUR/USD', 'SHORT', st.mid, 40, 60);
    const oldId = mod.saveSignal(plan, 'ai').id;

    st.mid = plan.sl + 10 * st.pip; // gap through the stop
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
    expect(mod.activeSignalFor('EUR/USD')).not.toBeNull();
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

  it('sizes a model target from the strategy R:R, not the 2.5 default', () => {
    const out = mod.normalizeSignal({ side: 'LONG', slPips: 20, tpPips: 50 }, makeState(), '15m', { rr: 4.5 });
    expect(out.tpPips).toBeCloseTo(90, 1);
    expect(out.rr).toBe(4.5);
  });

  it('builds the engine signal at the strategy R:R', async () => {
    seedStorage({ pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'US100' });
    const plain = await mod.generateAiSignal('XAU/USD', '15m', null);
    expect(plain.simulated).toBe(true);
    if (plain.side !== 'WAIT') expect(plain.rr).toBeCloseTo(mod.DEFAULT_RR, 1);
    const booked = await mod.generateAiSignal('XAU/USD', '15m', { name: 'Sweep', rules: 'TP at 1:4.5 risk to reward' });
    if (booked.side !== 'WAIT') {
      expect(booked.rr).toBeCloseTo(4.5, 2);
      expect(booked.tpPips / booked.slPips).toBeCloseTo(4.5, 1);
    }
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
    const s = plantSweep('XAU/USD', '5m');
    s.score = 3; // momentum alone would say LONG — the reversal must win
    const sig = await mod.generateAiSignal('XAU/USD', '5m', null);
    expect(sig.side).toBe('SHORT');
    expect(sig.reversal).toMatchObject({ side: 'SHORT', kind: 'sweep' });
    expect(sig.sl).toBeGreaterThan(s.mid * 1.004); // beyond the swept extreme
    expect(sig.tp).toBeLessThan(sig.entry);
    expect(sig.reasons[0]).toContain('reversal');
  });

  it('lets a pure trend book keep its side but still reports the reversal', async () => {
    const s = plantSweep('XAU/USD', '1H');
    s.score = 3;
    const sig = await mod.generateAiSignal('XAU/USD', '1H', { name: 'EMA trend', rules: 'Trade with the 21 EMA trend, buy pullbacks' });
    expect(sig.reversal?.side).toBe('SHORT');
    expect(sig.side).toBe(engine.getDetail(s).side);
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
    expect(mod.actsOnReversal(null)).toBe(true); // AI Best — no book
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
