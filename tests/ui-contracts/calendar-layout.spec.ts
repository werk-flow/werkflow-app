import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

for (const width of [375, 1280]) {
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
    await expect(cards).toHaveCount(width < 768 ? 2 : 4);
    await expect(queue.getByRole('link', { name: 'Alle 9 ansehen' })).toBeVisible();
    if (width >= 768) await expect(main.getByText(/9 ohne Termin/)).toBeVisible();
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
  });
}
