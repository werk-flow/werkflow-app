import { expect, test } from '@playwright/test';
import { inScope, outermostPatterns } from '@/lib/testing/drift/patterns';
import { layoutFindings } from '@/lib/testing/drift/layout-measure';
import { openContractFixture } from './open-fixture';

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the ${width} px week keeps its dates above the failed plan and retries in place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
    await page.addInitScript(() => {
      location.hash = 'week';
    });
    await openContractFixture(page, 'office-start', { stylesheet: true, heading: 'Kalender' });
    const main = page.getByRole('main');
    const calendar = main.getByRole('region', { name: 'Kalenderansicht', exact: true });
    const loading = calendar.getByRole('status', { name: 'Kalender wird geladen' });
    await expect(loading).toBeVisible();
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
    const ready = await date.boundingBox();
    if (!ready) throw new Error('Missing date after recovery');
    expect(Math.abs(ready.y - start.y)).toBeLessThanOrEqual(8);
    if (width === 375 || width >= 1280) {
      await inScope(page, 'main', async () => {
        expect(await outermostPatterns(page)).toEqual(['list-page']);
        const arrangement =
          width === 375
            ? { rows: ['header', 'tools', ['tabs', 'filters'], 'figures', 'results'] }
            : {
                rows: ['header', 'figures', ['tabs', 'tools', 'filters'], 'results'],
                inside: { header: ['primary'] },
              };
        expect(await layoutFindings(page, { pattern: 'list-page', arrangement, selected: false })).toEqual(
          [],
        );
      });
    }
  });
}
