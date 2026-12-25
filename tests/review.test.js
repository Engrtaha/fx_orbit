import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';
import { findLeaks, leakMatching } from '../src/utils/leaks.js';
import { reviewMarkdown, reviewText, weekStart, weeklyReview } from '../src/utils/weeklyReview.js';
import { dayInsights } from '../src/utils/dayInsights.js';
import { journalJson, tradesCsv } from '../src/utils/exportData.js';
import { parseTradeFile } from '../src/utils/fileImport.js';
import { mentorDigest } from '../src/utils/mentor.js';
import { localDay } from '../src/utils/dayRecord.js';

vi.mock('../src/data/telegram.js', () => ({
  telegramReady: (s) => !!s?.telegramEnabled,
  sendTelegram: vi.fn(async () => ({ ok: true })),
}));

seedStorage({ pairs: ['XAU/USD'], defaultPair: 'XAU/USD', initialBalance: 10_000 });
const { engine } = await import('../src/data/marketEngine.js');
const { loadSettings, saveSettings } = await import('../src/data/settings.js');
const { maybeSendWeekly } = await import('../src/data/weeklyReview.js');
const telegram = await import('../src/data/telegram.js');
engine.start();
clearInterval(engine.timer);
engine.timer = null;
engine.markAllTv(true);

const HOUR = 3_600_000;
// Wednesday 2026-12-09 10:00 local.
const WED = new Date(2026, 11, 9, 10).getTime();
let n = 0;
const tr = (r, over = {}) => {
  const side = over.side ?? 'BUY';
  const dir = side === 'SELL' ? -1 : 1;
  n += 1;
  const at = over.closedAt ?? WED - n * HOUR;
  return {
    id: `R-${n}`, symbol: 'XAU/USD', side, status: 'closed', source: 'Manual', entry: 2400, sl: 2400 - dir * 10,
    exit: 2400 + dir * r * 10, pnl: r * 25, openedAt: at - HOUR, closedAt: at, ...over,
  };
};
const book = () => [
  ...Array.from({ length: 30 }, (_, i) => tr(i % 3 === 0 ? 0.5 : -1, { side: 'BUY', source: 'AI Signal' })),
  ...Array.from({ length: 30 }, (_, i) => tr(i % 2 ? 2 : -1, { side: 'SELL', source: 'AI Signal' })),
];

describe('leak guard', () => {
  afterEach(() => { engine.trades = []; engine.tradesVersion += 1; saveSettings({ leakGuard: true, autoTrade: [] }); engine.onOrderEvent = null; });

  it('matches a would-be trade to a solid leak only', () => {
    const { leaks } = findLeaks(book());
    expect(leakMatching(leaks, { symbol: 'XAU/USD', side: 'BUY', source: 'Manual', context: {} })).toMatchObject({ dim: 'side', key: 'Buy' });
    expect(leakMatching(leaks, { symbol: 'XAU/USD', side: 'SELL', source: 'Manual', context: {} })).toBeNull();
    expect(leakMatching(leaks.map((l) => ({ ...l, confidence: 'likely' })), { side: 'BUY', context: {} })).toBeNull();
  });

  it('skips an auto-trade inside a solid leak, says so once, and warns before a hand trade', () => {
    engine.applyTvTick('XAU/USD', { price: 2400 });
    engine.trades = book();
    engine.tradesVersion += 1;
    saveSettings({ autoTrade: ['XAU/USD'] });
    const notes = [];
    engine.onOrderEvent = (t) => notes.push(t);
    const s = engine.states.get('XAU/USD');
    // Daily bars in a tight range, then a last closed bar that breaks out of
    // it upward: the playbook's 55-day breakout says BUY on gold.
    const now = Math.floor(Date.now() / 1000);
    const bars = [];
    for (let i = 0; i < 120; i++) {
      const open = 2390 + (i % 2 ? 2 : -2);
      const close = 2390 + (i % 2 ? -2 : 2);
      bars.push({ time: now - 10 - (121 - i) * 86400, open, close, high: Math.max(open, close) + 2, low: Math.min(open, close) - 2, volume: 100 });
    }
    bars.push({ time: now - 10 - 86400, open: 2390, close: 2400, high: 2401, low: 2389, volume: 100 });
    bars.push({ time: now - 10, open: 2400, high: 2400, low: 2400, close: 2400, volume: 1 });
    s.candlesByTf.set('1D', bars);
    s.liveTfs.add('1D');
    engine.maybeAutoTrade(s);
    engine.autoSeen.clear(); // a second look at the same bar would be skipped anyway
    engine.maybeAutoTrade(s);
    expect(engine.trades.some((t) => t.status === 'open')).toBe(false);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^Auto-trade skipped BUY XAU\/USD: it falls in a solid leak \(Side Buy: 30 trades/);
    expect(engine.leakFor('XAU/USD', 'BUY', 'Manual')).not.toBeNull();
    expect(engine.leakFor('XAU/USD', 'SELL', 'Manual')).toBeNull();
    saveSettings({ leakGuard: false });
    expect(engine.leakFor('XAU/USD', 'BUY', 'Manual')).toBeNull();
    // The cache follows the book.
    saveSettings({ leakGuard: true });
    engine.trades = [];
    engine.tradesVersion += 1;
    expect(engine.leakFor('XAU/USD', 'BUY', 'Manual')).toBeNull();
  });
});

