import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANALYSTS, RADAR_MIN, createDesk, createFacts, createNest, createRadar, createTeam, gate, jsonIn, nestConfig, priceFacts, radarScore } from '../server/team.js';
import { heldBy, teamOrder } from '../src/data/team';

const NOW = Date.UTC(2026, 11, 23, 12);
// 240 hourly bars ending now, drifting up, each 4 wide: ATR(14) is 4.
const bars = (n = 240, step = 3600) => Array.from({ length: n }, (_, i) => {
  const close = 4000 + i;
  return { time: NOW / 1000 - (n - 1 - i) * step, open: close - 1, high: close + 2, low: close - 2, close };
});

describe('the gate', () => {
  const at = { price: 100, atr: 2 };
  const ok = { approve: true, reason: 'fine' };

  it('lets a sound plan through with its reward-to-risk', () => {
    expect(gate({ action: 'BUY', sl: 98, tp: 104 }, ok, at)).toEqual({ action: 'BUY', sl: 98, tp: 104, rr: 2 });
    expect(gate({ action: 'SELL', sl: 103, tp: 94 }, ok, at)).toMatchObject({ action: 'SELL', rr: 2 });
  });

  it('waits on a veto, and on an approval it cannot read', () => {
    expect(gate({ action: 'BUY', sl: 98, tp: 104 }, { approve: false, reason: 'CPI in 20 minutes' }, at)).toEqual({ action: 'WAIT', why: 'Risk manager: CPI in 20 minutes' });
    expect(gate({ action: 'BUY', sl: 98, tp: 104 }, null, at).action).toBe('WAIT');
    expect(gate({ action: 'BUY', sl: 98, tp: 104 }, { approve: 'yes' }, at).action).toBe('WAIT');
  });

  it('refuses a stop on the wrong side, too tight, too wide, or a thin reward', () => {
    expect(gate({ action: 'BUY', sl: 101, tp: 104 }, ok, at).why).toMatch(/wrong side/);
    expect(gate({ action: 'BUY', sl: 99.6, tp: 104 }, ok, at).why).toMatch(/0\.2 ATR/);
    expect(gate({ action: 'BUY', sl: 80, tp: 130 }, ok, at).why).toMatch(/10\.0 ATR/);
    expect(gate({ action: 'BUY', sl: 98, tp: 101 }, ok, at).why).toMatch(/0\.50x/);
    expect(gate({ action: 'BUY', tp: 104 }, ok, at).action).toBe('WAIT'); // no stop at all
    expect(gate(null, ok, at).action).toBe('WAIT');
    expect(gate({ action: 'HOLD' }, ok, at).why).toMatch(/chose to wait/);
  });
});

describe('facts', () => {
  it('works the numbers out in code', () => {
    const f = priceFacts('XAU/USD', '1H', bars(), null, NOW / 1000);
    expect(f.last).toBe(4239);
    expect(f.atr).toBe(4);
    expect(f.text).toContain('Price now 4239');
  });

  it('spends nothing on a closed market', () => {
    expect(() => priceFacts('XAU/USD', '1H', bars(), null, NOW / 1000 + 86400)).toThrow(/looks closed/);
    expect(() => priceFacts('XAU/USD', '1H', bars(10), null, NOW / 1000)).toThrow(/Not enough/);
  });

  it('gives each instrument only its own news, record and positioning', async () => {
    const sec = NOW / 1000;
    const facts = createFacts({
      bars: async () => bars(),
      news: async () => [
        { kind: 'event', feed: 'calendar', time: sec + 1800, title: 'CPI y/y', impact: 'high', currency: 'USD', currencies: ['USD'] },
        { kind: 'event', feed: 'calendar', time: sec + 1800, title: 'BoJ rate', impact: 'high', currency: 'JPY', currencies: ['JPY'] },
        { kind: 'headline', feed: 'rss', time: sec - 600, title: 'Gold slips', impact: 'medium', currencies: ['XAU'] },
        { kind: 'headline', feed: 'social', time: sec - 600, title: 'gold to the moon', impact: 'low', currencies: ['XAU'] },
      ],
      trades: async () => [
        { source: 'Agent Team', status: 'closed', pnl: 50 }, { source: 'Agent Team', status: 'closed', pnl: -20 },
        { source: 'Manual', status: 'open', side: 'BUY', symbol: 'EUR/USD', entry: 1.1, sl: 1.09 },
      ],
      context: async () => ({ positioning: { USD: { net: 1 }, JPY: { net: 2 } }, rates: { USD: { real: 1.2 } } }),
      leaks: () => 'none found',
    }, () => NOW);
    const f = await facts('XAU/USD', '1H');
    expect(f.calendar).toContain('CPI y/y');
    expect(f.calendar).not.toContain('BoJ');
    expect(f.headlines).toContain('Gold slips');
    expect(f.headlines).not.toContain('moon');
    expect(f.social).toContain('moon');
    expect(f.macro).toContain('"USD"');
    expect(f.macro).not.toContain('JPY');
    expect(f.record).toContain('closed trades: 2, won 1, net P&L 30.00');
    expect(f.record).toContain('BUY EUR/USD');
  });
});

