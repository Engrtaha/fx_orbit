import { describe, expect, it } from 'vitest';
import { seedStorage } from './setup.js';

seedStorage({
  pairs: ['US100', 'XAU/USD'],
  defaultPair: 'US100',
  activeStrategy: 'Legacy Dip Book',
  activeStrategyData: { title: 'Legacy Dip Book', pair: 'US100', analysis: 'one paragraph', entryRules: ['buy dips'], riskRules: ['1.4x ATR stop'] },
});
const book = await import('../src/data/strategyBook.js');
const { loadStrategies, loadSettings, saveSettings, saveStrategies } = await import('../src/data/settings.js');

const seed = (over = {}) => book.normalizeStrategy({
  title: 'Alpha Book', pair: 'US100',
  analysis: ['reads momentum'], entryRules: ['EMA-9 cross up'], riskRules: ['stop 1.4x ATR'],
  ...over,
});

describe('normalizeStrategy', () => {
  it('gives every entry an id, a shape and timestamps', () => {
    const s = seed();
    expect(s.id).toMatch(/^s-/);
    expect(s.origin).toBe('manual');
    expect(s.armed).toBe(false);
    expect(s.createdAt).toBeGreaterThan(0);
    expect(s.parents).toEqual([]);
  });

  it('coerces loose model output into clean string lists', () => {
    const s = book.normalizeStrategy({ title: ' X ', analysis: 'one block', entryRules: [' a ', '', 5], riskRules: null });
    expect(s.title).toBe('X');
    expect(s.analysis).toEqual(['one block']);
    expect(s.entryRules).toEqual(['a', '5']);
    expect(s.riskRules).toEqual([]);
  });

  it('rejects an unknown origin instead of inventing one', () => {
    expect(book.normalizeStrategy({ title: 'T', origin: 'vibes' }).origin).toBe('manual');
  });
});

describe('loadLibrary', () => {
  it('imports the pre-library active strategy exactly once', () => {
    const first = book.loadLibrary();
    expect(first).toHaveLength(1);
    expect(first[0].title).toBe('Legacy Dip Book');
    expect(loadStrategies()).toHaveLength(1);
    expect(book.loadLibrary()).toHaveLength(1);
  });

  it('adds the researched books once, unarmed, after the user\'s own, and leaves a deleted one deleted', async () => {
    const before = loadStrategies();
    saveSettings({ researchedAdded: 0 });
    const first = book.loadLibrary();
    expect(first.map((b) => b.id)).toEqual([...before.map((b) => b.id), ...book.RESEARCHED.map((r) => r.id)]);
    expect(first.filter((b) => b.origin === 'research').every((b) => !b.armed && !b.backtest)).toBe(true);
    await Promise.resolve(); // the flag is saved after the call returns
    expect(loadSettings().researchedAdded).toBe(book.RESEARCHED_VERSION);
    saveStrategies(first.filter((b) => b.id !== 'r-xau-d20'));
    expect(book.loadLibrary().some((b) => b.id === 'r-xau-d20')).toBe(false);
    saveStrategies(before); // the tests below start from the library as it was
  });

  it('upgrades a version-1 library: new books, new rules for untouched copies, the user\'s own left alone', async () => {
    const before = loadStrategies();
    const old = (id, over = {}) => book.normalizeStrategy({ ...book.RESEARCHED.find((r) => r.id === id).book, id, chandelier: false, rr: 2.5, holdWeekend: false, ...over });
    saveStrategies([old('r-xau-d55'), old('r-xau-d20', { armed: true }), { ...old('r-xau-d55-4h'), updatedAt: Date.now() + 5 }]);
    saveSettings({ researchedAdded: 1 });
    const lib = book.loadLibrary();
    const get = (id) => lib.find((b) => b.id === id);
    expect(get('r-xau-d55')).toMatchObject({ holdWeekend: true, chandelier: true, backtest: null }); // untouched: the new rule
    expect(get('r-xau-d20')).toMatchObject({ holdWeekend: false, armed: true }); // armed: theirs
    expect(get('r-xau-d55-4h').holdWeekend).toBe(false); // edited: theirs
    expect(get('r-xau-pull-4h')).toMatchObject({ holdWeekend: true, armed: false }); // new in version 2
    expect(lib.some((b) => b.id === 'r-btc-d55')).toBe(false); // deleted under version 1: stays deleted
    await Promise.resolve();
    saveStrategies(before);
  });
});

