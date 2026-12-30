import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test('an overflowing phone week skips disabled dates and reveals the selected day after retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript(() => {
    location.hash = 'week:undated';
  });
  await openContractFixture(page, 'office-start', { stylesheet: true, extraCss: appFonts() });

  const plan = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  const queue = plan.getByRole('button', { name: 'Einsätze öffnen', exact: true });
  const strip = plan.locator('[data-week-part] [data-scroll-region="tab-strip"]');
  async function checkDisabledDates() {
    await expect(strip.locator('button:disabled')).toHaveCount(7);
    expect(await strip.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    await plan.press('Tab');
    await expect(queue).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(plan).toBeFocused();
  }

  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  await checkDisabledDates();
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
  await expect(plan.getByText('Rohrprüfung')).toBeVisible();
  await plan.press('Tab');
  await expect(plan.getByRole('button', { name: 'Mo 7.9.', exact: true })).toBeFocused();
  const sunday = plan.getByRole('button', { name: 'So 13.9.', exact: true });
  await sunday.press('Enter');
  await expect(sunday).toHaveAttribute('aria-pressed', 'true');
  await expect(sunday).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
  await page.evaluate(() => window.calendarContract.resolveRead(1, '', false));
  const retry = page.getByRole('alert').getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  const scrollTop = await plan.evaluate((node) => node.scrollTop);
  expect(scrollTop).toBeGreaterThan(0);
  await checkDisabledDates();

  await retry.press('Enter');
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(3);
  // Return to the visits after tabbing through the queue.
  await plan.evaluate((node, top) => (node.scrollTop = top), scrollTop);
  await page.evaluate(() => window.calendarContract.resolveRead(2, 'Rohrprüfung bestätigt'));
  await expect(plan).toBeFocused();
  await expect(plan).toHaveJSProperty('scrollTop', scrollTop);
  await expect(sunday).toHaveAttribute('aria-pressed', 'true');
  await expect(sunday).toBeInViewport({ ratio: 1 });
});