describe('a decision', () => {
  const facts = async () => ({ price: { last: 100, atr: 2, text: 'bars' }, quant: 'q', macro: 'm', calendar: 'c', headlines: 'h', social: 's', record: 'r' });
  // Answers by role: the system text names it.
  const desk = (answers, seen = []) => async ({ model, system, content }) => {
    seen.push({ model, system, content });
    const role = Object.keys(answers).find((k) => system.includes(`You are the ${k}`));
    const a = answers[role ?? 'analyst'];
    if (a instanceof Error) throw a;
    return a;
  };
  const base = { analyst: 'Up.\nLEAN: LONG', 'bull researcher': 'Buy it.', 'bear researcher': 'Sell it.' };

  it('runs analysts, both sides, the trader and the risk manager, then writes it to memory', async () => {
    const seen = [];
    const notes = [];
    const decide = createTeam({
      facts, now: () => NOW,
      memory: { recall: async () => '- Gold: do not buy into CPI', record: async (d) => { notes.push(d); } },
      ask: desk({ ...base, trader: 'Plan: {"action":"BUY","sl":97,"tp":106,"confidence":70,"rationale":"trend"}', 'risk manager': '{"approve":true,"reason":"clear calendar"}' }, seen),
    });
    const steps = [];
    const d = await decide({ symbol: 'XAU/USD', tf: '1H' }, (s) => steps.push(s));
    expect(d).toMatchObject({ action: 'BUY', sl: 97, tp: 106, rr: 2, confidence: 70, price: 100, symbol: 'XAU/USD' });
    expect(seen).toHaveLength(9);
    expect(d.reports.map((r) => r.id)).toEqual(ANALYSTS.map((a) => a.id));
    expect(steps).toEqual(['Gathering facts', 'Analysts', 'Bull and bear', 'Trader', 'Risk manager']);
    expect(seen.find((q) => q.system.includes('You are the trader')).content).toContain('do not buy into CPI');
    expect(notes).toEqual([d]);
  });

  it('waits on a veto, and does not ask the risk manager about a wait', async () => {
    const veto = await createTeam({ facts, ask: desk({ ...base, trader: '{"action":"SELL","sl":103,"tp":94}', 'risk manager': '{"approve":false,"reason":"NFP in 30 minutes"}' }) })({ symbol: 'XAU/USD', tf: '1H' });
    expect(veto).toMatchObject({ action: 'WAIT', why: 'Risk manager: NFP in 30 minutes' });
    const seen = [];
    const wait = await createTeam({ facts, ask: desk({ ...base, trader: '{"action":"WAIT","rationale":"mixed"}' }, seen) })({ symbol: 'XAU/USD', tf: '1H' });
    expect(wait.action).toBe('WAIT');
    expect(seen).toHaveLength(8);
  });

  it('a risk manager that cannot be reached is a veto; one missing analyst is not the end', async () => {
    const down = await createTeam({ facts, ask: desk({ ...base, trader: '{"action":"BUY","sl":97,"tp":106}', 'risk manager': new Error('timeout') }) })({ symbol: 'XAU/USD', tf: '1H' });
    expect(down.why).toMatch(/could not be reached/);
    const one = await createTeam({ facts, ask: desk({ ...base, 'macro analyst': new Error('timeout'), trader: '{"action":"WAIT"}' }) })({ symbol: 'XAU/USD', tf: '1H' });
    expect(one.reports.find((r) => r.id === 'macro').text).toMatch(/^Unavailable: timeout/);
    await expect(createTeam({ facts, ask: desk({ analyst: new Error('Claude Code is not installed') }) })({ symbol: 'XAU/USD', tf: '1H' })).rejects.toThrow('not installed');
  });

  it('reads JSON out of chatter', () => {
    expect(jsonIn('Sure:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(jsonIn('no')).toBeNull();
  });
});

describe('the full desk (TradingAgents\' pipeline)', () => {
  const facts = async () => ({ price: { last: 100, atr: 2, text: 'bars' }, quant: 'q', macro: 'm', calendar: 'c', headlines: 'h', social: 's', record: 'r' });
  const desk = (answers, seen) => async ({ model, system, content }) => {
    seen.push({ model, system, content });
    return answers[Object.keys(answers).find((k) => system.includes(`You are the ${k}`)) ?? 'analyst'];
  };
  const base = {
    analyst: 'Up [e1].\nLEAN: LONG', 'bull researcher': 'Buy it [e1].', 'bear researcher': 'Sell it.',
    'research manager': '{"rating":"Overweight","rationale":"the bull case held","actions":"buy a pullback"}',
    trader: '{"action":"BUY","sl":97,"tp":106,"confidence":60,"rationale":"trend"}',
  };
  const run = async (answers, seen = []) => ({ d: await createTeam({ facts, now: () => NOW, ask: desk(answers, seen) })({ symbol: 'XAU/USD', tf: '1H', depth: 'full', past: '[2026-12-01 XAU/USD 1H Buy] it fell' }), seen });

  it('debates in turn, judges, trades, debates the risk and lets the portfolio manager rate it', async () => {
    const { d, seen } = await run({ ...base, 'portfolio manager': '{"rating":"Buy","horizon":"2 days","summary":"take it","thesis":"trend and positioning agree"}' });
    expect(seen).toHaveLength(13); // 5 analysts, bull, bear, research manager, trader, 3 risk analysts, portfolio manager
    expect(d).toMatchObject({ action: 'BUY', sl: 97, tp: 106, rating: 'Buy', depth: 'full', horizon: '2 days' });
    expect(d.cases.map((c) => c.id)).toEqual(['bull', 'bear', 'research', 'aggressive', 'conservative', 'neutral', 'pm']);
    expect(seen.find((q) => q.system.includes('You are the bear researcher')).content).toContain('Buy it [e1].'); // the bear answers the bull
    expect(seen.find((q) => q.system.includes('You are the technical analyst')).content).toContain('[e1] bars'); // facts carry their ids
    expect(seen.find((q) => q.system.includes('You are the neutral risk analyst')).content).toContain('Conservative risk analyst');
    expect(seen.find((q) => q.system.includes('You are the portfolio manager')).content).toContain('it fell'); // past decisions reach it
  });
  it('stops the plan when the portfolio manager does not rate its side, and keeps the rating', async () => {
    const { d } = await run({ ...base, 'portfolio manager': '{"rating":"Hold","summary":"CPI in 40 minutes"}' });
    expect(d).toMatchObject({ action: 'WAIT', rating: 'Hold' });
    expect(d.why).toContain('rated it Hold');
    const under = await run({ ...base, 'portfolio manager': '{"rating":"Underweight","summary":"no"}' });
    expect(under.d).toMatchObject({ action: 'WAIT', rating: 'Underweight' });
    const none = await run({ ...base, 'portfolio manager': 'I cannot say.' });
    expect(none.d).toMatchObject({ action: 'WAIT', rating: null });
  });
  it('holds no risk debate when the trader waits', async () => {
    const { d, seen } = await run({ ...base, trader: '{"action":"WAIT","confidence":20,"rationale":"no structure"}' });
    expect(seen).toHaveLength(9);
    expect(d).toMatchObject({ action: 'WAIT', rating: 'Hold' });
  });
});

describe('settling decisions', () => {
  const DAY = 86400;
  const T0 = Date.UTC(2026, 10, 2, 22) / 1000; // a Monday evening stamp: Tuesday's session
  const bars = (closes) => closes.map((close, i) => ({ time: T0 + i * DAY, open: close, high: close, low: close, close }));
  it('scores a decision five sessions on, writes a lesson for a directional one and tells the next run', async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fxo-team-')), 'team.json');
    let clock = (T0 + 0.5 * DAY) * 1000;
    const asked = [];
    const briefs = [];
    const team = async (q) => { briefs.push(q); return { id: `TD-${briefs.length}`, at: clock, symbol: q.symbol, tf: q.tf, action: 'BUY', sl: 1, tp: 3, rating: 'Overweight', rationale: 'trend', reports: [], cases: [] }; };
    const desk = createDesk({ team, file, now: () => clock, daily: async () => bars([100, 101, 102, 103, 104, 105, 111, 120]), ask: async (q) => { asked.push(q); return 'Lesson: the trend held.'; } });
    await desk.start('XAU/USD', '1H');
    expect(await desk.settleDue()).toBe(0); // too early
    clock = (T0 + 7.5 * DAY) * 1000;
    expect(await desk.settleDue()).toBe(1);
    const d = desk.state().decisions[0];
    // Decided during bar 0: the entry is its close (100), the exit the close five sessions later (105).
    expect(d.outcome).toMatchObject({ state: 'settled', sessions: 5, entry: { close: 100 }, exit: { close: 105 }, lesson: 'Lesson: the trend held.' });
    expect(d.outcome.alpha).toBeCloseTo(0.05, 10);
    expect(asked[0].content).toContain('+5.00%');
    expect(desk.state().scoreboard.team).toMatchObject({ settled: 1, directional: { n: 1, hitRate: 1 } });
    await desk.start('XAU/USD', '1H');
    expect(briefs[1].past).toContain('Lesson: the trend held.');
    expect(briefs[1]).toMatchObject({ depth: 'lean' });
  });
});

describe('the desk', () => {
  const file = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'fxorbit-team-')), 'team.json');
  const plan = (symbol, at) => ({ id: `TD-${at}`, at, symbol, tf: '1H', action: 'BUY', sl: 1, tp: 3, reports: [], cases: [] });

  it('keeps decisions and the schedule across a restart, and lets one window take a plan', async () => {
    const f = file();
    const desk = createDesk({ team: async ({ symbol }) => plan(symbol, 1), file: f });
    await desk.start('xau/usd', '1H');
    await expect(desk.start('XAU/USD; rm', '1H')).rejects.toThrow('Unknown instrument');
    expect(desk.setAuto({ on: true, symbols: ['xau/usd', 'bad symbol'], everyMin: 1, tf: '9s' })).toEqual({ on: true, trade: false, radar: false, symbols: ['XAU/USD'], tf: '1H', depth: 'lean', everyMin: 15 });

    expect(desk.take('TD-1')).toBeNull();
    expect(desk.take('TD-1')).toBe('already taken');
    expect(desk.take('TD-1', { tradeId: 'T-9' })).toBeNull();
    expect(desk.take('TD-1', { refused: 'late' })).toMatch(/already reported/);
    expect(desk.take('TD-0')).toBe('no such plan');

    const again = createDesk({ team: async () => null, file: f }).state();
    expect(again.auto.on).toBe(true);
    expect(again.decisions[0].taken).toMatchObject({ tradeId: 'T-9' });
  });

  it('holds an outside desk to three positions, one an instrument, and three losses a day', async () => {
    const clock = Date.UTC(2026, 11, 25, 12);
    let journal = [];
    const desk = createDesk({ team: async () => null, file: file(), now: () => clock, quote: async () => ({ last: 100, atr: 2 }), trades: async () => journal });
    const plan = { symbol: 'EUR/USD', action: 'BUY', sl: 98, tp: 104, rationale: 'Hourly uptrend, pullback to support at 99.' };
    const lost = (closedAt, source = 'Claude Code') => ({ source, status: 'closed', pnl: -0.5, closedAt });
    const open = (symbol) => ({ source: 'Claude Code', status: 'open', symbol });
    journal = [open('EUR/USD')];
    await expect(desk.submit(plan)).rejects.toThrow(/open on EUR\/USD: one an instrument/);
    journal = [open('ETH/USD'), open('BTC/USD'), open('XAU/USD')];
    await expect(desk.submit(plan)).rejects.toThrow(/3 Claude Code positions are open \(ETH\/USD, BTC\/USD, XAU\/USD\): the limit/);
    journal = [lost(clock - 3600e3), lost(clock - 7200e3), lost(clock - 9000e3)];
    await expect(desk.submit(plan)).rejects.toThrow(/3 Claude Code trades lost today/);
    journal = [open('ETH/USD'), open('BTC/USD'), lost(clock - 3600e3), lost(clock - 7200e3)]; // two open, two lost: still room
    expect((await desk.submit({ ...plan, symbol: 'GBP/USD' })).action).toBe('BUY');
    // An instrument an armed book trades is refused before it is counted.
    desk.setArmed([{ pair: 'XAU/USD', title: 'Gold breakout' }]);
    await expect(desk.submit({ ...plan, symbol: 'XAU/USD' })).rejects.toThrow(/left to the armed strategy book "Gold breakout"/);
    // Yesterday's loss, another source's loss and a book's open trade do not count.
    journal = [lost(clock - 3600e3), lost(clock - 86400e3), lost(clock - 60e3, 'Strategy'), { source: 'Strategy', status: 'open', symbol: 'EUR/USD' }];
    expect((await desk.submit(plan)).action).toBe('BUY');
  });

  it('gates a plan from outside like the team\'s own, and caps how many a day', async () => {
    let clock = Date.UTC(2026, 11, 24, 10);
    const desk = createDesk({ team: async () => null, file: file(), now: () => clock, quote: async () => ({ last: 100, atr: 2 }) });
    const why = 'Hourly uptrend, pullback to support at 99.';
    await expect(desk.submit({ symbol: 'EUR/USD', action: 'BUY', sl: 98, tp: 104 })).rejects.toThrow(/reasons in words/);
    await expect(desk.submit({ symbol: 'bad symbol', action: 'BUY', sl: 98, tp: 104, rationale: why })).rejects.toThrow('Unknown instrument');
    await expect(createDesk({ team: async () => null, file: file() }).submit({ symbol: 'EUR/USD', action: 'BUY', sl: 98, tp: 104, rationale: why })).rejects.toThrow(/not set up/);

    const ok = await desk.submit({ symbol: 'eur/usd', action: 'BUY', sl: 98, tp: 104, rationale: why, confidence: 140, holdMinutes: 389.6 });
    expect(ok).toMatchObject({ symbol: 'EUR/USD', tf: '1H', by: 'Claude Code', action: 'BUY', sl: 98, tp: 104, rr: 2, price: 100, confidence: 100, holdMin: 390 }); // holdMin: a day trade's flat-by
    expect(ok.id).toMatch(/^CC-/);
    expect(desk.take(ok.id)).toBeNull(); // taken by the page like any plan

    // The gate still decides: no stop, a stop too close, a reward under the risk.
    clock += 1000;
    expect((await desk.submit({ symbol: 'EUR/USD', action: 'SELL', sl: 99, tp: 96, rationale: why })).why).toMatch(/wrong side/);
    clock += 1000;
    expect((await desk.submit({ symbol: 'EUR/USD', action: 'BUY', sl: 99.8, tp: 104, rationale: why })).why).toMatch(/0\.1 ATR/);
    clock += 1000;
    expect((await desk.submit({ symbol: 'EUR/USD', action: 'BUY', sl: 96, tp: 102, rationale: why })).why).toMatch(/at least 1/);

    // Refused plans do not count against the day; accepted ones do.
    for (let k = 0; k < 5; k++) { clock += 1000; await desk.submit({ symbol: 'GBP/USD', action: 'SELL', sl: 102, tp: 95, rationale: why }); }
    clock += 1000;
    await expect(desk.submit({ symbol: 'GBP/USD', action: 'SELL', sl: 102, tp: 95, rationale: why })).rejects.toThrow(/the limit/);
    clock += 86_400_000;
    expect((await desk.submit({ symbol: 'GBP/USD', action: 'SELL', sl: 102, tp: 95, rationale: why })).action).toBe('SELL');
  });

  it('the schedule starts an instrument only when it is due, one at a time', async () => {
    let clock = 0;
    const started = [];
    const desk = createDesk({ team: async ({ symbol }) => { started.push(symbol); return plan(symbol, clock); }, file: file(), now: () => clock });
    desk.tick();
    expect(started).toEqual([]); // off
    desk.setAuto({ on: true, symbols: ['XAU/USD', 'EUR/USD'], everyMin: 60 });
    clock = 3_600_000;
    desk.tick();
    desk.tick(); // the first is still running
    expect(started).toEqual(['XAU/USD']);
    await new Promise((r) => setTimeout(r));
    desk.tick();
    await new Promise((r) => setTimeout(r));
    desk.tick(); // neither is due again yet
    expect(started).toEqual(['XAU/USD', 'EUR/USD']);
  });
});

