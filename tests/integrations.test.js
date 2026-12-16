import { describe, expect, it } from 'vitest';
import { candlePatterns, patternAtEntry, patternMarkers } from '../src/utils/candlePatterns.js';
import { GROUPINGS } from '../src/utils/tradeStats.js';
import { pineOutput, runPine } from '../src/utils/pine.js';
import { eventsIcs, pickEvents } from '../src/utils/ics.js';
import { inflationRates, realRates } from '../server/marketData.js';
import { createHandler } from '../server/mcp.js';
import { setRecogniser, transcribe } from '../server/transcribe.js';

// Six falling bars, a bearish one, a bullish bar that engulfs it, then the forming bar.
const engulfing = (fall = 0.001) => {
  let t = 1000;
  const down = Array.from({ length: 6 }, (_, i) => {
    const open = 1.1100 - i * fall;
    return [open, open + 0.0004, open - fall - 0.0004, open - fall];
  });
  const last = 1.1100 - 6 * fall;
  return [
    ...down, [last, last + 0.0002, last - 0.0012, last - 0.0010],
    [last - 0.0014, last + 0.0012, last - 0.0016, last + 0.0010], [last + 0.0010, last + 0.0011, last + 0.0009, last + 0.0010],
  ].map(([open, high, low, close]) => ({ time: t += 900, open, high, low, close, volume: 10 }));
};

// A smooth wave, enough bars for a 50-bar average.
const wave = (n = 200) => Array.from({ length: n }, (_, i) => {
  const open = 1.1 + Math.sin(i / 8) * 0.01;
  const close = 1.1 + Math.sin((i + 1) / 8) * 0.01;
  return { time: 1_700_000_000 + i * 3600, open, high: Math.max(open, close) + 0.0005, low: Math.min(open, close) - 0.0005, close, volume: 100 };
});

describe('candle patterns', () => {
  it('marks a pattern on the bar that completes it, never on the forming bar', () => {
    const bars = engulfing();
    const pats = candlePatterns(bars);
    expect(pats.at(-1)).toMatchObject({ index: 7, name: 'bullishEngulfing', label: 'Bullish engulfing', up: true });
    expect(patternAtEntry(bars)).toBe('Bullish engulfing');
    expect(patternAtEntry([...bars, { ...bars.at(-1), time: bars.at(-1).time + 900 }])).toBeNull();
    expect(patternMarkers(pats).at(-1)).toMatchObject({ position: 'belowBar', shape: 'arrowUp', text: 'Bullish engulfing' });
    expect(candlePatterns(bars.slice(0, 2))).toEqual([]);
    // The same bars after a flat stretch: nothing to reverse, so no pattern.
    expect(patternAtEntry(engulfing(0))).toBeNull();
  });

  it('groups trades by the pattern they were opened on', () => {
    const key = GROUPINGS.pattern.key;
    expect(key({ context: { pattern: 'Hammer' } })).toBe('Hammer');
    expect(key({ context: { pattern: null } })).toBe('No pattern');
    expect(key({ context: { rsi: 50 } })).toBe('Not recorded');
    expect(key({})).toBe('Not recorded');
  });
});

