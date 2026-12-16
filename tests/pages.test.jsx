import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { seedStorage } from './setup.js';

// Every page rendered the way the browser first paints it, against seeded data:
// a $126 account started at a known moment, a reversal book at 1:4.5 held 6h,
// one live signal, and an archive with an old oversized trade that must stay
// out of the balance. Effects do not run in a server render, so this checks
// what each page draws from state — the numbers this release changed — not
// its timers or network calls.
const ACCOUNT_START = Date.now() - 3600e3;
const book = {
  id: 's-rev', title: 'Liquidity Sweep Reversal', pair: 'XAU/USD',
  analysis: ['Fade sweeps at range extremes.'],
  entryRules: ['Sell the sweep of buy-side liquidity'],
  riskRules: ['Stop beyond the sweep wick'],
  origin: 'manual', parents: [], timeframes: ['15m'], armed: false, simulated: false,
  directions: ['bear'], rr: 4.5, holdHours: 6, setup: 'reversal',
  createdAt: Date.now(), updatedAt: Date.now(),
};
seedStorage({
  pairs: ['US100', 'XAU/USD', 'EUR/USD'], defaultPair: 'XAU/USD',
  initialBalance: 126, riskPerTrade: 2, accountSince: ACCOUNT_START,
  activeStrategyId: book.id, activeStrategy: book.title, activeStrategyData: book,
});
localStorage.setItem('fxorbit-strategies', JSON.stringify([book]));
localStorage.setItem('fxorbit-signals', JSON.stringify({
  active: [{
    id: 'SIG-1', symbol: 'XAU/USD', tf: '15m', side: 'SHORT', entry: 2400, sl: 2410, tp: 2355,
    slPips: 100, tpPips: 450, rr: 4.5, confidence: 70, summary: '', mode: 'my', decimals: 2,
    strategyRules: { name: book.title, rules: '', rr: 4.5, holdHours: 6, setup: 'reversal' },
    reversal: { side: 'SHORT', kind: 'sweep', label: 'Bearish liquidity-sweep reversal' },
    createdAt: Date.now(),
  }],
  closed: [],
}));

const { engine } = await import('../src/data/marketEngine.js');
engine.start();
clearInterval(engine.timer);
engine.timer = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T16:00:00Z'));
});
afterEach(() => vi.useRealTimers());
engine.loadTrades([
  // Booked before the account started: the old flat-0.1-lot loss stays in History only.
  { id: 'T-916', symbol: 'US100', side: 'BUY', status: 'closed', lots: 0.1, entry: 24000, sl: 23762, tp: 24595, exit: 23762, pips: -237.5, pnl: -237.5, exitReason: 'SL Hit', openedAt: ACCOUNT_START - 7200e3, closedAt: ACCOUNT_START - 3600e3 },
  { id: 'T-1100', symbol: 'XAU/USD', side: 'SELL', status: 'closed', lots: 0.0025, entry: 2400, sl: 2410, tp: 2355, exit: 2355, pips: 450, pnl: 11.25, exitReason: 'TP Hit', openedAt: ACCOUNT_START + 60e3, closedAt: ACCOUNT_START + 600e3 },
  { id: 'T-OPEN-1', symbol: 'US100', side: 'BUY', status: 'open', lots: 0.1, entry: 24000, sl: 23762, tp: 24595, source: 'AI Signal', openedAt: ACCOUNT_START + 120e3 },
  { id: 'T-OPEN-2', symbol: 'XAU/USD', side: 'SELL', status: 'open', lots: 0.0025, entry: 2400, sl: 2410, tp: 2355, source: 'Strategy', openedAt: ACCOUNT_START + 180e3 },
]);

const render = async (path, file) => {
  const { default: Page } = await import(`../src/pages/${file}.jsx`);
  return renderToString(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>);
};
// React interleaves text with comment markers; compare against the plain text.
const text = (html) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('trade detail window', () => {
  it('is a modal dialog and marks an open trade at the live price only', async () => {
    const { default: TradeDetail } = await import('../src/components/TradeDetail.jsx');
    const t = engine.getTrades().find((x) => x.id === 'T-OPEN-2');
    const s = engine.getState('XAU/USD');
    const was = { tv: s.tv, lastLiveMid: s.lastLiveMid };
    s.tv = false; // feed down: no live mark
    let out = text(renderToString(<TradeDetail trade={t} onClose={() => {}} />));
    expect(out).toContain('no live price');
    s.tv = true;
    s.lastLiveMid = 2390;
    s.liveTfs?.add('1m');
    const html = renderToString(<TradeDetail trade={t} onClose={() => {}} />);
    out = text(html);
    expect(html).toContain('aria-modal="true"');
    expect(out).toContain('Live price');
    expect(out).toMatch(/\+100\.0/); // SELL 2400 -> 2390 on gold (pip 0.1)
    Object.assign(s, was);
  });
});

