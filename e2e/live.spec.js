import { expect, test } from '@playwright/test';
import { fakeBridge } from './fakeBridge.js';

// The features that need real bars, against the test bridge (fakeBridge.js):
// generated bars over its REST and WebSocket answers, nothing on the network.

const settings = (extra = {}) => ({ tvEnabled: true, defaultPair: 'XAU/USD', ...extra });
const start = async (page, context, extra, opts) => {
  await fakeBridge(context, opts);
  await page.addInitScript((s) => {
    if (!localStorage.getItem('fxorbit-settings')) localStorage.setItem('fxorbit-settings', JSON.stringify(s));
  }, settings(extra));
};
const watchErrors = (page) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
};

test('footprint on real bars: every candle, with its numbers at the opening zoom', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, { chartLayers: ['trades', 'news', 'sessions', 'killzones', 'levels', 'fvg', 'stacked', 'divergence'] });
  await page.setViewportSize({ width: 1400, height: 1100 });
  await page.goto('/#/charts');
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 }); // real bars, not the walk
  await page.locator('.tf-tab', { hasText: /^15m$/ }).first().click();
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Footprint' }).click();
  await expect(page.locator('.draw-note')).toContainText(/Footprint: (\d+) of \1 candles from [\d,]+ one-minute bars/, { timeout: 20_000 });
  // 1H reads 5-minute bars and still covers every candle.
  await page.locator('.tf-tab', { hasText: /^1H$/ }).first().click();
  await expect(page.locator('.draw-note')).toContainText(/Footprint: (\d+) of \1 candles from [\d,]+ five-minute bars/, { timeout: 20_000 });
  await page.locator('.chart-wrap').first().screenshot({ path: 'test-results/live-footprint.png' });
  expect(errors).toEqual([]);
});

test('dashboard risk panels and the 24 h strength lines read the bars', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, {});
  await page.goto('/#/');
  const corr = page.locator('.corr-grid');
  await expect(corr).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await corr.locator('td').allInnerTexts()).filter((t) => /^-?\d\.\d\d$/.test(t)).length, { timeout: 20_000 })
    .toBeGreaterThan(4);
  await expect(page.getByText('No open trades on currency pairs.')).toBeVisible();
  await page.getByRole('button', { name: 'Last 24 h' }).click();
  await expect.poll(() => page.locator('.sl-chart path').count(), { timeout: 20_000 }).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

test('sessions: when it moves, per hour, from hourly bars', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, {});
  await page.goto('/#/sessions');
  await expect.poll(async () => page.locator('.hv-col i').evaluateAll((els) => els.filter((e) => e.offsetHeight > 0).length), { timeout: 20_000 })
    .toBe(24);
  await expect(page.locator('.hv-panel')).toContainText('Busiest');
  expect(errors).toEqual([]);
});

test('a closed paper trade from the archive shows in the P&L calendar', async ({ page, context }) => {
  const errors = watchErrors(page);
  const now = Date.now();
  const trade = {
    id: 'T-FAKE-1', symbol: 'XAU/USD', side: 'BUY', status: 'closed', source: 'Manual', lots: 0.01,
    entry: 2400, sl: 2390, tp: 2420, exit: 2420, pips: 200, pnl: 20, openedAt: now - 2 * 3600e3, closedAt: now - 3600e3,
  };
  await start(page, context, {}, { trades: [trade] });
  await page.goto('/#/history');
  await expect(page.locator('table.watch')).toContainText('T-FAKE-1', { timeout: 20_000 });
  const today = new Date(trade.closedAt).toISOString().slice(0, 10);
  await expect(page.locator(`.hm-cal-grid td[aria-label^="${today}"]`)).toContainText('+$20.00');
  expect(errors).toEqual([]);
});

test('EMA cross: 9 and 26 on real bars, lengths can be changed and are remembered', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, { defaultPair: 'EUR/USD', chartLayers: [] });
  await page.setViewportSize({ width: 1400, height: 1100 });
  await page.goto('/#/charts');
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 });
  const short = page.getByLabel('Short EMA length');
  const long = page.getByLabel('Long EMA length');
  await expect(short).toHaveValue('9');
  await expect(long).toHaveValue('26');
  await expect(page.locator('.ema-pick')).toContainText(/(Up|Down)trend/);
  await page.locator('.chart-wrap').first().screenshot({ path: 'test-results/live-ema.png' });
  const saved = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('fxorbit-settings')); return [s.emaShort, s.emaLong, s.emaCross]; });
  await long.fill('50');
  await short.fill('12');
  await expect.poll(saved).toEqual([12, 50, true]);
  await short.fill('80'); // above the long one: not applied, put back on leaving the box
  await short.blur();
  await expect(short).toHaveValue('12');
  expect(await saved()).toEqual([12, 50, true]);
  // Another timeframe: the lines move to its bars.
  await page.locator('.tf-tab', { hasText: /^4H$/ }).first().click();
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 });
  await page.waitForTimeout(1000);
  await page.locator('.chart-wrap').first().screenshot({ path: 'test-results/live-ema-4h.png' });
  await page.locator('.chart-head').first().click(); // out of the boxes: E is a chart key
  await page.keyboard.press('e');
  await expect(short).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'EMA cross' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'EMA cross' }).click();
  await expect(short).toHaveValue('12');
  await expect(long).toHaveValue('50');
  expect(errors).toEqual([]);
});
