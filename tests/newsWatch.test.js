import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({ pairs: ['EUR/USD', 'XAU/USD', 'USD/JPY'], defaultPair: 'EUR/USD', newsBlackoutMin: 15 });
const { engine } = await import('../src/data/marketEngine.js');
const watch = await import('../src/data/newsWatch.js');
engine.start();
clearInterval(engine.timer);
engine.timer = null; // tests drive prices themselves

const NOW = Date.parse('2026-10-12T13:00:00Z');
const at = (min) => NOW / 1000 + min * 60;
const event = (over) => ({ id: `FF:${over.title}`, kind: 'event', feed: 'calendar', impact: 'high', currency: 'USD', time: at(10), title: 'CPI m/m', ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  seedStorage({ pairs: ['EUR/USD', 'XAU/USD', 'USD/JPY'], defaultPair: 'EUR/USD', newsBlackoutMin: 15 });
});
afterEach(() => {
  watch.ingestCalendar([]);
  watch.ingestNews([]);
  vi.useRealTimers();
});

describe('news pause around high-impact releases', () => {
  it('pauses instruments carrying the currency, inside the window only', () => {
    watch.ingestNews([event({})]);
    expect(watch.blackoutFor('EUR/USD')).toMatchObject({ currency: 'USD', minutes: 10 });
    expect(watch.blackoutFor('XAU/USD')).not.toBeNull();
    expect(watch.blackoutText(watch.blackoutFor('EUR/USD'))).toBe('USD CPI m/m in 10 min');
    expect(engine.entryBlock('EUR/USD')).toBe(true);

    watch.ingestCalendar([event({ time: at(20) })]); // outside ±15 min
    expect(watch.blackoutFor('EUR/USD')).toBeNull();
    watch.ingestCalendar([event({ time: at(-14) })]); // just released
    expect(watch.blackoutText(watch.blackoutFor('EUR/USD'))).toBe('USD CPI m/m 14 min ago');
  });

  it('ignores medium impact, other currencies, and a 0-minute setting', () => {
    watch.ingestNews([event({ impact: 'medium' }), event({ title: 'BoJ', currency: 'JPY' })]);
    expect(watch.blackoutFor('EUR/USD')).toBeNull();
    expect(watch.blackoutFor('USD/JPY')).toMatchObject({ currency: 'JPY' });
    expect(watch.blackoutFor('USD/JPY', Date.now(), 0)).toBeNull();
  });

  it('blocks a new trade through the engine hook', () => {
    watch.ingestNews([event({})]);
    const s = engine.getState('EUR/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    expect(engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20 })).toBeNull();
    watch.ingestCalendar([]);
    const t = engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(t).not.toBeNull();
    engine.closeTrade(t, t.entry, 'cleanup');
  });
});

describe('calendar kept apart from headlines', () => {
  it('keeps upcoming events when a headline feed replaces the list', () => {
    watch.ingestCalendar([event({})]);
    watch.ingestNews([{ id: 'RSS:x', feed: 'news', kind: 'headline', impact: 'low', time: at(-5), title: 'Quiet day' }]);
    expect(watch.blackoutFor('EUR/USD')).not.toBeNull(); // the News page's feed did not wipe it
  });
});

describe('news bias per instrument', () => {
  const headline = (title, minutesAgo, impact = 'high') => ({
    id: `RSS:${title}`, kind: 'headline', feed: 'news', impact, time: at(-minutesAgo), title, summary: '',
  });

  it('is unknown before any feed, and reads dollar news through each pair', () => {
    expect(watch.newsBias('EUR/USD')).toBeNull();
    watch.ingestNews([headline('Dollar slumps as Fed signals rate cuts', 30)]);
    const eur = watch.newsBias('EUR/USD');
    const jpy = watch.newsBias('USD/JPY');
    expect(eur).toBeGreaterThan(0); // weak USD lifts EUR/USD…
    expect(jpy).toBeLessThan(0); // …and sinks USD/JPY
    expect(Math.abs(eur)).toBeLessThanOrEqual(1);
  });

  it('fades with age and drops items older than six hours', () => {
    watch.ingestNews([headline('Dollar slumps as Fed signals rate cuts', 10)]);
    const fresh = watch.newsBias('EUR/USD');
    watch.ingestNews([headline('Dollar slumps as Fed signals rate cuts', 300)]);
    expect(watch.newsBias('EUR/USD')).toBeLessThan(fresh);
    watch.ingestNews([headline('Dollar slumps as Fed signals rate cuts', 400)]);
    expect(watch.newsBias('EUR/USD')).toBe(0);
  });

  it('is recorded in the entry context of a new trade', () => {
    watch.ingestNews([headline('Dollar slumps as Fed signals rate cuts', 30)]);
    const s = engine.getState('EUR/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const t = engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20, context: { setup: 'test' } });
    expect(t.context.newsBias).toBeGreaterThan(0);
    expect(t.context).toMatchObject({ setup: 'test' });
    expect(Array.isArray(t.context.sessions)).toBe(true);
    engine.closeTrade(t, t.entry, 'cleanup');
  });
});

describe('news context for a signal', () => {
  const headline = (title, minutesAgo) => ({ id: `RSS:${title}`, kind: 'headline', feed: 'news', impact: 'high', time: at(-minutesAgo), title, summary: '', source: 'Wire' });

  it('is empty-handed before any feed', () => {
    expect(watch.newsContext('EUR/USD', 3600)).toBeNull();
    expect(watch.newsContextText(null)).toBe('');
  });

  it('lists the releases due inside the window and the headlines read for the instrument', () => {
    watch.ingestNews([
      event({ time: at(40) }), event({ title: 'FOMC', time: at(300) }), event({ title: 'BoJ', currency: 'JPY', time: at(30) }),
      headline('Dollar slumps as Fed signals rate cuts', 30),
    ]);
    const ctx = watch.newsContext('EUR/USD', 3600);
    expect(ctx.upcoming).toEqual([{ currency: 'USD', title: 'CPI m/m', inMinutes: 40 }]);
    expect(ctx.recent).toEqual([{ title: 'Dollar slumps as Fed signals rate cuts', source: 'Wire', impact: 'high', readsForInstrument: 'bullish', minutesAgo: 30 }]);
    expect(ctx.bias).toBeGreaterThan(0);
    expect(watch.newsContext('USD/JPY', 3600).recent[0].readsForInstrument).toBe('bearish');
    expect(watch.newsContextText(ctx)).toBe(`News: USD CPI m/m due in 40 min · last six hours: 1 headline read bullish, 0 bearish (bias +${ctx.bias}).`);
    expect(engine.newsContextFor('EUR/USD', 3600)).toEqual(ctx);
  });

  it('reads a release again once its figure prints', () => {
    const cpi = event({ time: at(-5), estimate: '0.2%', previous: '0.2%' });
    watch.ingestCalendar([cpi]);
    expect(watch.newsBias('EUR/USD')).toBe(0); // no figure, no direction
    watch.ingestCalendar([{ ...cpi, actual: '0.5%' }]); // hot CPI: bullish USD
    expect(watch.newsBias('EUR/USD')).toBeLessThan(0);
    expect(watch.newsContext('EUR/USD', 3600).recent[0]).toMatchObject({ title: 'CPI m/m', readsForInstrument: 'bearish' });
  });
});

describe('refusal reasons', () => {
  it('name the news pause instead of a generic failure', () => {
    watch.ingestCalendar([event({})]);
    const s = engine.getState('EUR/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    expect(engine.entryRefusal('EUR/USD')).toMatch(/high-impact news — USD CPI m\/m in 10 min/);
    watch.ingestCalendar([]);
    expect(engine.entryRefusal('EUR/USD')).toBeNull();
    expect(engine.entryRefusal('NOPE')).toMatch(/not enabled/);
  });
});

describe('news pause and the News desk', () => {
  it('lets a trade placed from the News desk through, but not other entries', () => {
    watch.ingestCalendar([event({})]);
    const s = engine.getState('EUR/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    expect(engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20, source: 'Strategy' })).toBeNull();
    const t = engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20, source: 'News AI' });
    expect(t).not.toBeNull();
    engine.closeTrade(t, t.entry, 'cleanup');
  });

  it('ignores headlines about nothing identifiable in the bias', () => {
    watch.ingestNews([{ id: 'RSS:vague', kind: 'headline', feed: 'news', impact: 'high', time: at(-20), title: 'Stocks rally as markets cheer', summary: '' }]);
    expect(watch.newsBias('EUR/USD')).toBe(0);
  });
});

describe('social posts kept apart from the news', () => {
  const post = (title, minutesAgo, feed = 'social') => ({
    id: `${feed}:${title}`, kind: 'headline', feed, impact: 'high', time: at(-minutesAgo), title, summary: '', source: 'X @Barchart',
  });

  it('is unknown until a social post arrives, and moves the social bias only', () => {
    watch.ingestNews([post('Quiet day', 5, 'news')]);
    expect(watch.socialBias('EUR/USD')).toBeNull();
    watch.ingestNews([post('Dollar slumps as Fed signals rate cuts', 30)]);
    expect(watch.socialBias('EUR/USD')).toBeGreaterThan(0);
    expect(watch.socialBias('USD/JPY')).toBeLessThan(0);
    expect(watch.newsBias('EUR/USD')).toBe(0); // a post is not a headline
  });

  it('adds the posts to the signal context and the card line, and records the bias with a trade', () => {
    watch.ingestNews([post('Dollar slumps as Fed signals rate cuts', 30)]);
    const ctx = watch.newsContext('EUR/USD', 3600);
    expect(ctx.recent).toEqual([]);
    expect(ctx.social.recent).toEqual([{ title: 'Dollar slumps as Fed signals rate cuts', source: 'X @Barchart', readsForInstrument: 'bullish', minutesAgo: 30 }]);
    expect(watch.newsContextText(ctx)).toBe(`News: X and Reddit posts: 1 read bullish, 0 bearish (bias +${ctx.social.bias}, recorded only).`);

    const s = engine.getState('EUR/USD');
    Object.assign(s, { tv: true, lastLiveMid: s.mid });
    const t = engine.openTrade({ symbol: 'EUR/USD', side: 'BUY', slPips: 10, tpPips: 20 });
    expect(t.context.socialBias).toBeGreaterThan(0);
    expect(t.context.newsBias).toBe(0);
    engine.closeTrade(t, t.entry, 'cleanup');
  });

  it('leaves the context without a social part when no post reads either way', () => {
    watch.ingestNews([post('Me managing my $193 portfolio', 10)]);
    expect(watch.newsContext('EUR/USD', 3600).social).toBeUndefined();
    expect(watch.socialBias('EUR/USD')).toBe(0);
  });
});
