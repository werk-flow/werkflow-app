import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { appFonts } from './app-fonts';

let script: string;
test.beforeAll(() => {
  assertWorkspaceTestLock();
  script = execFileSync('bun', [join(__dirname, 'calendar-undated-boundary-bundle.ts')], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
});

async function openWeek(page: Page, width: number, pane: string) {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Missing contract stylesheet');
  await page.setViewportSize({ width, height: 844 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.route('http://localhost/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="de"><body></body></html>' }),
  );
  await page.goto('http://localhost/?' + pane);
  await page.addStyleTag({ path: css });
  // Leave the app sidebar its share of the viewport.
  await page.addStyleTag({
    content: appFonts() + 'body{height:100dvh}@media(min-width:768px){body{margin-left:248px}}',
  });
  await page.route('http://localhost/week.js', (route) =>
    route.fulfill({ body: script, contentType: 'text/javascript; charset=utf-8' }),
  );
  await page.addScriptTag({ url: 'http://localhost/week.js' });
  await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function controlPosition(control: Locator) {
  return control.evaluate((element) => {
    const { x, y, height } = element.getBoundingClientRect();
    return { x, y, height };
  });
}

test('a catch-up after the first week failed keeps the retry', async ({ page }) => {
  await openWeek(page, 375, 'start');
  await page.evaluate(() => window.renderWeek('week'));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  const retry = plan.getByRole('button', { name: 'Erneut versuchen' });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
  await expect(retry).toBeVisible();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  expect(await retry.isVisible()).toBe(true);
  await expect(plan).toHaveAttribute('data-calendar-state', 'unavailable');
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  await expect(retry).toBeEnabled();
  await retry.press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await expect(retry).toBeDisabled();
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await expect(plan).toBeFocused();
});

for (const pane of ['calendar', 'start']) {
  test(`${pane} returns settings retry focus to the week unless the user moved on`, async ({ page }) => {
    await openWeek(page, 375, pane);
    const plan = page.getByRole('region', { name: 'Kalenderansicht' });
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    await page.evaluate(() => window.renderWeek('settings'));
    await retry.press('Enter');
    await page.evaluate(() => window.renderWeek('week'));
    await expect(plan).toBeVisible();
    expect(await plan.evaluate((node) => node === document.activeElement)).toBe(true);
    if (pane === 'start') {
      await page.evaluate(() => window.renderWeek('settings'));
      await retry.press('Enter');
      const tasks = page.getByRole('tab', { name: 'Aufgaben' });
      await tasks.focus();
      await page.evaluate(() => window.renderWeek('week'));
      await expect(retry).toHaveCount(0);
      await expect(tasks).toBeFocused();
    }
  });
}

test('the 768 px legend stays readable while the week reveals Wednesday', async ({ page }) => {
  await openWeek(page, 768, 'calendar');
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await page.evaluate(() => window.renderWeek('week'));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  async function checkWeek() {
    await expect(plan.locator('[data-today]')).toBeVisible();
    const viewport = await plan.boundingBox();
    const today = await plan.locator('[data-today]').boundingBox();
    if (!viewport || !today) throw new Error('Missing week or today');
    const legend = await plan.getByText('Geplant', { exact: true }).boundingBox();
    if (!legend) throw new Error('Missing first week legend entry');
    expect.soft(today.x + today.width).toBe(viewport.x + viewport.width);
    expect.soft(legend.x).toBe(viewport.x);
    const running = await plan.getByText('In Ausführung', { exact: true }).boundingBox();
    if (!running) throw new Error('Missing week legend');
    expect.soft(running.x - legend.x - legend.width).toBe(18);
    const tabs = await page.getByRole('tablist', { name: 'Kalenderansicht' }).boundingBox();
    const back = await page.getByRole('button', { name: 'Vorherige Woche' }).boundingBox();
    if (!tabs || !back) throw new Error('Missing week controls');
    expect.soft(back.x - tabs.x - tabs.width).toBe(10);
  }
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await checkWeek();
  await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
  const retry = plan.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await checkWeek();
  await retry.press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await checkWeek();
});

test('a stale office week keeps retry focus until it recovers or the user switches panes', async ({
  page,
}) => {
  await openWeek(page, 768, 'start');
  await page.evaluate(() => window.renderWeek('week'));
  const plan = page.getByRole('region', { name: 'Kalenderansicht' });
  const retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true });
  async function answer(index: number, success: boolean) {
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(index + 1);
    await page.evaluate(([i, ok]) => window.calendarContract.resolveRead(i, 'Rohrprüfung', ok), [
      index,
      success,
    ] as const);
  }
  await answer(0, true);
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await answer(1, false);
  await expect(plan).toHaveAttribute('inert', '');
  await retry.press('Enter');
  await answer(2, false);
  await expect(retry).toBeEnabled();
  await expect(retry).toBeFocused();
  await retry.press('Enter');
  await answer(3, true);
  await expect(plan).toBeFocused();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await answer(4, false);
  await retry.press('Enter');
  const tasks = page.getByRole('tab', { name: 'Aufgaben' });
  await tasks.focus();
  await answer(5, true);
  await expect(page.getByRole('button', { name: 'Erneut versuchen', includeHidden: true })).toHaveCount(0);
  await expect(tasks).toBeFocused();
});

test('the first wide week reserves the search field before hydration', async ({ page }) => {
  await openWeek(page, 1920, 'calendar&server');
  const first = await page.evaluate(() => {
    const tools = document.querySelector('[data-pattern-region="filters"]');
    if (!tools) throw new Error('Missing calendar filters');
    return tools.getBoundingClientRect().x;
  });
  await page.evaluate(() => window.renderWeek('week'));
  const search = page.getByRole('textbox', { name: 'Plantafel durchsuchen' });
  await expect(search).toBeVisible();
  expect((await controlPosition(search)).x).toBe(first);
});
