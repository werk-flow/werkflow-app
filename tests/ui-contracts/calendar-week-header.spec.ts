import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test('a short Start week leaves the entire retry below the pinned dates and scrolls the tools into focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 360 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript(() => {
    location.hash = 'calendar:undated:buero';
  });
  await openContractFixture(page, 'office-start', { stylesheet: true, extraCss: appFonts() });
  const start = page.getByRole('main').getByRole('main');
  await start.evaluate((element) => element.scrollIntoView());
  const plan = start.getByRole('region', { name: 'Kalenderansicht', exact: true });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
  const retry = plan.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await retry.scrollIntoViewIfNeeded();
  const day = await plan.getByText(/^Di\s*8$/).boundingBox();
  const action = await retry.boundingBox();
  if (!day || !action) throw new Error('Missing Tuesday or retry');
  expect(action.y).toBeGreaterThanOrEqual(day.y + day.height);
  await expect(retry).toBeInViewport({ ratio: 1 });
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, 'Rohrprüfung'));
  await expect(retry).toHaveCount(0);

  await start.getByRole('button', { name: 'Nächste Woche', exact: true }).press('Tab');
  await page.keyboard.press('Tab');
  const filter = start.getByRole('button', { name: /^Filter/ });
  await expect(filter).toBeFocused();
  const bottom = await filter.evaluate((button) => {
    const style = getComputedStyle(button);
    return (
      button.getBoundingClientRect().bottom + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)
    );
  });
  const bounds = await plan.boundingBox();
  if (!bounds) throw new Error('Missing plan below the header');
  expect(bottom).toBeLessThanOrEqual(bounds.y);
});
