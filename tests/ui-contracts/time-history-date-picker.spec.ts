import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test.use({ hasTouch: true });

for (const role of ['employee', 'buero'] as const) {
  test(`the first ${role} history calendar keeps all six weeks reachable`, async ({ page }) => {
    const phone = role === 'employee';
    await page.setViewportSize(phone ? { width: 375, height: 812 } : { width: 1280, height: 800 });
    await page.clock.setFixedTime(new Date(phone ? '2026-12-30T10:00:00Z' : '2027-01-29T10:00:00Z'));
    await page.addInitScript((own) => {
      window.correctionHistory = own ? { total: 1, submitted: 'own' } : { total: 2, submitted: 'office' };
    }, phone);
    await openContractFixture(page, `entry-history-${role}`, {
      stylesheet: true,
      extraCss: appFonts() + 'main { padding-inline: 16px; }',
    });
    await page.evaluate(() => document.fonts.ready);
    const start = page.getByRole('group', { name: 'Von', exact: true });
    if (phone) {
      await page.getByRole('button', { name: 'Filter', exact: true }).tap();
    } else {
      // The office toolbar leaves enough room below for five weeks and above for six.
      await start.evaluate((field) => {
        document.body.style.paddingTop = `${466 - field.getBoundingClientRect().top}px`;
      });
    }
    await start.getByRole('button', { name: 'Kalender öffnen' }).tap();
    // The contract bundle contains the calendar. Grow it in place as a late download would.
    if (!phone) await page.getByRole('button', { name: 'Zum vorherigen Monat' }).tap();
    const grid = page.getByRole('grid');
    await expect(grid.getByRole('button')).toHaveCount(42);
    await expect(grid).toBeInViewport({ ratio: 1 });
    const day = phone ? 29 : 30;
    await grid.getByRole('button', { name: new RegExp(`${day}\\. November 2026`) }).tap();
    await expect(grid).toHaveCount(0);
    await expect(start).toContainText(`${day}.11.2026`);
  });
}
