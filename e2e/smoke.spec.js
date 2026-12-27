import { expect, test } from '@playwright/test';

const PAGES = ['/', '/signals', '/charts', '/liquidity', '/history', '/replay', '/news', '/strategies', '/portfolio', '/sessions', '/telegram', '/settings'];

// Uncaught exceptions only: with no bridge running, failed fetch/WebSocket
// calls to it are expected console noise, not bugs.
const watchErrors = (page) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
};

// These tests run on the simulated feed. A bridge left running on this machine
// would sync its archived trades and drawings into the test browser.
test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(localhost|127\.0\.0\.1):5178\//, (r) => r.abort());
  // The live feed is on by default: its socket is refused too, as with no bridge running.
  await context.routeWebSocket(/:5178/, (ws) => ws.close());
  // With the live feed on and no bridge, prices hold still (nothing is invented). The demo walk these
  // tests watch is the feed switched off in Settings.
  await context.addInitScript(() => { if (!localStorage.getItem('fxorbit-settings')) localStorage.setItem('fxorbit-settings', JSON.stringify({ tvEnabled: false, tvDefaultRev: 1 })); });
});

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
  // The page is loaded on first visit: read the balance once it is drawn.
  const balance = async () => (await page.locator('.main').innerText()).match(/\$[\d,]+\.\d{2}/)?.[0];
  await page.goto('/#/portfolio');
  await expect.poll(balance, { timeout: 15_000 }).toBeTruthy();
  const before = await balance();
  await page.goto('/#/history');
  await page.locator('.hist-import input[type=file]').setInputFiles({ name: 'ReportHistory.html', mimeType: 'text/html', buffer });
  await expect(page.locator('.hist-import')).toContainText('Imported 1 closed trade');
  await expect(page.locator('table.watch')).toContainText('MT-51234');
  await page.goto('/#/portfolio');
  await expect.poll(balance, { timeout: 15_000 }).toBe(before);
});

test('bar replay: load history, buy, step until the target, see the result', async ({ page }) => {
  // Synthetic 1H bars from the bridge: flat, then a steady climb.
  const t0 = Date.parse('2026-06-01T00:00:00Z') / 1000;
  const candles = Array.from({ length: 400 }, (_, i) => {
    const c = 1.1 + (i < 200 ? (i % 2 ? 0.0004 : -0.0004) : (i - 200) * 0.0008);
    return { time: t0 + i * 3600, open: c - 0.0002, high: c + 0.0006, low: c - 0.0006, close: c, volume: 1 };
  });
  await page.route('**/api/candles**', (route) => route.fulfill({ json: { ok: true, candles, source: 'dukascopy' } }));
  await page.goto('/#/replay?symbol=EUR%2FUSD&tf=1H&at=' + Date.parse('2026-06-09T00:00:00Z'));
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.locator('.replay-controls')).toContainText('400 bars from Dukascopy');
  await page.getByRole('button', { name: '+10' }).click(); // into the climb
  for (let k = 0; k < 4; k++) await page.getByRole('button', { name: '+10' }).click();
  await page.getByRole('button', { name: 'Buy' }).click();
  await expect(page.locator('.replay-bar').nth(1)).toContainText('BUY at');
  for (let k = 0; k < 10; k++) await page.getByRole('button', { name: '+10' }).click();
  await expect(page.locator('.panel', { hasText: 'Practice results' })).toContainText('1 trades');
  await expect(page.locator('table.watch')).toContainText('TP');
});

// Synthetic 1H history for features that read it through the bridge.
const climbBars = () => {
  const t0 = Date.parse('2026-06-01T00:00:00Z') / 1000;
  return Array.from({ length: 900 }, (_, i) => {
    const c = 1.1 + 0.01 * Math.sin(i / 25) + i * 0.00002;
    return { time: t0 + i * 3600, open: c - 0.0003, high: c + 0.0009, low: c - 0.0009, close: c, volume: 1 };
  });
};

test('strategy sweep runs in a worker and shows a heatmap without arming the book', async ({ page }) => {
  const candles = climbBars();
  await page.route('**/api/candles**', (route) => route.fulfill({ json: { ok: true, candles, source: 'dukascopy' } }));
  await page.route('**/api/news/archive**', (route) => route.fulfill({ json: { ok: true, items: [] } }));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('fxorbit-strategies', JSON.stringify([{
      id: 'st-sweep', title: 'EMA trend', pair: 'EUR/USD', setup: 'trend', rr: 2, timeframes: ['1H'],
      entryRules: ['Trade the 9/21 EMA cross'], riskRules: [], analysis: [], origin: 'manual', parents: [], armed: false,
    }]));
  });
  await page.goto('/#/strategies');
  await page.getByRole('button', { name: 'Sweep' }).click();
  await expect(page.locator('.sweep-grid td')).toHaveCount(30, { timeout: 30_000 });
  await expect(page.locator('.sweep')).toContainText('Nothing was changed or armed');
  await expect(page.locator('.strat-card').first()).not.toContainText('Armed');
});

