import { expect, test, type Locator } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

// The loading header is decorative, so include its cells even though the accessibility tree omits them.
function weekdays(frame: Locator, phone: boolean) {
  return frame.locator(phone ? 'button[data-week-date]' : '[role="columnheader"]:not([data-board-corner])');
}

async function positions(days: Locator) {
  return days.evaluateAll((cells) =>
    cells.map((cell) => {
      const { x, width } = cell.getBoundingClientRect();
      return { label: cell.textContent, x, width };
    }),
  );
}

for (const [view, role] of [
  ['week', 'admin'],
  ['calendar', 'buero'],
  ['week', 'employee'],
] as const) {
  for (const width of [320, 375, 768, 1280, 1920]) {
    test(`${role} ${view === 'calendar' ? 'Start' : 'Kalender'} at ${width} places weekdays only once the saved week is known`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
      await page.addInitScript((hash) => {
        location.hash = hash;
      }, `${view}:undated:${role}`);
      await openContractFixture(page, 'office-start', {
        stylesheet: true,
        extraCss: appFonts() + '@media(min-width:768px){body{margin-left:248px}}',
      });
      const route = page.getByTestId('calendar-loading');
      const live = page.getByRole('main').getByRole('main');
      const plan = live.getByRole('region', { name: 'Kalenderansicht', exact: true });
      const phone = width < 640;
      const days = weekdays(plan, phone);
      const office = role !== 'employee';
      await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
      await page.evaluate(() => document.fonts.ready);
      await expect(route.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
      await expect(days).toHaveCount(office ? 5 : 7);
      const pending = await positions(days);
      expect(pending[4]?.label).toMatch(/^Fr/);
      // The employee route reserves the personal day timeline until the saved view arrives.
      const routeWeek = route.locator('[data-loading-week]');
      await expect(routeWeek).toHaveCount(office ? 1 : 0);
      expect(
        await positions(weekdays(routeWeek, phone)),
        'The route cannot know the saved weekend setting',
      ).toEqual([]);
      if (office) {
        const anchor = phone ? '[data-week-part] [data-scroll-region="tab-strip"]' : '[data-board-corner]';
        const placeholder = await route.locator(anchor).boundingBox();
        const loaded = await plan.locator(anchor).boundingBox();
        if (!placeholder || !loaded) throw new Error('Missing week header');
        expect(placeholder.x).toBe(loaded.x);
        expect(placeholder.height).toBe(loaded.height);
        if (!phone) {
          const nameWidth = view === 'week' && width === 1920 ? 208 : 184;
          expect(loaded.width).toBe(nameWidth);
          expect(placeholder.width).toBe(nameWidth);
        }
      }
      await page.evaluate(() => window.calendarContract.resolveRead(0, '', false));
      const retry = plan.getByRole('alert').getByRole('button', { name: 'Erneut versuchen', exact: true });
      await expect(retry).toBeVisible();
      expect(await positions(days)).toEqual(pending);
      await retry.press('Enter');
      await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
      await page.evaluate(() => window.calendarContract.resolveRead(1, 'Rohrprüfung'));
      await expect(live.locator('[data-calendar-state="ready"]')).toBeVisible();
      if (!office && phone) {
        // The fixture has no personal row. A phone must not present its days as free.
        await expect(plan.locator('[data-slot="empty-state"]')).toBeVisible();
        await expect(days).toHaveCount(0);
        return;
      }
      expect(await positions(days)).toEqual(pending);
    });
  }
}