describe('weekly review', () => {
  it('covers one Monday-to-Sunday week', () => {
    const mon = weekStart(WED);
    expect(new Date(mon).getDay()).toBe(1);
    expect(localDay(mon)).toBe('2026-12-07');
    const inWeek = [tr(1, { closedAt: WED, journal: { rulesFollowed: false, mistakes: ['Late entry'], emotion: 'FOMO' } }), tr(-1, { closedAt: WED + HOUR })];
    const before = tr(5, { closedAt: mon - HOUR });
    const days = {
      '2026-12-08': { plan: 'p', checks: { A: true, B: true }, notes: 'Good day, waited for the retest.', missed: [{ symbol: 'EUR/USD', side: 'SELL', r: 2, note: 'hesitated' }] },
      '2026-12-09': { plan: '', checks: { A: true }, notes: '', missed: [] },
      '2026-12-01': { plan: 'old', checks: {}, notes: 'old', missed: [] },
    };
    const rev = weeklyReview({ trades: [...inWeek, before], days, routine: ['A', 'B'], leaks: findLeaks(book()), weekOf: WED });
    expect(rev.title).toBe('FX Orbit weekly review: 2026-12-07 to 2026-12-13');
    const text = reviewText(rev);
    expect(text).toMatch(/2 trades closed, 1 won \(50%\), net \+0\.00 USD, \+0\.00R in total/);
    expect(text).toMatch(/2 trades placed by hand, 1 reviewed, 1 broke a rule/);
    expect(text).toMatch(/Mistakes: Late entry \(1\)/);
    expect(text).toMatch(/2 days journaled, 1 with a plan, 1 with the whole routine done/);
    expect(text).toMatch(/1 missed trade, worth \+2\.00R by your own estimate: sell EUR\/USD \(hesitated\)/);
    expect(text).toMatch(/2026-12-08: Good day/);
    expect(text).not.toMatch(/old/);
    expect(text).toMatch(/Solid leak: Side Buy/);
    expect(reviewMarkdown(rev)).toMatch(/^# FX Orbit weekly review/);
    expect(reviewText(weeklyReview({ weekOf: WED }))).toMatch(/No trades closed this week/);
  });

  it('sends itself once on Sunday evening when switched on', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      saveSettings({ weeklyReviewAuto: true, weeklyReviewSent: '', telegramEnabled: true });
      expect(await maybeSendWeekly(new Date(2026, 11, 13, 17).getTime())).toBeNull(); // before 18:00
      expect(await maybeSendWeekly(new Date(2026, 11, 12, 20).getTime())).toBeNull(); // Saturday
      const rev = await maybeSendWeekly(new Date(2026, 11, 13, 19).getTime());
      expect(rev.title).toMatch(/2026-12-07 to 2026-12-13/);
      expect(telegram.sendTelegram).toHaveBeenCalledTimes(1);
      expect(loadSettings().weeklyReviewSent).toBe('2026-12-07');
      expect(await maybeSendWeekly(new Date(2026, 11, 13, 21).getTime())).toBeNull(); // already sent
      saveSettings({ weeklyReviewAuto: false, weeklyReviewSent: '' });
      expect(await maybeSendWeekly(new Date(2026, 11, 13, 19).getTime())).toBeNull();
    } finally {
      vi.useRealTimers();
      saveSettings({ telegramEnabled: false });
    }
  });
});

