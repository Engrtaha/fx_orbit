import { expect, test } from '@playwright/test';

const PAGES = ['/', '/signals', '/charts', '/history', '/news', '/strategies', '/portfolio', '/sessions', '/telegram', '/settings'];

// Uncaught exceptions only: with no bridge running, failed fetch/WebSocket
// calls to it are expected console noise, not bugs.
const watchErrors = (page) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
};

for (const path of PAGES) {
  test(`renders ${path}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/#${path}`);
    await expect(page.locator('aside.sidebar')).toBeVisible();
    await expect(page.locator('.main')).not.toContainText('Loading…', { timeout: 15_000 });
    expect((await page.locator('.main').innerText()).trim().length).toBeGreaterThan(40);
    expect(errors).toEqual([]);
  });
}

test('sidebar navigation responds to clicks', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await page.locator('aside.sidebar a.nav-btn').nth(1).click();
  await expect(page).not.toHaveURL(/#\/settings$/);
  expect(errors).toEqual([]);
});

test('prices tick on the simulated feed', async ({ page }) => {
  await page.goto('/#/');
  const before = await page.locator('.main').innerText();
  await expect.poll(async () => page.locator('.main').innerText(), { timeout: 10_000 }).not.toBe(before);
});

test('strategy editor offers the breakout setup and the ADX filter', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    if (localStorage.getItem('fxorbit-strategies')) return; // only on first load, so a save survives the reload
    localStorage.setItem('fxorbit-strategies', JSON.stringify([{
      id: 'e2e-book', title: 'E2E breakout', pair: 'XAU/USD', analysis: ['test'], entryRules: ['Buy the 20-bar breakout'],
      riskRules: ['2 ATR stop'], timeframes: ['4H'], setup: 'trend',
    }]));
  });
  await page.goto('/#/strategies');
  await page.getByRole('button', { name: 'Edit' }).first().click();
  const setup = page.locator('select').filter({ has: page.locator('option[value="breakout"]') });
  const adx = page.getByLabel('Only when trending (ADX ≥ 20)');
  await setup.selectOption('reversal');
  await expect(adx).toBeDisabled(); // the filter does not apply to reversal books
  await setup.selectOption('breakout');
  await adx.check();
  await page.getByRole('button', { name: /save/i }).first().click();
  await expect(page.locator('.main')).toContainText('Breakout (ADX ≥ 20)');
  // SuperTrend + Chandelier trail: the summary names the trail instead of an R:R.
  await page.getByRole('button', { name: 'Edit' }).first().click();
  await setup.selectOption('supertrend');
  await page.getByLabel(/Trail with a Chandelier exit/).check();
  await page.getByRole('button', { name: /save/i }).first().click();
  await expect(page.locator('.main')).toContainText('SuperTrend (ADX ≥ 20) · Chandelier trailing stop');
  expect(errors).toEqual([]);
});

// The wheel scrolls the page over a chart (Ctrl/⌘ + wheel zooms it) and over
// the empty gutters beside a centred page.
for (const path of ['/charts', '/strategies', '/settings', '/', '/history']) {
  test(`mouse wheel scrolls ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1700, height: 450 });
    await page.goto(`/#${path}`);
    const scroller = page.locator('.main > .page');
    await expect(scroller).toBeVisible();
    await page.waitForTimeout(800);
    const room = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
    test.skip(room < 40, 'page fits the window');
    const top = () => scroller.evaluate((el) => el.scrollTop);
    const box = await scroller.boundingBox();
    await page.mouse.move(box.x + 8, box.y + 100); // the gutter beside centred content
    await page.mouse.wheel(0, 120);
    await expect.poll(top).toBeGreaterThan(0);
    const chart = page.locator('.chart-wrap').first();
    if (await chart.count() && await chart.isVisible()) {
      await chart.scrollIntoViewIfNeeded();
      const c = await chart.boundingBox();
      const t0 = await top();
      const atEnd = await scroller.evaluate((el) => el.scrollTop >= el.scrollHeight - el.clientHeight - 5);
      await page.mouse.move(c.x + c.width / 2, Math.min(c.y + c.height / 2, box.y + box.height - 20));
      await page.mouse.wheel(0, atEnd ? -120 : 120);
      await expect.poll(top).not.toBe(t0); // over the chart: the page moves, the chart does not zoom
    }
  });
}

test('a second tab waits while the first trades, then takes over when it closes', async ({ context }) => {
  const first = await context.newPage();
  await first.goto('/#/');
  await expect(first.locator('.main')).not.toContainText('Loading…', { timeout: 15_000 });
  const second = await context.newPage();
  await second.goto('/#/');
  await expect(second.getByText('FX Orbit is already open in another tab')).toBeVisible();
  await expect(first.getByText('FX Orbit is already open in another tab')).toHaveCount(0);
  await first.close();
  await expect(second.getByText('FX Orbit is already open in another tab')).toHaveCount(0, { timeout: 10_000 });
  await expect(second.locator('.main')).not.toContainText('Loading…', { timeout: 15_000 });
});

test('an emptied daily loss limit is refused, and reset asks first', async ({ page }) => {
  await page.goto('/#/settings');
  const loss = page.locator('#daily-loss');
  await loss.fill('');
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.locator('.toast')).toContainText('Daily loss limit needs a number');
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); void d.dismiss(); });
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect.poll(() => asked).toContain('API keys, the Telegram bot, your balance and account start are kept');
});

test('the Settings link is reachable in a short window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/#/');
  const link = page.getByRole('link', { name: 'Settings' });
  // A mouse wheel over the sidebar, as a user would (scrollIntoView can move
  // an overflow:hidden page that no wheel can).
  await page.mouse.move(30, 300);
  await page.mouse.wheel(0, 600);
  await expect(link).toBeInViewport({ ratio: 1 });
  await link.click();
  await expect(page).toHaveURL(/#\/settings$/);
});

test('Settings toggles take keyboard focus and switch with the space bar', async ({ page }) => {
  await page.goto('/#/settings');
  const box = page.locator('label.tv-toggle input[type=checkbox]').first();
  const before = await box.isChecked();
  await box.focus();
  await expect(box).toBeFocused();
  await page.keyboard.press('Space');
  await expect(box).toBeChecked({ checked: !before });
});

test('imports an MT5 report into History without changing the paper balance', async ({ page }) => {
  const report = `<table><tr><td>Time</td><td>Position</td><td>Symbol</td><td>Type</td><td>Volume</td><td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>Price</td><td>Commission</td><td>Swap</td><td>Profit</td></tr>
<tr><td>2026.12.01 08:00:05</td><td>51234</td><td>EURUSD</td><td>buy</td><td>0.10</td><td>1.08500</td><td>1.08300</td><td>1.08900</td><td>2026.12.01 11:30:00</td><td>1.08900</td><td>-0.70</td><td>0.00</td><td>40.00</td></tr></table>`;
  // MT5 writes its report as UTF-16 with a byte-order mark.
  const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(report, 'utf16le')]);
  await page.goto('/#/portfolio');
  const balance = await page.locator('.main').innerText();
  const before = balance.match(/\$[\d,]+\.\d{2}/)?.[0];
  await page.goto('/#/history');
  await page.locator('.hist-import input[type=file]').setInputFiles({ name: 'ReportHistory.html', mimeType: 'text/html', buffer });
  await expect(page.locator('.hist-import')).toContainText('Imported 1 closed trade');
  await expect(page.locator('table.watch')).toContainText('MT-51234');
  await page.goto('/#/portfolio');
  expect((await page.locator('.main').innerText()).match(/\$[\d,]+\.\d{2}/)?.[0]).toBe(before);
});