describe('the radar', () => {
  // 480 hourly bars: `drift` a bar under a wave of height `wave`, as a real trend has pullbacks.
  const trend = (drift, wave = 6) => Array.from({ length: 480 }, (_, i) => {
    const close = 1000 + i * drift + wave * Math.sin((i + 5) / 3); // ends just after a pullback
    return { time: i * 3600, open: close - drift, high: close + 1.5, low: close - 1.5, close };
  });

  it('sides with a trend and scores it', () => {
    const up = radarScore(trend(0.5));
    expect(up).toMatchObject({ side: 'LONG', out: null, trend4h: 'up' });
    expect(up.score).toBeGreaterThan(0);
    expect(radarScore(trend(-0.5))).toMatchObject({ side: 'SHORT', out: null, trend4h: 'down' });
  });

  it('refuses a move with no pullback, a short series, and gives a flat market a low score', () => {
    expect(radarScore(trend(1, 0)).out).toMatch(/RSI 100 is extreme/); // straight up: nothing to buy into
    expect(radarScore(trend(1).slice(0, 40))).toMatchObject({ side: null, out: 'not enough bars' });
    const flat = radarScore(trend(0, 0.2));
    expect(flat.trend4h).toBe('flat');
    expect(flat.score).toBeLessThan(RADAR_MIN);
  });

  it('ranks instruments best first, and a failed one last', async () => {
    const radar = createRadar({ bars: async (symbol) => { if (symbol === 'BAD') throw new Error('no feed'); return trend(symbol === 'UP' ? 0.5 : 0, symbol === 'UP' ? 6 : 0.2); } });
    const rows = await radar(['FLAT', 'BAD', 'UP']);
    expect(rows[0]).toMatchObject({ symbol: 'UP', side: 'LONG' });
    expect(rows.find((r) => r.symbol === 'BAD')).toMatchObject({ score: 0, out: 'no feed' });
  });

  it('on a radar schedule the team is asked about the best instrument only, once an interval', async () => {
    let clock = 3_600_000;
    const started = [];
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'fxorbit-radar-')), 'team.json');
    const desk = createDesk({
      team: async ({ symbol }) => { started.push(symbol); return { id: `TD-${clock}`, at: clock, symbol, tf: '1H', action: 'WAIT', why: 'w', reports: [], cases: [] }; },
      radar: async (symbols) => symbols.map((symbol) => ({ symbol, side: 'LONG', score: symbol === 'EUR/USD' ? 80 : 30, out: null })).sort((a, b) => b.score - a.score),
      file, now: () => clock,
    });
    desk.setAuto({ on: true, radar: true, symbols: ['XAU/USD', 'EUR/USD'], everyMin: 60 });
    desk.tick();
    await new Promise((r) => setTimeout(r));
    desk.tick(); // scanned this interval already
    await new Promise((r) => setTimeout(r));
    expect(started).toEqual(['EUR/USD']);
    expect(desk.state().scan.rows[0].symbol).toBe('EUR/USD');
    await expect(desk.look(['bad symbol'])).rejects.toThrow('No instrument');
  });
});