describe('library edits', () => {
  it('adds to the front and never duplicates an id', () => {
    const a = seed({ id: 'a' });
    const b = seed({ id: 'b', title: 'Beta Book' });
    const list = book.addStrategy(book.addStrategy([], a), b);
    expect(list.map((s) => s.id)).toEqual(['b', 'a']);
    expect(book.addStrategy(list, { ...a, title: 'renamed' })).toHaveLength(2);
  });

  it('updates in place, keeping the original creation time', () => {
    const created = Date.now() - 5000;
    const list = [seed({ id: 'a', createdAt: created, updatedAt: created })];
    const [out] = book.updateStrategy(list, 'a', { title: 'Alpha Renamed', entryRules: ['new rule'] });
    expect(out.title).toBe('Alpha Renamed');
    expect(out.entryRules).toEqual(['new rule']);
    expect(out.createdAt).toBe(created);
    expect(out.updatedAt).toBeGreaterThanOrEqual(created);
  });

  it('removes one strategy and leaves its siblings alone', () => {
    const list = [seed({ id: 'a' }), seed({ id: 'b' })];
    expect(book.removeStrategy(list, 'a').map((s) => s.id)).toEqual(['b']);
  });

  it('arms only the targeted strategy', () => {
    const list = [seed({ id: 'a' }), seed({ id: 'b' })];
    const armed = book.armStrategy(list, 'a', true);
    expect(armed.find((s) => s.id === 'a').armed).toBe(true);
    expect(armed.find((s) => s.id === 'b').armed).toBe(false);
  });
});

describe('mergeStrategies', () => {
  it('unions the rules and records both parents', () => {
    const a = seed({ id: 'a', title: 'Dip Hunter Strategy', pair: 'US100', entryRules: ['shared rule', 'a only'] });
    const b = seed({ id: 'b', title: 'Breakout Rider Strategy', pair: 'US100', entryRules: ['shared rule', 'b only'], riskRules: ['daily loss cap 3%'] });
    const merged = book.mergeStrategies(a, b);
    expect(merged.origin).toBe('merged');
    expect(merged.parents).toEqual(['a', 'b']);
    expect(merged.title).toBe('Dip Hunter × Breakout Rider Merge');
    expect(merged.pair).toBe('US100');
    expect(merged.entryRules).toEqual(['shared rule', 'a only', 'b only']);
    expect(merged.riskRules).toContain('daily loss cap 3%');
  });

  it('keeps every parent rule instead of truncating the union', () => {
    const many = (p) => Array.from({ length: 9 }, (_, i) => `${p}${i}`);
    const merged = book.mergeStrategies(
      seed({ id: 'a', pair: 'US100', entryRules: many('a') }),
      seed({ id: 'b', pair: 'XAU/USD', entryRules: many('b') }),
    );
    expect(merged.entryRules).toHaveLength(18);
    expect(merged.analysis.join(' ')).toContain('different pairs');
  });

  it('keeps both directions when one parent is short and the other long', () => {
    const merged = book.mergeStrategies(
      seed({ id: 'a', entryRules: ['red candle confirms bearish trend, sell'], riskRules: ['stop above the swing'] }),
      seed({ id: 'b', entryRules: ['green candle confirms bullish trend, buy'], riskRules: ['stop below the swing'] }),
    );
    expect(merged.entryRules.some((r) => /sell/i.test(r))).toBe(true);
    expect(merged.entryRules.some((r) => /buy/i.test(r))).toBe(true);
    expect(merged.analysis.join(' ')).toMatch(/both a long setup and a short setup/);
  });

  it('does not claim two-sidedness for same-direction parents', () => {
    const merged = book.mergeStrategies(
      seed({ id: 'a', entryRules: ['buy the dip'] }),
      seed({ id: 'b', entryRules: ['buy the breakout'] }),
    );
    expect(merged.analysis.join(' ')).not.toMatch(/short setup/);
  });
});

describe('bookDirections', () => {
  it('reads the traded directions out of a book\'s own rules', () => {
    expect(book.bookDirections({ entryRules: ['sell when red'], riskRules: [] })).toEqual(['bear']);
    expect(book.bookDirections({ entryRules: ['buy when green'], riskRules: [] })).toEqual(['bull']);
    expect(book.bookDirections({ entryRules: ['buy green'], riskRules: ['stop below for shorts'] })).toEqual(['bull', 'bear']);
    expect(book.bookDirections({ entryRules: ['enter on FVG inversion'], riskRules: [] })).toEqual([]);
  });
});

