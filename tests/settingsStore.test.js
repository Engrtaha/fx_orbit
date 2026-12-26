import { describe, expect, it, vi } from 'vitest';
import { seedStorage } from './setup.js';

// Seed before importing: settings.js reads localStorage at module level nowhere,
// but every page calls loadSettings() during its first render.
seedStorage({});
const { loadSettings, DEFAULT_ENABLED, isTradingPaused, stopTradingForToday, resumeTrading, saveSettings } = await import('../src/data/settings.js');

const store = (obj) => localStorage.setItem('fxorbit-settings', typeof obj === 'string' ? obj : JSON.stringify(obj));

describe('settings read back from localStorage', () => {
  it('falls back to the defaults when the record is not an object', () => {
    for (const raw of ['null', '"a string"', '[1,2]', '42', '{ not json']) {
      store(raw);
      expect(loadSettings().profileName).toBe('Trader');
      expect(loadSettings().pairs.length).toBeGreaterThan(0);
    }
  });

  it('never lets a stored null override a value a page dereferences', () => {
    store({
      profileName: null, aiBaseUrl: null, tvBackendUrl: null, aiModel: null,
      riskPerTrade: null, tvEnabled: null, autoTrade: null, initialBalance: 'lots',
    });
    const s = loadSettings();
    expect(() => s.profileName.split(' ')).not.toThrow();
    expect(() => s.aiBaseUrl.replace(/\/$/, '')).not.toThrow();
    expect(() => s.tvBackendUrl.replace(/\/+$/, '')).not.toThrow();
    expect(typeof s.tvEnabled).toBe('boolean');
    expect(Array.isArray(s.autoTrade)).toBe(true);
    expect(Number.isFinite(s.riskPerTrade)).toBe(true);
    expect(Number.isFinite(s.initialBalance)).toBe(true);
  });

  it('opens on the live feed, switches an older saved set on once, and then keeps the user\'s choice', () => {
    store({});
    expect(loadSettings().tvEnabled).toBe(true);
    store({ tvEnabled: false }); // saved under the old default
    expect(loadSettings()).toMatchObject({ tvEnabled: true, tvDefaultRev: 1 });
    saveSettings({ tvEnabled: false }); // switched off in Settings
    expect(loadSettings().tvEnabled).toBe(false);
  });

  it('keeps pairs a usable string array', () => {
    store({ pairs: 'EUR/USD' });
    expect(loadSettings().pairs).toEqual([...DEFAULT_ENABLED]);
    store({ pairs: ['BTC/USD', 7, '', 'BTC/USD'] });
    expect(loadSettings().pairs).toEqual(['BTC/USD']);
    store({ pairs: [] });
    expect(loadSettings().pairs.length).toBeGreaterThan(0); // an empty universe draws no page
  });

  it('drops keys the app has no meaning for and keeps real values', () => {
    store({ injected: { attacker: true }, aiApiKey: 'sk-test', newsApiKey: '' });
    const s = loadSettings();
    expect('injected' in s).toBe(false);
    expect(s.aiApiKey).toBe('sk-test');
    expect(s.newsApiKey).toBe(''); // an emptied field is a choice, not corruption
  });

  it('accepts activeStrategyData only as an object or null', () => {
    store({ activeStrategyData: 'junk' });
    expect(loadSettings().activeStrategyData).toBeNull();
    store({ activeStrategyData: { title: 'Breakout', entryRules: ['buy'] } });
    expect(loadSettings().activeStrategyData.title).toBe('Breakout');
  });

  it('does not rewrite defaultPair against the user wishes', () => {
    store({ pairs: ['BTC/USD'], defaultPair: 'XAU/USD' });
    expect(loadSettings().defaultPair).toBe('XAU/USD');
  });

  it('pauses new trading until the next UTC midnight and can resume early', () => {
    store({});
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-10-12T16:00:00Z'));
      const until = stopTradingForToday();
      expect(until).toBe(Date.parse('2026-10-13T00:00:00Z'));
      expect(isTradingPaused()).toBe(true);
      expect(loadSettings().tradingPausedUntil).toBe(until);

      vi.setSystemTime(new Date('2026-10-13T00:00:00Z'));
      expect(isTradingPaused()).toBe(false);

      vi.setSystemTime(new Date('2026-10-12T17:00:00Z'));
      stopTradingForToday();
      expect(resumeTrading()).toBe(0);
      expect(isTradingPaused()).toBe(false);
    } finally {
      vi.useRealTimers();
      store({});
    }
  });
});

describe('form numbers and reset', () => {
  it('refuses a blank or text field instead of saving 0, and clamps the rest', async () => {
    const { readNumber, MAX_RISK_PCT } = await import('../src/utils/fields.js');
    expect(readNumber('', 0, 50)).toBeNull();
    expect(readNumber('abc', 0, 50)).toBeNull();
    expect(readNumber(undefined, 0, 50)).toBeNull();
    expect(readNumber('0', 0, 50)).toBe(0); // a typed 0 is a real choice (limit off)
    expect(readNumber('100', 0.1, MAX_RISK_PCT)).toBe(10);
    expect(readNumber('2.6', 1, 10, { int: true })).toBe(3);
  });

  it('keeps API keys, the bot and the account on a reset', async () => {
    const { saveSettings, resetSettings } = await import('../src/data/settings.js');
    saveSettings({ aiApiKey: 'sk-test', telegramToken: 'bot-test', initialBalance: 500, accountSince: 123, riskPerTrade: 5, dailyLossLimitPct: 9 });
    const fresh = resetSettings();
    expect(fresh).toMatchObject({ aiApiKey: 'sk-test', telegramToken: 'bot-test', initialBalance: 500, accountSince: 123 });
    expect(fresh.dailyLossLimitPct).not.toBe(9);
  });

  it('does not throw when storage is full', async () => {
    const { saveSettings } = await import('../src/data/settings.js');
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => saveSettings({ riskPerTrade: 3 })).not.toThrow();
    } finally {
      spy.mockRestore();
      warn.mockRestore();
    }
  });
});

describe('chart layers added later', () => {
  it('are switched on once in an older saved set, and stay off when turned off', () => {
    store({ chartLayers: ['fvg'] });
    expect(loadSettings().chartLayers).toEqual(['fvg', 'hvn', 'walls']);
    saveSettings({ chartLayers: ['fvg'] });
    expect(loadSettings().chartLayers).toEqual(['fvg']);
  });
});
