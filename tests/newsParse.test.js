import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeEntities, mergeActuals, myfxEvents, orderFeed, utcUnix } from '../server/newsParse.js';

describe('news feed order', () => {
  it('keeps every upcoming event after at most 200 recent items', () => {
    const now = 1_000_000;
    const past = Array.from({ length: 250 }, (_, k) => ({ id: `p${k}`, time: now - k - 1 }));
    const future = Array.from({ length: 130 }, (_, k) => ({ id: `f${k}`, time: now + 60 * (k + 1) }));
    const out = orderFeed([...future, ...past], now);
    expect(out).toHaveLength(200 + 130);
    expect(out[0].id).toBe('p0'); // newest first
    expect(out[199].id).toBe('p199');
    expect(out[200].id).toBe('f0'); // then soonest first
    expect(out.at(-1).id).toBe('f129'); // Friday's last release is still there
  });
});

describe('released figures', () => {
  const T = Date.UTC(2026, 11, 23, 13, 30) / 1000;
  const ff = (title, previous, estimate, over = {}) => ({ id: `FF:${title}`, feed: 'calendar', currency: 'USD', time: T, title, previous, estimate, actual: null, ...over });
  const print = (title, previous, estimate, actual, over = {}) => ({ currency: 'USD', time: T, title, previous, estimate, actual, ...over });

  it('reads Myfxbook items: currency from the country, figures from the table', () => {
    const cell = (v) => `&#60;td&#62; ${v} &#60;/td&#62;`;
    const item = (title, slug, cells) => `<item><title>${title}</title><link>https://www.myfxbook.com/forex-economic-calendar/${slug}/x</link>`
      + `<pubDate>Wed, 23 Dec 2026 13:30 GMT</pubDate><description>${cells.map(cell).join('')}</description></item>`;
    const out = myfxEvents(`<rss>${item('United States Core PCE Price Index MoM', 'united-states', ['-5 seconds', '', '0.3%', '0.2%', '0.4%'])}`
      + `${item('Kuwait M2 Money Supply YoY', 'kuwait', ['1h', '', '1.6%', '', ''])}</rss>`);
    expect(out).toEqual([{ time: T, currency: 'USD', title: 'Core PCE Price Index MoM', previous: '0.3%', estimate: '0.2%', actual: '0.4%' }]);
  });

  it('puts each actual on its own event when several print in one minute', () => {
    const events = [ff('Core PCE Price Index m/m', '0.3%', '0.2%'), ff('Personal Spending m/m', '0.3%', '0.3%'), ff('New Home Sales', '701K', '655K')];
    const out = mergeActuals(events, [
      print('PCE Price Index MoM', '0.3%', '0.0%', '0.1%'), // shares a previous with two events, belongs to neither
      print('Personal Spending MoM', '0.3%', '0.3%', '0.5%'),
      print('Core PCE Price Index MoM', '0.3%', '0.2%', '0.4%'),
      print('New Home Sales', '0.701M', '0.66M', '0.68M'), // other units, rounded
    ]);
    expect(out.map((e) => e.actual)).toEqual(['0.4%', '0.5%', '0.68M']);
    expect(events[0].actual).toBeNull(); // the input is not changed
  });

  it('leaves an event alone without a figure in common, another currency or another minute', () => {
    const events = [ff('GDP m/m', '-0.3%', '0.2%')];
    expect(mergeActuals(events, [print('GDP MoM', '1.1%', '0.9%', '0.4%')])[0].actual).toBeNull();
    expect(mergeActuals(events, [print('GDP MoM', '-0.3%', '0.2%', '0.4%', { currency: 'CAD' })])[0].actual).toBeNull();
    expect(mergeActuals(events, [print('GDP MoM', '-0.3%', '0.2%', '0.4%', { time: T + 1800 })])[0].actual).toBeNull();
    expect(mergeActuals(events, [print('Retail Sales', '-0.3%', '0.7%', '0.4%')])[0].actual).toBeNull(); // one number by chance, no word shared
    expect(mergeActuals(events, [print('GDP MoM', '-0.3%', '0.2%', null)])[0].actual).toBeNull(); // not printed yet
  });
});

describe('news text and times', () => {
  it('leaves an impossible numeric entity as written instead of throwing', () => {
    expect(decodeEntities('Fed &amp; ECB &#8211; &#99999999; &#x41;')).toBe('Fed & ECB – &#99999999; A');
  });

  it('reads a zone-less calendar stamp as UTC, whatever the machine zone', () => {
    expect(utcUnix('2026-12-15 13:30:00')).toBe(Date.UTC(2026, 11, 15, 13, 30) / 1000);
    expect(utcUnix('2026-12-15')).toBe(Date.UTC(2026, 11, 15) / 1000);
    expect(utcUnix('2026-12-15T13:30:00-05:00')).toBe(Date.UTC(2026, 11, 15, 18, 30) / 1000);
    expect(utcUnix(1_765_800_000)).toBe(1_765_800_000);
    expect(utcUnix('soon')).toBeNull();
  });
});

describe('rescheduled calendar events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxorbit-cal-'));
  let db;
  beforeAll(async () => {
    process.env.FXORBIT_DB_FILE = path.join(dir, 'cal.db');
    const { vi } = await import('vitest');
    vi.resetModules();
    db = await import('../server/db/sqlite.js');
    await db.initDb();
  });
  afterAll(() => {
    delete process.env.FXORBIT_DB_FILE;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('drops the old time of an event the latest pull moved, and nothing outside the pulled week', async () => {
    const ev = (id, time, impact = 'high') => ({ id, kind: 'event', feed: 'calendar', time, title: id, impact, currencies: ['USD'] });
    await db.saveNewsItems([ev('FF:1000:Fed speaks', 1000), ev('FF:5000:CPI', 5000), ev('FF:90:Old week', 90), ev('RSS:1', 1500, 'low')]);
    const removed = await db.pruneCalendar('FF:', ['FF:2000:Fed speaks', 'FF:5000:CPI'], 1000, 5000);
    expect(removed).toBe(1);
    const ids = (await db.recentNews({ limit: 50 })).map((r) => r.id).sort();
    expect(ids).toEqual(['FF:5000:CPI', 'FF:90:Old week', 'RSS:1']);
  });
});