test('what-if exits replays imported trades on the following bars', async ({ page }) => {
  const candles = climbBars();
  await page.route('**/api/candles**', (route) => route.fulfill({ json: { ok: true, candles, source: 'dukascopy' } }));
  const rows = candles.slice(100, 700).filter((_, k) => k % 60 === 0).map((b, k) => {
    const d = new Date(b.time * 1000).toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '.');
    const e = new Date((b.time + 7200) * 1000).toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '.');
    return `${d};${k + 1};EURUSD;buy;0.1;${b.close.toFixed(5)};${(b.close - 0.002).toFixed(5)};${(b.close + 0.004).toFixed(5)};${e};${(b.close + 0.001).toFixed(5)};0;0;10`;
  });
  const csv = ['Time;Position;Symbol;Type;Volume;Price;S/L;T/P;Time;Price;Commission;Swap;Profit', ...rows].join('\n');
  await page.goto('/#/history');
  await page.locator('.hist-import input[type=file]').setInputFiles({ name: 'history.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('.hist-import')).toContainText(`Imported ${rows.length}`);
  await page.getByRole('button', { name: /Replay \d+ closed trade/ }).click();
  await expect(page.locator('.panel', { hasText: 'What-if exits' }).locator('.sweep-grid td')).toHaveCount(25, { timeout: 30_000 });
  await expect(page.locator('.panel', { hasText: 'What-if exits' })).toContainText(`over ${rows.length} trades`);
});