describe('a plan at the price now (src/data/team.js)', () => {
  it('gives the stop and target as pip distances, and refuses a plan the price has left', () => {
    const plan = { action: 'BUY', sl: 3585, tp: 3630 };
    expect(teamOrder(plan, 3600, 0.1)).toEqual({ slPips: 150, tpPips: 300 });
    expect(teamOrder(plan, 3620, 0.1).refused).toMatch(/price moved/); // 35 of risk for 10 of reward
    expect(teamOrder(plan, 3580, 0.1).refused).toMatch(/price moved/); // already through the stop
    const short = teamOrder({ action: 'SELL', sl: 1.1050, tp: 1.0900 }, 1.1000, 0.0001);
    expect(Math.round(short.slPips)).toBe(50);
    expect(Math.round(short.tpPips)).toBe(100);
  });

  it('leaves an instrument to the armed strategy book that trades it', () => {
    const books = [{ title: 'Gold sweep', pair: 'XAU/USD', armed: true }, { title: 'Euro idea', pair: 'EUR/USD', armed: false }];
    expect(heldBy('XAU/USD', books)).toBe('Gold sweep');
    expect(heldBy('EUR/USD', books)).toBeNull(); // not armed: the team may trade it
    expect(heldBy('XAG/USD', books)).toBeNull();
    expect(heldBy('XAU/USD', undefined)).toBeNull();
  });
});

