import { expect, test } from '@playwright/test';
import { inScope, outermostPatterns } from '@/lib/testing/drift/patterns';
import { layoutFindings } from '@/lib/testing/drift/layout-measure';
import { arrangementAt, LAYOUTS } from '@/lib/testing/drift/layouts';
import { openContractFixture } from './open-fixture';

/** The registered layout, so the contract and the drift guard hold the calendar to the same one. */
function calendarArrangement(screen: 'admin-kalender' | 'employee-kalender', width: 375 | 1280 | 1920) {
  const layout = LAYOUTS[screen];
  if (!layout) throw new Error(`${screen} has no registered layout`);
  return arrangementAt(layout, width);
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the ${width} px week keeps its dates above the failed plan and retries in place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
    await page.addInitScript(() => {
      location.hash = 'week:undated';
    });
    await openContractFixture(page, 'office-start', { stylesheet: true, heading: 'Kalender' });
    const main = page.getByRole('main');
    const calendar = main.getByRole('region', { name: 'Kalenderansicht', exact: true });
    const loading = calendar.getByRole('status', { name: 'Kalender wird geladen' });
    await expect(loading).toBeVisible();
    const queue = main.getByRole('region', { name: 'Ohne Termin', exact: true });
    const cards = queue.getByRole('button', { name: /^Einplanen:/ });
    const job = queue.getByRole('button', {
      name: 'Einplanen: Bad sanieren 2, Testbau · Kassel',
      exact: true,
    });
    await expect(queue).toHaveCount(1);
    await expect(cards).toHaveCount(width < 768 ? 2 : width === 1920 ? 6 : 4);
    await expect(queue.getByRole('link', { name: 'Alle 9 ansehen' })).toBeVisible();
    if (width >= 768) await expect(main.getByText(/9 ohne Termin/)).toBeVisible();
    if (width === 320) {
      // A team selection or filter count needs its own row even before the saved view arrives.
      const week = await main.getByRole('tab', { name: 'Woche', exact: true }).boundingBox();
      const filter = await main.getByRole('button', { name: 'Filter', exact: true }).boundingBox();
      if (!week || !filter) throw new Error('Missing week tab or filter');
      expect(week.y + week.height).toBeLessThanOrEqual(filter.y);
    }
    const date =
      width < 640 ? calendar.getByText(/^Di\s*8$/) : calendar.getByText('Di 08.09.', { exact: true });
    await expect(date).toBeVisible();
    const start = await date.boundingBox();
    if (!start) throw new Error('Missing week date while loading');
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
    await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
    const retry = calendar.getByRole('alert').getByRole('button', { name: 'Erneut versuchen', exact: true });
    await expect(retry).toBeInViewport();
    await expect(job).toBeEnabled();
    await expect(date).toBeVisible();
    const failed = await date.boundingBox();
    const action = await retry.boundingBox();
    if (!failed || !action) throw new Error('Missing calendar date or retry');
    expect(Math.abs(start.y - failed.y)).toBeLessThanOrEqual(8);
    expect(failed.y + failed.height).toBeLessThanOrEqual(action.y);
    await retry.click();
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
    await page.evaluate(() => window.calendarContract.resolveRead(1, 'Rohrprüfung'));
    await expect(calendar.getByText('Rohrprüfung')).toBeVisible();
    await expect(retry).toHaveCount(0);
    await expect(queue).toHaveCount(1);
    await expect(job).toBeEnabled();
    const ready = await date.boundingBox();
    if (!ready) throw new Error('Missing date after recovery');
    expect(Math.abs(ready.y - start.y)).toBeLessThanOrEqual(8);
    if (width === 375 || width === 1280 || width === 1920) {
      await inScope(page, 'main', async () => {
        expect(await outermostPatterns(page)).toEqual(['list-page']);
        const arrangement = calendarArrangement('admin-kalender', width);
        expect(await layoutFindings(page, { pattern: 'list-page', arrangement, selected: false })).toEqual(
          [],
        );
      });
    }
  });
}

for (const width of [375, 1280, 1920] as const) {
  test(`the worker's ${width} px week keeps its registered layout`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
    await page.addInitScript(() => {
      location.hash = 'week::employee';
    });
    await openContractFixture(page, 'office-start', { stylesheet: true });
    await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
    await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
    // The fixture shows the route's loading page beside the calendar, and only one page has a layout.
    await page.getByTestId('calendar-loading').evaluate((loading) => loading.remove());
    await expect(page.getByRole('region', { name: 'Kalenderansicht', exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toHaveCount(0);
    await inScope(page, 'main', async () => {
      expect(await outermostPatterns(page)).toEqual(['list-page']);
      const arrangement = calendarArrangement('employee-kalender', width);
      expect(await layoutFindings(page, { pattern: 'list-page', arrangement, selected: false })).toEqual([]);
    });
  });
}

test('the Start retry stays reachable beside a current queue on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript(() => {
    location.hash = 'calendar:undated';
  });
  await openContractFixture(page, 'office-start', { stylesheet: true, heading: 'Kalender' });
  // The contract runner places its own heading above the full-height Start fixture.
  const start = page.getByRole('main').getByRole('main');
  await start.evaluate((element) => element.scrollIntoView());
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(start.getByText('Rohrprüfung', { exact: true })).toBeVisible();
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  const retry = page.getByRole('alert').getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeInViewport({ ratio: 1 });
  const queue = page.getByRole('region', { name: 'Ohne Termin', exact: true });
  await expect(queue.getByRole('link', { name: 'Alle 9 ansehen' })).toBeEnabled();
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung bestätigt'));
  await expect(start.getByText('Rohrprüfung bestätigt', { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(0);
});