describe('Pine Script', () => {
  it('runs an indicator: lines on the price, shapes as marks', async () => {
    const out = await runPine(`//@version=6
indicator("Test", overlay=true)
plot(ta.ema(close, 20), "EMA 20", color=color.orange)
plotshape(ta.crossover(close, ta.ema(close, 20)), "Up", shape.triangleup, location.belowbar, color.green)
`, wave(), 0.0001);
    expect(out.error).toBeUndefined();
    expect(out.series).toHaveLength(1);
    expect(out.series[0]).toMatchObject({ title: 'EMA 20', kind: 'line', overlay: true, color: '#FF9800' });
    expect(out.series[0].points[0].time).toBe(1_700_000_000); // seconds, like the chart
    expect(out.series[0].points.at(-1).value).toBeCloseTo(1.1, 1);
    expect(out.marks.length).toBeGreaterThan(0);
    expect(out.marks[0]).toMatchObject({ position: 'belowBar', shape: 'arrowUp', text: 'Up' });
  });

  it('runs a strategy: closed trades in pips', async () => {
    const out = await runPine(`//@version=5
strategy("Cross", overlay=true)
f = ta.ema(close, 5)
s = ta.ema(close, 20)
if ta.crossover(f, s)
    strategy.entry("L", strategy.long)
if ta.crossunder(f, s)
    strategy.close("L")
`, wave(), 0.0001);
    expect(out.strategy.count).toBeGreaterThan(0);
    const t = out.strategy.trades[0];
    expect(t.side).toBe('BUY');
    expect(t.pips).toBeCloseTo((t.exit - t.entry) / 0.0001, 0);
    expect(out.strategy.pips).toBeCloseTo(out.strategy.trades.reduce((a, x) => a + x.pips, 0), 0);
  });

  it('reports what it cannot run or draw', async () => {
    expect((await runPine('', wave(), 1)).error).toMatch(/Paste/);
    expect((await runPine('plot(close)', [], 1)).error).toMatch(/No bars/);
    expect((await runPine('//@version=5\nindicator("x")\nplot(ta.nosuch(close))', wave(), 1)).error).toMatch(/nosuch/);
    const out = pineOutput({
      indicator: { title: 'x', overlay: false },
      plots: {
        __labels__: { options: { style: 'label' }, data: [] },
        bg: { options: { style: 'background' }, data: [{ time: 1000, value: 1 }] },
        h: { title: 'h', options: { style: 'style_histogram' }, data: [{ time: 1000, value: 2 }, { time: 2000, value: NaN }] },
      },
    });
    expect(out.skipped).toEqual(['background']);
    expect(out.series[0]).toMatchObject({ kind: 'hist', overlay: false, points: [{ time: 1, value: 2 }, { time: 2 }] });
  });
});

describe('calendar file', () => {
  const events = [
    { id: 'FF:1797600000:CPI y/y', kind: 'event', time: 1797600000, title: 'CPI y/y, core', currency: 'USD', impact: 'high', estimate: '3.1%', previous: '3.0%' },
    { id: 'FF:1797500000:Retail Sales', kind: 'event', time: 1797500000, title: 'Retail Sales', currency: 'EUR', impact: 'medium' },
    { id: 'n1', kind: 'headline', time: 1797600000, title: 'Not an event', currency: 'USD', impact: 'high' },
  ];

  it('keeps events by impact, currency and time', () => {
    expect(pickEvents(events).map((e) => e.id)).toHaveLength(2);
    expect(pickEvents(events, { impacts: ['high'] }).map((e) => e.currency)).toEqual(['USD']);
    expect(pickEvents(events, { currencies: ['eur'] }).map((e) => e.currency)).toEqual(['EUR']);
    expect(pickEvents(events, { from: 1797550000 })).toHaveLength(1);
  });

  it('writes a valid iCalendar file', () => {
    const ics = eventsIcs(pickEvents(events), { now: Date.UTC(2026, 11, 16) });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.split('BEGIN:VEVENT')).toHaveLength(3);
    expect(ics).toContain('DTSTART:20261218T132000Z'); // 1797600000 s
    expect(ics).toContain('SUMMARY:USD CPI y/y\\, core (high impact)');
    expect(ics).toContain('DESCRIPTION:Impact: high\\nForecast: 3.1%\\nPrevious: 3.0%');
    expect(ics.indexOf('Retail Sales')).toBeLessThan(ics.indexOf('CPI')); // soonest first
    for (const line of ics.split('\r\n')) expect(line.length).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });
});

describe('real rates', () => {
  it('reads BIS inflation, skipping a month published as NaN', async () => {
    const csv = 'FREQ,REF_AREA,UNIT_MEASURE,TIME_PERIOD,OBS_VALUE\nM,US,771,2026-09,3.2\nM,US,771,2026-10,NaN\nM,XM,771,2026-10,2.4\n';
    const fetchFn = async () => new Response(csv, { status: 200 });
    const { cpi } = await inflationRates({ fetchFn });
    expect(cpi).toEqual({ USD: { rate: 3.2, date: '2026-09' }, EUR: { rate: 2.4, date: '2026-10' } });
    expect(realRates({ USD: { rate: 4.5, date: 'd' }, EUR: { rate: 2, date: 'd' }, JPY: { rate: 0.5, date: 'd' } }, cpi)).toEqual({
      USD: { policy: 4.5, inflation: 3.2, real: 1.3, month: '2026-09' },
      EUR: { policy: 2, inflation: 2.4, real: -0.4, month: '2026-10' },
    });
  });
});

