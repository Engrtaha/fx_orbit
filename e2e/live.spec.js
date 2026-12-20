import { expect, test } from '@playwright/test';
import { fakeBridge } from './fakeBridge.js';
import { HALAL } from '../src/data/halal.js';

// The halal build lists screened companies only: no crypto, forex or indices.
const ORDER_SYM = HALAL ? 'AAPL' : 'BTC/USD';

// The features that need real bars, against the test bridge (fakeBridge.js):
// generated bars over its REST and WebSocket answers, nothing on the network.

const settings = (extra = {}) => ({ tvEnabled: true, defaultPair: 'XAU/USD', ...extra });
const start = async (page, context, extra, opts) => {
  await fakeBridge(context, opts);
  await page.addInitScript((s) => {
    if (!localStorage.getItem('fxorbit-settings')) localStorage.setItem('fxorbit-settings', JSON.stringify(s));
  }, settings(extra));
};
// A drawing can be clicked once the chart has painted it: two frames.
const painted = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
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
  if (HALAL) return; // currency strength lines: no currencies in the halal build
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

test('every chart timeframe loads real bars, and the footprint covers them', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, { defaultPair: 'EUR/USD', chartLayers: [] });
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto('/#/charts');
  const tabs = page.locator('.tf-tabs .tf-tab');
  await expect(tabs).toHaveText(['1m', '2m', '3m', '5m', '10m', '15m', '30m', '1H', '4H', '1D', '1W']);
  // Both rows of timeframes stay on one line at this width.
  for (const row of ['.tf-tab', '.bc-cell']) {
    const tops = await page.locator(row).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
  }
  await page.getByRole('button', { name: 'Footprint' }).click();
  for (const [tf, from] of [['2m', 'one-minute'], ['3m', 'one-minute'], ['10m', 'one-minute'], ['30m', 'five-minute'], ['1W', 'daily']]) {
    await tabs.filter({ hasText: new RegExp(`^${tf}$`) }).click();
    await expect(page.locator('.draw-note')).toContainText(new RegExp(`Footprint: (\\d+) of \\1 candles from [\\d,]+ ${from} bars`), { timeout: 20_000 });
    await expect(page.locator('.chart-sim')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('volume profile: value area high and low, HVN and the share can be set and are kept', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, { defaultPair: 'EUR/USD', emaCross: false });
  await page.setViewportSize({ width: 1400, height: 1100 });
  await page.goto('/#/charts');
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 });
  await page.waitForTimeout(1500); // the real bars are in and the chart has fitted them
  const box = await page.locator('.chart-wrap').boundingBox();
  const click = (x, y) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await page.keyboard.press('v');
  await click(0.3, 0.3);
  await click(0.6, 0.5);
  // From the list: where the profile sits depends on the test prices, which move with the clock.
  await page.getByRole('button', { name: 'Drawings list' }).click();
  await page.locator('.draw-list .dl-name').click();
  const edit = page.locator('.draw-edit');
  await expect(edit).toContainText('Volume profile');
  await expect(edit.getByRole('checkbox', { name: 'VAH' })).toBeChecked();
  await expect(edit.getByRole('checkbox', { name: 'VAL' })).toBeChecked();
  await edit.getByRole('checkbox', { name: 'HVN' }).check();
  await edit.getByRole('checkbox', { name: 'VAL' }).uncheck();
  await edit.getByLabel('Value area percent').fill('80');
  await edit.getByLabel('Value area percent').press('Enter');
  await expect.poll(() => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fxorbit-drawings')) ?? {}).flat().find((d) => d.type === 'volumeProfile')?.vp))
    .toEqual({ vah: true, val: false, hvn: true, va: 80 });
  await page.locator('.chart-wrap').screenshot({ path: 'test-results/live-profile.png' });
  expect(errors).toEqual([]);
});

