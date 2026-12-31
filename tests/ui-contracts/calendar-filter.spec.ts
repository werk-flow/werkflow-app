import { expect, test, type Locator } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { grundlagenFindings } from '@/lib/testing/drift/grundlagen';
import { grundlagenReference, placeGrundlagenProbes } from '../audit/support/drift/registry';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function positions(frame: Locator, filter: Locator, tabs: Locator) {
  const origin = await frame.boundingBox();
  const button = await filter.boundingBox();
  const strip = await tabs.boundingBox();
  if (!origin || !button || !strip) throw new Error('Missing calendar filter or view tabs');
  return {
    x: button.x,
    y: button.y - origin.y,
    width: button.width,
    height: button.height,
    tabsX: strip.x,
    tabsY: strip.y - origin.y,
  };
}

test.use({ hasTouch: true });
for (const [view, role] of [
  ['week', 'admin'],
  ['week', 'buero'],
  ['calendar', 'admin'],
  ['calendar', 'buero'],
  ['day', 'employee'],
] as const) {
  for (const width of [320, 375, 768, 1280, 1920]) {
    test(`${role} ${view === 'calendar' ? 'Start' : view} at ${width} keeps the filter and tabs in place with and without a saved filter`, async ({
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
      const loading = page.getByTestId('calendar-loading');
      const live = page.getByRole('main').getByRole('main');
      const filter = live.getByRole('button', { name: /^Filter(,|$)/ });
      const tabs = live.getByRole('tablist', { name: 'Kalenderansicht' });
      await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
      await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));
      await expect(live.locator('[data-calendar-state="ready"]')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const placeholder = loading.locator('[data-slot="skeleton"]').filter({ hasText: /^Filter$/ });
      const strip = loading.locator('[data-pattern-region="strip"]').filter({ hasText: 'Woche' });
      const expected = await positions(loading, placeholder, strip);
      await expect(filter).toHaveAccessibleName('Filter, 1 aktiv');
      // A narrow pane shows only the icon and the count: the tooltip names them.
      await expect(filter).toHaveAttribute('title', 'Filter, 1 aktiv');
      await expect(filter.getByText('1', { exact: true })).toBeVisible();
      const saved = await positions(live, filter, tabs);
      expect(saved).toEqual(expected);
      await placeGrundlagenProbes(page);
      expect(
        await grundlagenFindings(page, grundlagenReference().glyphs, '[aria-label="Filter, 1 aktiv"]'),
      ).toEqual([]);
      expect(await tabs.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      if (width === 375) expect(saved.y).toBe(saved.tabsY);
      if (width < 768) {
        expect(saved.width).toBeGreaterThanOrEqual(44);
        expect(saved.height).toBeGreaterThanOrEqual(44);
      }
      await switchScheme(page, 'dark');
      expect(await positions(live, filter, tabs)).toEqual(await positions(loading, placeholder, strip));
      await filter.press('Enter');
      await page
        .getByRole('checkbox', {
          name: role === 'employee' ? 'Termine' : 'Wochenende ausblenden',
          exact: true,
        })
        .press('Space');
      await page.keyboard.press('Escape');
      await expect(filter).toBeFocused();
      await expect(filter).toHaveAccessibleName('Filter');
      expect(await positions(live, filter, tabs)).toEqual(expected);
      await switchScheme(page, 'light');
      expect(await positions(live, filter, tabs)).toEqual(expected);
      await filter.tap();
      const panel = page.getByRole('dialog');
      await expect(panel).toBeInViewport({ ratio: 1 });
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await expect(page.getByRole('checkbox', { name: 'Termine', exact: true })).toBeVisible();
    });
  }
}