describe('strategy timeframes', () => {
  const dipHunter = {
    title: 'Dip Hunter Strategy',
    pair: 'XAU/USD',
    analysis: [
      'Waiting for a candlestick pattern on the one-minute chart, watching the trend '
      + 'on the four-hour chart and switching to the five-minute chart for the FVG inversion.',
    ],
    entryRules: [
      'Low of previous 1-minute candle is broken',
      'Green candle on one-minute chart',
      'Inversion of FVG indicator on five-minute chart',
    ],
    riskRules: ['Stop loss above high of previous day'],
  };

  it('reads the traded timeframes out of the rules themselves', () => {
    expect(book.detectTimeframes(dipHunter)).toEqual(['1m', '5m']);
  });

  it('skips a higher-timeframe filter that only lives in the analysis prose', () => {
    expect(book.detectTimeframes({ ...dipHunter, analysis: ['watch the four-hour chart for trend'] })).toEqual(['1m', '5m']);
    expect(book.detectTimeframes({ ...dipHunter, entryRules: [...dipHunter.entryRules, 'watch the four-hour chart for trend'] })).toEqual(['1m', '5m', '4H']);
  });

  it('does not mistake risk-rule durations for timeframes', () => {
    const s = { title: 'Momentum', entryRules: ['exit after 4 hours of stagnation'], riskRules: ['daily loss cap of 3%'] };
    expect(book.detectTimeframes(s)).toBeNull();
  });

  it('needs a chart context word in the rule before counting a timeframe', () => {
    expect(book.detectTimeframes({ title: 'Scalper', entryRules: ['enter on 5m'] })).toBeNull();
    expect(book.detectTimeframes({ title: 'Scalper', entryRules: ['enter on the 5m bar'] })).toEqual(['5m']);
  });

  it('counts a timeframe named in the title without any context word', () => {
    expect(book.detectTimeframes({ title: '15m Momentum Rider', entryRules: ['EMA cross'] })).toEqual(['15m']);
  });

  it('stores the detection on normalize and lets an explicit list win', () => {
    expect(book.normalizeStrategy(dipHunter).timeframes).toEqual(['1m', '5m']);
    expect(book.normalizeStrategy({ ...dipHunter, timeframes: ['5m'] }).timeframes).toEqual(['5m']);
    expect(book.normalizeStrategy({ ...dipHunter, timeframes: [] }).timeframes).toEqual([]);
    expect(book.normalizeStrategy({ title: 'T', timeframes: ['5m', '2h', 'nope'] }).timeframes).toEqual(['5m']);
  });

  it('allowedTimeframes always returns a usable, ordered list', () => {
    expect(book.allowedTimeframes(null)).toEqual(['1m', '5m', '15m', '1H', '4H', '1D']);
    expect(book.allowedTimeframes({})).toEqual(['1m', '5m', '15m', '1H', '4H', '1D']);
    expect(book.allowedTimeframes({ timeframes: [] })).toEqual(['1m', '5m', '15m', '1H', '4H', '1D']);
    expect(book.allowedTimeframes(dipHunter)).toEqual(['1m', '5m']);
    expect(book.allowedTimeframes({ ...dipHunter, timeframes: ['1m'] })).toEqual(['1m']);
  });

  it('formats a timeframe list the way the pages say it', () => {
    expect(book.timeframeLabel(['1m'])).toBe('1m');
    expect(book.timeframeLabel(['1m', '5m'])).toBe('1m and 5m');
    expect(book.timeframeLabel(['1m', '5m', '15m'])).toBe('1m, 5m and 15m');
  });

  it('merges the union of restricted parents, and stays open when either is', () => {
    const a = seed({ id: 'a', entryRules: ['enter on the 1m candle'] });
    const b = seed({ id: 'b', entryRules: ['enter on the 15m candle'] });
    const open = seed({ id: 'c' });
    expect(book.mergeStrategies(a, b).timeframes).toEqual(['1m', '15m']);
    expect(book.mergeStrategies(a, open).timeframes).toEqual([]);
  });
});

describe('applyActive', () => {
  it('mirrors the chosen strategy into settings for the other pages', () => {
    const list = [seed({ id: 'a', title: 'Chosen Book' })];
    const active = book.applyActive(list, 'a');
    expect(active.id).toBe('a');
    const s = JSON.parse(localStorage.getItem('fxorbit-settings'));
    expect(s.activeStrategyId).toBe('a');
    expect(s.activeStrategy).toBe('Chosen Book');
    expect(s.activeStrategyData.entryRules).toEqual(['EMA-9 cross up']);
  });

  it('clears the mirror when nothing is active', () => {
    book.applyActive([seed({ id: 'a' })], 'a');
    expect(book.applyActive([seed({ id: 'a' })], '')).toBeNull();
    const s = JSON.parse(localStorage.getItem('fxorbit-settings'));
    expect(s.activeStrategy).toBe('');
    expect(s.activeStrategyData).toBeNull();
  });
});