describe('day insights', () => {
  it('compares days with the whole routine against the rest, and adds up missed trades', () => {
    const trades = [];
    const days = {};
    for (let i = 0; i < 12; i++) {
      const at = new Date(2026, 10, 2 + i, 15).getTime();
      const full = i % 2 === 0;
      trades.push(tr(full ? 1 : -1, { closedAt: at }));
      days[localDay(at)] = { plan: 'x', checks: full ? { A: true, B: true } : { A: true }, missed: i === 0 ? [{ r: 1.5 }, { r: null }] : [] };
    }
    days['2026-11-30'] = { plan: 'no trades that day', checks: {}, missed: [] };
    const ins = dayInsights(trades, days, ['A', 'B']);
    expect(ins.enough).toBe(true);
    expect(ins.full).toMatchObject({ days: 6, trades: 6, avgR: 1, winDays: 6 });
    expect(ins.partial).toMatchObject({ days: 6, avgR: -1, winDays: 0 });
    expect(ins.missed).toEqual({ count: 2, withR: 1, totalR: 1.5 });
    expect(dayInsights(trades.slice(0, 4), days, ['A', 'B']).enough).toBe(false);
  });
});

describe('export', () => {
  it('writes a CSV the app can import back, and the whole journal as JSON', () => {
    const t = tr(2, { id: 'X-1', journal: { notes: 'said "wait", then went', mistakes: ['Late entry'], rulesFollowed: true } });
    const csv = tradesCsv([t]);
    expect(csv.split('\n')[0]).toMatch(/^ID,Symbol,Side,Status,Source,Open Time,Close Time,Entry Price,Exit Price,Stop Loss/);
    expect(csv).toMatch(/"said ""wait"", then went"/);
    const back = parseTradeFile(csv, { universe: [{ symbol: 'XAU/USD' }] });
    expect(back.trades[0]).toMatchObject({ symbol: 'XAU/USD', side: 'BUY', entry: 2400, exit: 2420, sl: 2390, pnl: 50, openedAt: t.openedAt, closedAt: t.closedAt });
    const json = JSON.parse(journalJson({ trades: [t], days: { '2026-12-01': { plan: 'p' } }, routine: ['A'], exportedAt: Date.UTC(2026, 11, 1) }));
    expect(json).toMatchObject({ app: 'fx_orbit', version: 1, exportedAt: '2026-12-01T00:00:00Z', routine: ['A'], days: { '2026-12-01': { plan: 'p' } } });
    expect(json.trades[0].id).toBe('X-1');
  });
});

describe('mentor view', () => {
  it('lists what is new since the last look', () => {
    const since = WED - 10 * HOUR;
    const old = tr(-1, { closedAt: since - HOUR });
    const a = tr(-1, { closedAt: since + HOUR, journal: { rulesFollowed: false, mistakes: ['Moved stop'] } });
    const b = tr(-1, { closedAt: since + 2 * HOUR });
    const c = tr(1, { closedAt: since + 3 * HOUR, source: 'AI Signal' });
    const d = mentorDigest({
      trades: [old, a, b, c], since, tilt: { lossStreak: 2 },
      days: { [localDay(since + HOUR)]: { plan: 'p', notes: '', missed: [] }, '2020-01-01': { plan: 'old' } },
    });
    expect(d.unreviewed.map((t) => t.id)).toEqual([b.id, old.id]);
    expect(d.newUnreviewed).toBe(1);
    expect(d.ruleBreaks.map((t) => t.id)).toEqual([a.id]);
    expect(d.mistakes).toEqual([['Moved stop', 1]]);
    expect(d.streaks.map((x) => x.run)).toEqual([2, 3]); // old loss + a, then b
    expect(d.journal.map((j) => j.day)).toEqual([localDay(since + HOUR)]);
    expect(d.newTrades).toBe(2);
  });
});