test('chart drawing tools: each places with two clicks, saves per symbol, undoes and survives a reload', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 1300 }); // the whole chart on screen
  await page.goto('/#/charts');
  const chart = page.locator('.chart-wrap');
  await expect(chart).toBeVisible();
  await page.waitForTimeout(1500); // first bars painted
  const box = await chart.boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const tools = ['Trendline', 'Ray', 'Rectangle', 'Fib circle', 'Volume profile'];
  for (const [k, name] of tools.entries()) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('.draw-note')).toContainText(`${name}: click the first point`);
    const a = at(0.2 + k * 0.08, 0.3);
    const b = at(0.35 + k * 0.08, 0.5);
    await page.mouse.click(a.x, a.y);
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.click(b.x, b.y);
    await expect(page.locator('.draw-note')).toContainText(`${k + 1} drawing`);
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fxorbit-drawings')));
  const [sym] = Object.keys(saved);
  expect(saved[sym].map((d) => d.type)).toEqual(['trendline', 'ray', 'rectangle', 'fibCircle', 'volumeProfile']);
  for (const d of saved[sym]) expect(d.points[1].time).toBeGreaterThan(d.points[0].time);
  await chart.screenshot({ path: 'test-results/drawings.png' });

  // Esc drops a half-placed drawing.
  await page.getByRole('button', { name: 'Trendline', exact: true }).click();
  await page.mouse.click(at(0.5, 0.5).x, at(0.5, 0.5).y);
  await page.keyboard.press('Escape');
  await expect(page.locator('.draw-note')).toContainText('5 drawings');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.draw-note')).toContainText('4 drawings');
  await page.reload();
  await expect(page.locator('.draw-note')).toContainText('4 drawings');

  // Footprint on simulated bars says what it needs instead of inventing order flow.
  await page.getByRole('button', { name: 'Footprint' }).click();
  await expect(page.locator('.draw-note')).toContainText(/Footprint needs/, { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('drawings: select, drag, delete, notes, alerts and the position tool, by mouse and keys', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 1300 });
  await page.goto('/#/charts');
  // A checklist to tick before a paper trade.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('fxorbit-settings') || '{}');
    localStorage.setItem('fxorbit-settings', JSON.stringify({ ...s, checklist: ['With the trend', 'No news soon'] }));
  });
  await page.reload();
  const chart = page.locator('.chart-wrap');
  await expect(chart).toBeVisible();
  await page.waitForTimeout(1500);
  const box = await chart.boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fxorbit-drawings')) ?? {}).flat().filter((d) => !d.deleted));
  const note = page.locator('.draw-note');

  // H, then one click: a horizontal line.
  await page.keyboard.press('h');
  await expect(note).toContainText('Horizontal line: click a point');
  await page.mouse.click(at(0.5, 0.4).x, at(0.5, 0.4).y);
  await expect(note).toContainText('1 drawing');
  const [line] = await saved();
  expect(line.type).toBe('hline');
  // A drawing is clickable once painted (the next animation frame).
  const painted = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await painted();

  // Click it elsewhere along its length: selected. Drag it down: it moves, keeps its time.
  await page.mouse.click(at(0.3, 0.4).x, at(0.3, 0.4).y);
  const edit = page.locator('.draw-edit');
  await expect(edit).toContainText('Horizontal line');
  await page.mouse.move(at(0.3, 0.4).x, at(0.3, 0.4).y);
  await page.mouse.down();
  await page.mouse.move(at(0.3, 0.55).x, at(0.3, 0.55).y, { steps: 6 });
  await page.mouse.up();
  const [moved] = await saved();
  expect(moved.points[0].price).toBeLessThan(line.points[0].price);
  expect(moved.points[0].time).toBe(line.points[0].time);

  // Arm its alert; Delete removes it.
  await edit.getByRole('button', { name: 'Alert off' }).click();
  await expect(edit.getByRole('button', { name: 'Alert armed' })).toHaveAttribute('aria-pressed', 'true');
  expect((await saved())[0].alert).toEqual({ armed: true });
  await page.keyboard.press('Delete');
  await expect(note).toContainText('0 drawings');

  // N: a text note, selected with its text box focused. Typing there is text, not shortcuts.
  await page.keyboard.press('n');
  await page.mouse.click(at(0.4, 0.3).x, at(0.4, 0.3).y);
  const text = page.getByRole('textbox', { name: 'Note text' });
  await expect(text).toBeFocused();
  await text.fill('Breakout retest');
  await expect(note).not.toContainText('Trendline');
  expect((await saved())[0].text).toBe('Breakout retest');
  await page.keyboard.press('Escape'); // in the text box: nothing
  await chart.click({ position: { x: box.width * 0.9, y: box.height * 0.15 } }); // empty chart: deselects
  await expect(edit).toHaveCount(0);

  // L: a long position from two clicks; select it and open the checklist.
  await page.keyboard.press('l');
  await page.mouse.click(at(0.55, 0.5).x, at(0.55, 0.5).y);
  await page.mouse.click(at(0.7, 0.58).x, at(0.7, 0.58).y);
  await expect(note).toContainText('2 drawings');
  await painted();
  const pos = (await saved()).find((d) => d.type === 'long');
  expect(pos.rr).toBe(2);
  await page.mouse.click(at(0.62, 0.54).x, at(0.62, 0.54).y); // inside the stop zone
  await expect(edit).toContainText('Long position');
  await chart.screenshot({ path: 'test-results/drawings-edit.png' });
  await edit.getByRole('button', { name: /Paper trade/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Pre-trade checklist' });
  await expect(dialog).toContainText('With the trend');
  await expect(dialog).toContainText('No news soon');
  const open = dialog.getByRole('button', { name: 'Open paper trade' });
  await expect(open).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'With the trend' }).check();
  await dialog.getByRole('checkbox', { name: 'No news soon' }).check();
  // No bridge here: the engine has no live price, so it still refuses, and says why.
  await expect(dialog).toContainText('Cannot open now');
  await expect(open).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Ctrl+Z removes the newest drawing (the position).
  await page.keyboard.press('Control+z');
  await expect(note).toContainText('1 drawing');
  expect(errors).toEqual([]);
});

test('charts page: four charts, each with its own instrument, keys go to the chart last used', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1400, height: 1400 });
  await page.goto('/#/charts');
  await page.getByRole('button', { name: 'Four charts' }).click();
  const panels = page.locator('.chart-panel');
  await expect(panels).toHaveCount(4);
  const second = panels.nth(1);
  const pick = second.getByRole('combobox', { name: 'Instrument for chart 2' });
  const options = await pick.locator('option').allTextContents();
  await pick.selectOption(options[options.length - 1]);
  await expect(second.locator('.chart-head')).toContainText(options[options.length - 1]);
  await second.locator('.chart-wrap').click({ position: { x: 40, y: 60 } });
  await page.keyboard.press('t');
  await expect(second.locator('.draw-note')).toContainText('Trendline: click the first point');
  await expect(panels.nth(0).locator('.draw-note')).not.toContainText('Trendline:');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('.chart-panel')).toHaveCount(4);
  await expect(page.locator('.chart-panel').nth(1).locator('.chart-head')).toContainText(options[options.length - 1]);
  await page.getByRole('button', { name: 'One chart' }).click();
  await expect(page.locator('.chart-panel')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('dashboard strength meter waits for live prices; the app is installable', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('.strength')).toContainText('Currency Strength');
  await expect(page.locator('.strength')).toContainText('Needs live prices'); // no bridge: no made-up ranking
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
  expect((await page.request.get('/sw.js')).status()).toBe(200);
  expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/manifest.webmanifest');
});