describe('trade review', () => {
  it('a closed trade offers the journal, screenshots and comments', async () => {
    const { default: TradeDetail } = await import('../src/components/TradeDetail.jsx');
    const t = engine.getTrades().find((x) => x.id === 'T-1100');
    const out = text(renderToString(<TradeDetail trade={t} onClose={() => {}} />));
    expect(out).toContain('Journal');
    expect(out).toContain('Followed the plan');
    expect(out).toContain('Moved stop');
    expect(out).toContain('Screenshots (0/3)');
    expect(out).toContain('Comments');
  });
});

describe('prop-firm panel', () => {
  it('checks the current account against a challenge', async () => {
    const t = text(await render('/portfolio', 'PortfolioPage'));
    expect(t).toContain('Prop-firm challenge check');
    expect(t).toMatch(/IN PROGRESS — Needs/); // +$11.25 on $126 is 8.9%, short of 10% and of 4 days
  });
});

describe('pages say what they count', () => {
  it('History explains that its totals start at the account start, and that saved trades are not loaded', async () => {
    const t = text(await render('/history', 'HistoryPage'));
    expect(t).toContain('The four totals count trades closed since the account start');
    expect(t).toContain('Saved trades are not loaded yet');
  });
});

describe('pages render against seeded state', () => {
  it('Portfolio counts only the current account', async () => {
    await import('../src/data/signalEngine'); // App.jsx loads it at startup: live signals count as open
    const t = text(await render('/portfolio', 'PortfolioPage'));
    expect(t).toContain('$137.25');            // 126 + 11.25 — the -$237.50 is before the start
    expect(t).not.toContain('237.50');
    expect(t).toContain('1W / 0L of 1 closed');
    expect(t).toContain('XAU/USD · +$11.25');  // best trade
    expect(t).toContain('Open Trades 3'); // 2 trades + the live signal, as on the Dashboard
  });

  it('Dashboard shows the same balance as Portfolio', async () => {
    const t = text(await render('/', 'DashboardPage'));
    expect(t).toContain('$137.25');
    expect(t).toContain('Open Trades 3'); // 2 trades + the live signal
    expect(t).toContain('1 on signals');
  });

  it('History still lists every archived trade', async () => {
    const t = text(await render('/history', 'HistoryPage'));
    expect(t).toContain('T-916');
    expect(t).toContain('T-1100');
  });

  it('Signals shows the book R:R and reversal while holding the pair until TP, SL, manual or weekend close', async () => {
    const t = text(await render('/signals', 'SignalsPage'));
    expect(t).toContain('risk:reward of 1:4.5');
    expect(t).toContain('R:R 1:4.5');
    expect(t).toContain('Reversal');
    expect(t).toContain('TP, SL, manual or weekend close');
    expect(t).toContain('One open trade per pair');
    expect(t).toContain('Waiting for TP, SL, manual or weekend close — XAU/USD');
    expect(t).not.toContain('expires in');
  });

  it('Signals lists every open trade counted by Dashboard', async () => {
    const t = text(await render('/signals', 'SignalsPage'));
    expect(t).toContain('Open trades 2 live');
    expect(t).toContain('T-OPEN-1');
    expect(t).toContain('T-OPEN-2');
    expect(t).toContain('AI Signal');
    expect(t).toContain('Strategy');
  });

  it('Signals offers manual close, strategy switching and a stop-for-today control', async () => {
    const t = text(await render('/signals', 'SignalsPage'));
    expect(t).toContain('Stop trading for today');
    expect(t).toContain('Close trade');
    expect(t).toContain('Close signal');
    expect(t).toContain('Switch strategy');
    expect(t).toContain('New entries enabled');
  });

  it('Signals shows the persisted pause state and keeps manual close available', async () => {
    const { saveSettings } = await import('../src/data/settings.js');
    saveSettings({ tradingPausedUntil: Date.parse('2026-10-13T00:00:00Z') });
    try {
      const t = text(await render('/signals', 'SignalsPage'));
      expect(t).toContain('Trading paused for today');
      expect(t).toContain('Resume trading');
      expect(t).toContain('Trading paused — resume to generate signals');
      expect(t).toContain('Close trade');
      expect(t).toContain('Close signal');
    } finally {
      saveSettings({ tradingPausedUntil: 0 });
    }
  });

  it('Signals removes trades once their weekend close is booked', async () => {
    for (const trade of engine.getTrades().filter((t) => t.status === 'open')) {
      engine.closeTrade(trade, trade.entry, 'Weekend Close');
    }
    const t = text(await render('/signals', 'SignalsPage'));
    expect(t).toContain('Open trades 0 live');
    expect(t).toContain('No open trades right now.');
    expect(t).not.toContain('T-OPEN-1');
    expect(t).not.toContain('T-OPEN-2');
  });

  it('Strategies shows the explicit trade fields', async () => {
    const t = text(await render('/strategies', 'StrategiesPage'));
    expect(t).toContain('Reversal · R:R 1:4.5 · hold 6h');
  });

  it('Telegram Bot shows the wiring form and the alert that would be sent', async () => {
    const t = text(await render('/telegram', 'TelegramPage'));
    expect(t).toContain('Bot token');
    expect(t).toContain('Chat ID');
    expect(t).toContain('Notify me when a new signal appears on Trade Signals');
    expect(t).toContain('FxOrbit signal — XAU/USD SHORT'); // seeded live signal, not the sample
    expect(t).toContain('R:R 1:4.5');
    expect(t).toContain('FX/index weekend close');
    expect(t).toContain('Send test message');
    expect(t).toContain('Alerts stay off'); // nothing saved yet
  });

  it('Charts shows the US100 spread with two decimals', async () => {
    const { default: PriceChart } = await import('../src/components/PriceChart.jsx');
    const pair = engine.getState('US100');
    const html = renderToString(
      <PriceChart pair={pair} symbol="US100" tf="15m" onTfChange={() => {}} signal={null} />,
    );
    expect(text(html)).toContain('Spread 0.68 pips');
  });

  it('Charts, News, Sessions and Settings draw without throwing', async () => {
    expect(text(await render('/charts', 'ChartsPage'))).toContain('XAU/USD');
    expect(text(await render('/news', 'NewsPage'))).toContain('Analyze a news screenshot');
    expect(text(await render('/sessions', 'SessionsPage')).length).toBeGreaterThan(100);
    const settings = text(await render('/settings', 'SettingsPage'));
    expect(settings).toContain('AI Model Integration');
    expect(settings).not.toContain('Unsaved'); // nothing edited yet
  });
});