test('paper orders: placed from the position tool, dragged, kept over a reload, cancelled', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, { defaultPair: ORDER_SYM, emaCross: false, chartClean: true });
  await page.setViewportSize({ width: 1400, height: 1100 });
  await page.goto('/#/charts');
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 });
  await page.waitForTimeout(1500); // the real bars are in and the chart has fitted them
  const box = await page.locator('.chart-wrap').boundingBox();
  const click = (x, y) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  // Under every bar on screen, so it is below the price: a buy limit.
  await page.keyboard.press('l');
  await click(0.5, 0.72);
  await click(0.6, 0.76);
  await painted(page);
  await page.getByRole('button', { name: 'Drawings list' }).click();
  await page.locator('.draw-list .dl-name').click();
  await page.getByRole('button', { name: /Pending order/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Pre-trade checklist' });
  await expect(dialog).toContainText(`Paper BUY ${ORDER_SYM} limit at`);
  await dialog.getByRole('button', { name: 'Place limit order' }).click();
  const orders = page.getByRole('list', { name: 'Orders waiting' });
  await expect(orders).toContainText('BUY LIMIT');
  await expect(orders).toContainText('pips away');

  // Its line: the cursor says where it can be dragged. Target, order, stop from the top.
  await page.keyboard.press('Delete'); // the box it came from would be grabbed first
  await page.locator('.draw-list').getByRole('button', { name: 'Close drawings list' }).click();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('fxorbit-limit-orders'))[0]);
  const placed = await saved();
  const cursor = () => page.locator('.chart-wrap').evaluate((e) => e.style.cursor);
  const rows = [];
  for (let y = 0.3; y < 0.85; y += 0.01) {
    await page.mouse.move(box.x + 300, box.y + box.height * y);
    if (await cursor() === 'ns-resize' && (!rows.length || y - rows.at(-1) > 0.02)) rows.push(y);
  }
  expect(rows).toHaveLength(3);
  const at = box.y + box.height * rows[1] + 2;
  await page.mouse.move(box.x + 300, at);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, at + 12, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await saved()).price).toBeLessThan(placed.price);
  expect((await saved()).slPips).toBe(placed.slPips); // its stop and target moved along
  // Up over the market it would no longer be a limit order: refused, and put back.
  const now = await saved();
  const price = page.getByLabel(/^Price of BUY LIMIT/);
  await price.fill(String(now.price * 2));
  await price.press('Enter');
  await expect(page.getByText(/Not moved: a buy limit must stay below/)).toBeVisible();
  await expect(price).toHaveValue(String(now.price));
  await page.locator('.chart-panel').screenshot({ path: 'test-results/live-limit.png' });

  // Leaving the page with an order on the chart used to repaint a removed chart.
  await page.goto('/#/signals');
  await expect(orders).toContainText(ORDER_SYM);
  await page.waitForTimeout(300);
  await page.goto('/#/charts');
  await page.reload();
  await expect(orders).toContainText('BUY LIMIT', { timeout: 20_000 });
  await orders.getByRole('button', { name: /Cancel BUY LIMIT/ }).click();
  await expect(orders).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('fxorbit-limit-orders'))).toBe('[]');
  expect(errors).toEqual([]);
});

test('clean chart hides overlays and averages, and brings them back as they were', async ({ page, context }) => {
  const errors = watchErrors(page);
  await start(page, context, { defaultPair: 'EUR/USD', emaCross: true });
  await page.setViewportSize({ width: 1400, height: 1100 });
  await page.goto('/#/charts');
  await expect(page.locator('.chart-sim')).toHaveCount(0, { timeout: 20_000 });
  const clean = page.getByRole('button', { name: 'Clean chart' });
  const ema = page.locator('.ema-pick b');
  await expect(ema).toContainText(/trend/);
  await expect(page.locator('.chart-backtest')).toBeVisible();
  await clean.click();
  await expect(clean).toHaveAttribute('aria-pressed', 'true');
  await expect(ema).toHaveText('');
  await expect(page.locator('.chart-backtest')).toHaveCount(0);
  await page.reload();
  await expect(clean).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.chart-head').first().click();
  await page.keyboard.press('x');
  await expect(ema).toContainText(/trend/);
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('fxorbit-settings')));
  expect(s.emaCross).toBe(true);
  expect(s.chartLayers).toContain('hvn');
  expect(errors).toEqual([]);
});