test('the chart switches to a white background and back, and remembers it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/charts');
  const wrap = page.locator('.chart-wrap');
  await expect(wrap).not.toHaveClass(/light/);
  await page.getByRole('button', { name: 'White chart' }).click();
  await expect(wrap).toHaveClass(/light/);
  await page.reload();
  await expect(page.locator('.chart-wrap')).toHaveClass(/light/);
  await page.getByRole('button', { name: 'Dark chart' }).click();
  await expect(page.locator('.chart-wrap')).not.toHaveClass(/light/);
  expect(errors).toEqual([]);
});

test('Fibonacci tools: place a retracement, edit its levels, make them the default', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 1300 });
  await page.goto('/#/charts');
  const chart = page.locator('.chart-wrap');
  await expect(chart).toBeVisible();
  await page.waitForTimeout(1500);
  const box = await chart.boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  await page.getByRole('button', { name: 'Fib retracement', exact: true }).click();
  await page.mouse.click(at(0.3, 0.6).x, at(0.3, 0.6).y);
  await page.mouse.click(at(0.6, 0.3).x, at(0.6, 0.3).y);
  await expect(page.locator('.draw-note')).toContainText('1 drawing');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.mouse.click(at(0.3, 0.6).x, at(0.3, 0.6).y); // its 1 line, at the first point
  const levels = page.getByRole('textbox', { name: 'Fibonacci levels' });
  await expect(levels).toHaveValue('0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618');
  await levels.fill('0, 50%, 0.618, 1, 2.618');
  await levels.press('Enter');
  const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fxorbit-drawings'))).flat().filter((d) => !d.deleted));
  await expect.poll(async () => (await saved())[0].levels).toEqual([0, 0.5, 0.618, 1, 2.618]);
  await page.getByRole('button', { name: 'Set as default' }).click();
  await chart.screenshot({ path: 'test-results/fib.png' });
  // A new Fib circle keeps its own standard levels; a new retracement starts on the saved ones.
  await page.keyboard.press('Escape');
  await page.keyboard.press('g');
  await page.mouse.click(at(0.7, 0.6).x, at(0.7, 0.6).y);
  await page.mouse.click(at(0.8, 0.4).x, at(0.8, 0.4).y);
  await expect.poll(async () => (await saved()).at(-1).levels).toEqual([0, 0.5, 0.618, 1, 2.618]);
  expect(errors).toEqual([]);
});

test('drawing templates: style a trendline, save it by name, apply it to another', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 1300 });
  await page.goto('/#/charts');
  const chart = page.locator('.chart-wrap');
  await expect(chart).toBeVisible();
  await page.waitForTimeout(1500);
  const box = await chart.boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const painted = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fxorbit-drawings'))).flat().filter((d) => !d.deleted));
  const line = async (y) => {
    await page.keyboard.press('t');
    await page.mouse.click(at(0.2, y).x, at(0.2, y).y);
    await page.mouse.click(at(0.5, y).x, at(0.5, y).y);
    await painted();
    await page.mouse.click(at(0.35, y).x, at(0.35, y).y); // select it
  };
  await line(0.3);
  const edit = page.locator('.draw-edit');
  await expect(edit).toContainText('Trendline');
  await edit.getByLabel('Colour').fill('#ff8800');
  await edit.getByLabel('Line width').selectOption('3');
  await edit.getByLabel('Line style').selectOption('dashed');
  await edit.getByRole('button', { name: 'Save as template…' }).click();
  await edit.getByLabel('Template name').fill('Orange support');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.draw-note')).toContainText('Saved "Orange support"');
  await page.keyboard.press('Escape');
  await line(0.6);
  await expect(edit).toContainText('Trendline');
  await edit.getByLabel('Templates').selectOption('Orange support');
  await expect.poll(async () => (await saved()).at(-1)).toMatchObject({ color: '#ff8800', width: 3, dash: 'dashed' });
  await chart.screenshot({ path: 'test-results/templates.png' });
  expect(errors).toEqual([]);
});