describe('this release\'s screens, drawn with data', () => {
  it('History shows the journal line and What works with recorded and unrecorded trades', async () => {
    engine.loadTrades([
      { id: 'T-CTX-1', symbol: 'XAU/USD', side: 'BUY', status: 'closed', lots: 0.01, entry: 2400, sl: 2390, tp: 2425, exit: 2425, pips: 250, pnl: 25, exitReason: 'TP Hit', source: 'Strategy', openedAt: ACCOUNT_START + 900e3, closedAt: ACCOUNT_START + 1200e3, context: { setup: 'trend', sessions: ['London'], newsBias: 0.5, mfeR: 2.5, maeR: -0.3 } },
    ]);
    const html = (await render('/history', 'HistoryPage')).replace(/<!-- -->/g, '');
    expect(html).toContain('What works');
    expect(html).toContain('Expectancy');
    expect(html).toContain('needed to break even');
    expect(html).toContain('Strategy'); // grouped by source by default
  });

  it('Strategies draws backtests saved in the old and the new shape', async () => {
    const oldShape = { count: 25, wins: 9, winRate: 0.36, avgR: 0.1, totalR: 2.5, profitFactor: 1.3, maxDrawdownR: 4, passed: true, reason: null, tf: '15m', at: Date.now() };
    const newShape = { ...oldShape, count: 40, breakevenWinRate: 0.29, outOfSample: { count: 12, avgR: 0.05 }, monteCarlo: { p95DrawdownR: 7.5, runs: 1000, reliable: false }, passed: false, reason: 'profit factor 1.1 is below 1.2' };
    localStorage.setItem('fxorbit-strategies', JSON.stringify([
      { ...book, id: 's-old', title: 'Old shape', armed: true, backtest: oldShape },
      { ...book, id: 's-new', title: 'New shape', backtest: newShape },
    ]));
    const html = (await render('/strategies', 'StrategiesPage')).replace(/<!-- -->/g, '');
    expect(html).toContain('Backtest 15m: 25 trades');
    expect(html).toContain('breakeven 29%');
    expect(html).toContain('recent 30%: 12 trades +0.05R');
    expect(html).toContain('under 200 trades, rough');
    expect(html).toContain('profit factor 1.1 is below 1.2');
    localStorage.setItem('fxorbit-strategies', JSON.stringify([book]));
  });

  it('Settings shows the new limits and backtest thresholds', async () => {
    const html = await render('/settings', 'SettingsPage');
    for (const label of ['Daily loss limit', 'Max open positions leaning the same way', 'minimum trades to arm', 'minimum profit factor', 'Pause entries around high-impact news']) {
      expect(html).toContain(label);
    }
  });

  it('Signals explains a pause set by the daily loss limit', async () => {
    const s = JSON.parse(localStorage.getItem('fxorbit-settings'));
    localStorage.setItem('fxorbit-settings', JSON.stringify({ ...s, tradingPausedUntil: Date.now() + 3600e3, tradingPausedReason: 'Daily loss limit: today is at -3.4% (limit 3%), open losses included.' }));
    const html = (await render('/signals', 'SignalsPage')).replace(/<!-- -->/g, '');
    expect(html).toContain('Daily loss limit: today is at -3.4%');
    localStorage.setItem('fxorbit-settings', JSON.stringify(s));
  });
});

describe('news screenshot upload', () => {
  it('accepts images up to 25 MB only', async () => {
    const { imageRefusal } = await import('../src/utils/ai.js');
    expect(imageRefusal({ type: 'image/png', size: 2e6 })).toBeNull();
    expect(imageRefusal({ type: 'video/mp4', size: 4e7 })).toMatch(/Only images/);
    expect(imageRefusal({ type: 'image/png', size: 30 * 1024 * 1024 })).toMatch(/over 25 MB/);
    expect(imageRefusal({})).toMatch(/Only images/);
  });
});