describe('explicit trade fields', () => {
  it('fills rr, hold and setup from the rule text of an older record', () => {
    const s = book.normalizeStrategy({
      title: 'Liquidity Sweep Reversal',
      analysis: ['Validated inside session liquidity windows.'],
      entryRules: ['Sell the sweep of buy-side liquidity'],
      riskRules: ['TP at 1:4.5 risk to reward', 'Time-stop: exit after 6 hours of stagnation'],
    });
    expect(s).toMatchObject({ rr: 4.5, holdHours: 6, setup: 'reversal' });
  });

  it('does not call a trend book a reversal book over "session liquidity"', () => {
    const s = book.normalizeStrategy({
      title: 'EMA Trend-Following Strategy',
      analysis: ['Validated inside session liquidity windows before entry.'],
      entryRules: ['Trade only in the long direction while price holds the 21-EMA'],
      riskRules: ['Stop loss at 1.2× ATR(14)'],
    });
    expect(s).toMatchObject({ rr: null, holdHours: null, setup: 'trend' });
  });

  it('keeps an explicit field — null included — over what the text says', () => {
    const s = book.normalizeStrategy({ riskRules: ['TP at 1:4.5'], rr: null, holdHours: 2, setup: 'trend' });
    expect(s).toMatchObject({ rr: null, holdHours: 2, setup: 'trend' });
    expect(book.normalizeStrategy({ maxHoldHours: 3 }).holdHours).toBe(3); // the model's key
    expect(book.normalizeStrategy({ rr: 99, holdHours: -1, setup: 'chaos' })).toMatchObject({ rr: null, holdHours: null });
  });

  it('merges to the first target and the longer hold', () => {
    const a = book.normalizeStrategy({ title: 'A', entryRules: ['Fade the sweep'], rr: 4.5, holdHours: 2 });
    const b = book.normalizeStrategy({ title: 'B', entryRules: ['Buy the EMA cross'], rr: 2, holdHours: 6 });
    const m = book.mergeStrategies(a, b);
    expect(m).toMatchObject({ rr: 4.5, holdHours: 6, setup: 'reversal' });
    expect(m.analysis.join(' ')).toContain('enter differently');
  });
});

describe('bookDirections ignores direction words that name no trade', () => {
  it('reads "short-term", "sell-side" and "long wick" as context, not a side', () => {
    expect(book.bookDirections({ entryRules: ['Sell when the long wick rejects, short-term'], riskRules: [] })).toEqual(['bear']);
    expect(book.bookDirections({ entryRules: ['Buy after a sell-side sweep'], riskRules: [] })).toEqual(['bull']);
    expect(book.bookDirections({ entryRules: ['Go long above the long-term EMA'], riskRules: [] })).toEqual(['bull']);
  });
});

describe('ADX filter field', () => {
  it('is on only when the record sets it to true', async () => {
    const { normalizeStrategy } = await import('../src/data/strategyBook.js');
    expect(normalizeStrategy({ adxFilter: true }).adxFilter).toBe(true);
    expect(normalizeStrategy({ adxFilter: 'yes', entryRules: ['ADX above 25'] }).adxFilter).toBe(false);
    expect(normalizeStrategy({ setup: 'breakout' }).setup).toBe('breakout');
    expect(normalizeStrategy({ setup: 'reversal', adxFilter: true }).adxFilter).toBe(false); // would never match its backtest
  });
});

describe('backtest run counter', () => {
  it('keeps a positive whole count and drops anything else', async () => {
    const { normalizeStrategy } = await import('../src/data/strategyBook.js');
    expect(normalizeStrategy({ backtestRuns: 3 }).backtestRuns).toBe(3);
    expect(normalizeStrategy({ backtestRuns: -1 }).backtestRuns).toBe(0);
    expect(normalizeStrategy({}).backtestRuns).toBe(0);
  });
});

describe('model replies cannot arm a book', () => {
  it('drops app-only fields a reply echoes back', () => {
    const reply = {
      id: 'st-existing', title: 'Echo', pair: 'EUR/USD', entryRules: ['Buy the 9/21 EMA cross'],
      armed: true, backtest: { version: 99, passed: true, avgR: 1 }, backtestRuns: 7, forward: { n: 30 }, simulated: true,
    };
    const b = book.normalizeStrategy(book.fromModel(reply));
    expect(b).toMatchObject({ armed: false, backtest: null, backtestRuns: 0, forward: null, simulated: false, title: 'Echo' });
    expect(b.id).not.toBe('st-existing');
    expect(b.entryRules).toEqual(['Buy the 9/21 EMA cross']);
  });

  it('shows a model only the rules, not the backtest or armed state', () => {
    const shown = book.forModel(book.normalizeStrategy({ id: 'st-1', title: 'T', armed: true, backtest: { passed: true } }));
    expect(shown).not.toHaveProperty('armed');
    expect(shown).not.toHaveProperty('backtest');
    expect(shown).not.toHaveProperty('id');
    expect(shown.title).toBe('T');
  });
});