describe('MCP calendar and market context', () => {
  const now = Date.now() / 1000;
  const rows = [
    { kind: 'event', time: Math.round(now + 3600), title: 'NFP', currency: 'USD', impact: 'high', estimate: '150K', previous: '120K', actual: null },
    { kind: 'event', time: Math.round(now - 86400), title: 'Old', currency: 'USD', impact: 'high' },
    { kind: 'event', time: Math.round(now + 20 * 86400), title: 'Far', currency: 'USD', impact: 'high' },
  ];
  let asked = null;
  const handle = createHandler({
    loadTrades: async () => [],
    loadDays: async () => [],
    recentNews: async (opts) => { asked = opts; return rows; },
  }, {
    cotReport: async () => ({ currencies: { EUR: { net: 5, weeks: [1, 2] }, JPY: { net: -3, weeks: [] } } }),
    realRateTable: async () => { throw new Error('BIS down'); },
  });
  const call = async (name, args = {}) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result.content[0].text;

  it('lists the coming archived events', async () => {
    const out = JSON.parse(await call('economic_calendar', { impact: 'high', currency: 'USD' }));
    expect(asked).toMatchObject({ feed: 'calendar', impact: 'high', currency: 'USD' });
    expect(out.map((e) => e.title)).toEqual(['NFP']);
    expect(out[0]).toMatchObject({ currency: 'USD', forecast: '150K', previous: '120K' });
    expect(out[0].actual).toBeUndefined();
  });

  it('gives positioning and says which source failed', async () => {
    const out = JSON.parse(await call('market_context', { currency: 'eur' }));
    expect(out.positioning).toEqual({ EUR: { net: 5 } });
    expect(out.rates).toEqual({ error: 'BIS down' });
  });
});

describe('local dictation', () => {
  const samples = (n) => Buffer.from(new Float32Array(n).fill(0.1).buffer);

  it('is off until the bridge runs with FXORBIT_WHISPER=1', async () => {
    expect(await transcribe(samples(16))).toMatchObject({ code: 503, error: expect.stringMatching(/FXORBIT_WHISPER=1/) });
  });

  it('turns samples into text and refuses bad audio', async () => {
    let got = null;
    setRecogniser(async (audio) => { got = audio; return 'took a long at support'; });
    expect(await transcribe(samples(1600))).toEqual({ text: 'took a long at support' });
    expect(got).toBeInstanceOf(Float32Array);
    expect(got).toHaveLength(1600);
    expect((await transcribe(Buffer.alloc(6))).code).toBe(400);
    expect((await transcribe(samples(61 * 16000))).code).toBe(413);
    expect((await transcribe(Buffer.from(new Float32Array([NaN]).buffer))).code).toBe(400);
  });
});

describe('results beyond ±20R', () => {
  it('stay out of the R statistics and are counted', async () => {
    const { R_MAX, breakdown, rOutliers, statR, tradeR } = await import('../src/utils/tradeStats.js');
    const { findLeaks } = await import('../src/utils/leaks.js');
    // A stop 0.00001 from the entry: a 50-pip loss reads as -500R.
    const broken = { id: 'x', status: 'closed', symbol: 'EUR/USD', side: 'BUY', entry: 1.1, sl: 1.09999, exit: 1.095, pnl: -50 };
    expect(tradeR(broken)).toBeCloseTo(-500, 0);
    expect(statR(broken)).toBeNull();
    expect(statR({ ...broken, sl: 1.095 })).toBeCloseTo(-1, 5);
    expect(R_MAX).toBe(20);
    const fair = Array.from({ length: 30 }, (_, i) => ({ id: `f${i}`, status: 'closed', symbol: 'EUR/USD', side: i % 2 ? 'SELL' : 'BUY', entry: 1.1, sl: i % 2 ? 1.101 : 1.099, exit: 1.1, pnl: 0, closedAt: 1 }));
    expect(rOutliers([...fair, broken])).toBe(1);
    expect(breakdown([...fair, broken], 'side').find((g) => g.key === 'Buy')).toMatchObject({ count: 16, avgR: 0 });
    const out = findLeaks([...fair, broken]);
    expect(out).toMatchObject({ count: 30, outliers: 1 });
  });
});