test('drawings list hides, locks and copies; overlays menu remembers; chart saves as PNG', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 1300 });
  await page.goto('/#/charts');
  const chart = page.locator('.chart-wrap');
  await expect(chart).toBeVisible();
  await page.waitForTimeout(1500);
  const box = await chart.boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const painted = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fxorbit-drawings') ?? '{}')).flat().filter((d) => !d.deleted));
  await page.keyboard.press('h');
  await page.mouse.click(at(0.4, 0.4).x, at(0.4, 0.4).y);
  await painted();
  await page.getByRole('button', { name: 'Drawings list' }).click();
  const list = page.getByRole('region', { name: /Drawings on/ });
  await expect(list).toContainText('Horizontal line');
  // Lock: a drag on the line does not move it.
  await list.getByRole('button', { name: 'Lock Horizontal line' }).click();
  const before = (await saved())[0].points[0].price;
  await page.mouse.move(at(0.6, 0.4).x, at(0.6, 0.4).y);
  await page.mouse.down();
  await page.mouse.move(at(0.6, 0.6).x, at(0.6, 0.6).y, { steps: 5 });
  await page.mouse.up();
  expect((await saved())[0]).toMatchObject({ locked: true, points: [{ price: before }] });
  await expect(page.locator('.draw-edit')).toContainText('Locked');
  // Copy, then hide the copy.
  await list.getByRole('button', { name: 'Copy Horizontal line' }).first().click();
  await expect.poll(async () => (await saved()).length).toBe(2);
  await list.getByRole('button', { name: 'Hide Horizontal line' }).first().click();
  await expect.poll(async () => (await saved()).filter((d) => d.hidden).length).toBe(1);
  // Overlays: a layer switched off stays off after a reload.
  await page.getByRole('button', { name: 'Overlays' }).click();
  const fvg = page.getByRole('checkbox', { name: 'Fair value gaps' });
  await fvg.check();
  await page.reload();
  await page.getByRole('button', { name: 'Overlays' }).click();
  await expect(page.getByRole('checkbox', { name: 'Fair value gaps' })).toBeChecked();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  // Screenshot: a PNG download named after the instrument.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Screenshot' }).click();
  expect((await download).suggestedFilename()).toMatch(/^fxorbit-[A-Z0-9]+-\w+-\d+\.png$/);
  expect(errors).toEqual([]);
});

test('history shows the P&L calendar and the hour grid; sessions shows when it moves', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/history');
  await expect(page.getByRole('table', { name: /Daily P&L/ })).toBeVisible();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.locator('.hm-cal-head b')).not.toHaveText(new RegExp(new Date().toLocaleString('en', { month: 'long', timeZone: 'UTC' })));
  await expect(page.getByText('When you trade best')).toBeVisible();
  await page.goto('/#/sessions');
  await expect(page.getByText('When it moves')).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByText('Pair correlation')).toBeVisible();
  await expect(page.getByText('Currency exposure')).toBeVisible();
  expect(errors).toEqual([]);
});

test('undo and redo every change; shift+click selects several and deletes them together', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 1300 });
  await page.goto('/#/charts');
  const chart = page.locator('.chart-wrap');
  await expect(chart).toBeVisible();
  await page.waitForTimeout(1500);
  const box = await chart.boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const painted = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const live = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('fxorbit-drawings') ?? '{}')).flat().filter((d) => !d.deleted).length);
  for (const fy of [0.3, 0.5]) {
    await page.keyboard.press('h');
    await page.mouse.click(at(0.4, fy).x, at(0.4, fy).y);
    await painted();
  }
  await expect.poll(live).toBe(2);
  await page.mouse.click(at(0.6, 0.3).x, at(0.6, 0.3).y);
  await page.keyboard.down('Shift');
  await page.mouse.click(at(0.6, 0.5).x, at(0.6, 0.5).y);
  await page.keyboard.up('Shift');
  await expect(page.getByRole('group', { name: '2 drawings selected' })).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(live).toBe(0);
  await page.keyboard.press('Control+z'); // both back in one step
  await expect.poll(live).toBe(2);
  await page.keyboard.press('Control+y');
  await expect.poll(live).toBe(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(live).toBe(2);
  await page.getByRole('button', { name: 'Undo' }).click(); // the second line's placing
  await expect.poll(live).toBe(1);
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('the chart stays put when the toolbar note changes', async ({ page }) => {
  await page.goto('/#/charts');
  const chart = page.locator('.chart-wrap');
  for (const width of [1100, 1280, 1500]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(chart).toBeVisible();
    await page.waitForTimeout(300);
    const height = () => page.locator('.draw-bar').evaluate((el) => el.offsetHeight); // layout only: the entry animation moves the box
    const before = await height();
    await page.keyboard.press('g'); // a tool picked: the long "click the first point…" note
    await expect(page.locator('.draw-note')).toContainText('click the first point');
    expect(await height()).toBe(before);
    await page.keyboard.press('Escape');
  }
});