describe('Context Nest memory', () => {
  // A stand-in for the `ctx` process: records the call, answers `stdout`.
  const fake = (calls, stdout = '', code = 0) => (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() { return this; } });
    child.stderr = Object.assign(new EventEmitter(), { setEncoding() { return this; } });
    child.stdin = Object.assign(new EventEmitter(), { end(input) { calls.push({ cmd, args, opts, input }); child.stdout.emit('data', stdout); child.emit('close', code); } });
    return child;
  };

  it('is off without a vault', () => {
    expect(nestConfig({})).toBeNull();
    expect(nestConfig({ FXORBIT_NEST: 'D:/nest', FXORBIT_NEST_CLI: 'ctx.js' })).toEqual({ vault: 'D:/nest', cli: 'ctx.js' });
  });

  it('writes a decision as a published note, the model text only on stdin', async () => {
    const calls = [];
    const nest = createNest({ vault: 'D:/nest', cli: 'ctx.js' }, { run: fake(calls) });
    await nest.record({
      id: 'TD-ABC', at: NOW, symbol: 'XAU/USD', tf: '1H', action: 'WAIT', why: 'Risk manager: no', price: 100, atr: 2, confidence: 40,
      rationale: '--evil $(rm)', review: { approve: false, reason: 'no' }, reports: [{ name: 'Technical analyst', text: 'flat' }], cases: [],
    });
    const [c] = calls;
    expect(c.cmd).toBe(process.execPath);
    expect(c.opts.cwd).toBe('D:/nest');
    expect(c.args.slice(0, 3)).toEqual(['ctx.js', 'add', 'nodes/decisions/2026-12-23/td-abc']);
    expect(c.args).toContain('decision,xauusd,wait');
    expect(c.args.join(' ')).not.toContain('evil');
    expect(c.input).toContain('--evil $(rm)');
    expect(c.input).toContain('## Technical analyst\nflat');
    expect(nest.status()).toMatchObject({ enabled: true, saved: 1, error: null });
  });

  it('recalls approved lessons, and reports a vault that fails', async () => {
    const ok = createNest({ vault: 'v', cli: 'c' }, { run: fake([], JSON.stringify({ documents: [{ title: 'CPI days', body: 'Stand\naside.' }] })) });
    expect(await ok.recall()).toBe('- CPI days: Stand aside.');
    const bad = createNest({ vault: 'v', cli: 'c' }, { run: fake([], 'vault not found', 1) });
    await expect(bad.recall()).rejects.toThrow('vault not found');
    expect(bad.status().error).toBe('vault not found');
  });
});