test('an account below zero says so and can start fresh; a trade placed by hand asks for its review', async ({ page, context }) => {
  const errors = watchErrors(page);
  const now = Date.now();
  const lost = {
    id: 'T-LOST-1', symbol: 'XAU/USD', side: 'BUY', status: 'closed', source: 'Manual', lots: 1,
    entry: 2400, sl: 2390, tp: 2420, exit: 2390, pips: -100, pnl: -1000, openedAt: now - 2 * 3600e3, closedAt: now - 3600e3,
  };
  await start(page, context, { initialBalance: 100 }, { trades: [lost] });
  await page.goto('/#/portfolio');
  const notice = page.getByText('The paper account is used up (balance -$900.00)');
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await page.goto('/#/history');
  await expect(page.locator('.review-strip')).toContainText('1 trade you placed has no review yet');
  await page.locator('.review-strip button').click();
  await page.getByRole('button', { name: 'Followed the plan' }).click();
  await page.getByRole('button', { name: 'Save journal' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.review-strip')).toHaveCount(0);
  await page.goto('/#/portfolio');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Start fresh from now' }).click();
  await expect(notice).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('liquidity page: the crypto order book, and quoted size for forex, said plainly', async ({ page, context }) => {
  test.skip(HALAL, 'the halal build has no crypto or forex');
  const errors = watchErrors(page);
  await start(page, context, {});
  await page.setViewportSize({ width: 1400, height: 1200 });
  await page.goto('/#/liquidity');
  await expect(page.locator('.pair-chip', { hasText: 'US100' })).toHaveCount(0); // no book or quotes for an index
  await expect(page.locator('.liq-panel')).toContainText('Live order book', { timeout: 20_000 });
  await expect(page.locator('.liq-walls tbody tr')).toHaveCount(2);
  const map = page.locator('.liq-map');
  // Green below the price and red above it, on the canvas itself.
  const colours = () => map.locator('canvas').first().evaluate((c) => {
    const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const out = { above: 0, below: 0 };
    for (let y = 0; y < height; y += 3) for (let x = 0; x < width * 0.8; x += 5) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 20) continue;
      if (data[i] > 1.5 * data[i + 1] && y < height / 2) out.above += 1;
      if (data[i + 1] > 1.5 * data[i] && y > height / 2) out.below += 1;
    }
    return out;
  });
  await expect.poll(async () => { const c = await colours(); return Math.min(c.above, c.below); }, { timeout: 15_000 }).toBeGreaterThan(200);
  await map.hover({ position: { x: 400, y: 400 } });
  await expect(page.locator('.liq-readout')).toContainText(/UTC · [\d,.]+ · buyers .* · sellers/);
  await page.locator('.liq-panel').screenshot({ path: 'test-results/live-liquidity.png' });
  // The alert: a fitting size is offered; it stays on over a change of range.
  const alert = page.locator('.liq-alert');
  await expect(alert.getByRole('spinbutton')).toHaveValue('55');
  await alert.getByRole('spinbutton').fill('60');
  await alert.getByRole('button').click();
  await expect(alert).toContainText('Alert on: a note here');
  await page.getByLabel('Time range').selectOption('day');
  await expect(alert.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  await expect(alert.getByRole('spinbutton')).toHaveValue('60');
  await page.locator('.pair-chip', { hasText: 'XAU/USD' }).click();
  await expect(page.locator('.liq-panel')).toContainText('Not an order book', { timeout: 20_000 });
  await expect(page.locator('.liq-walls')).toContainText('Biggest buy sizes quoted');
  await expect(page.locator('.liq-walls tbody tr')).toHaveCount(2);
  // A bridge started before the update does not know the route: the page says what to do.
  await context.route(/:5178\/api\/depth/, (r) => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, json: { ok: false, error: 'not found' } }));
  await page.reload();
  await expect(page.locator('.liq-map')).toContainText('run npm run dev again', { timeout: 20_000 });
  expect(errors).toEqual([]);
});
