import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { EMPTY_CALENDAR_BOARD } from '@/lib/calendar/board';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { card } from './calendar-views-support';

let script: string;
test.beforeAll(() => {
  assertWorkspaceTestLock();
  script = execFileSync('bun', [join(__dirname, 'calendar-undated-boundary-bundle.ts')], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
});

for (const width of [320, 375]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the personal phone day reserves the first visit at ${width} in ${scheme}`, async ({ page }) => {
      const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
      if (!css) throw new Error('Missing contract stylesheet');
      await page.clock.setFixedTime(new Date('2026-09-07T10:00:00Z'));
      await page.setViewportSize({ width, height: 812 });
      await switchScheme(page, scheme);
      await page.route('http://localhost/?employee', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html lang="de"><body></body></html>',
        }),
      );
      await page.goto('http://localhost/?employee');
      await page.addStyleTag({ path: css });
      await page.addStyleTag({ content: appFonts() });
      await page.addScriptTag({ content: script });
      const loading = page.getByRole('status', { name: 'Kalender wird geladen' });
      await expect(loading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(loading.getByRole('button')).toHaveCount(0);
      const placeholder = await loading.locator('[data-slot="list-row"] > *').boundingBox();
      if (!placeholder) throw new Error('Missing personal visit placeholder');

      // The route opens on the employee's day. This fixture has a saved week, so return to Tag.
      await page.evaluate((board) => {
        window.calendarContract.plan = {
          board,
          jobs: [
            {
              id: 'visit',
              title: 'Therme warten',
              status: 'nicht_bearbeitet',
              executionState: null,
              priority: 'mittel',
              jobNumber: null,
              plannedDate: '2026-09-07',
              plannedTime: '08:30',
              estimatedDurationMinutes: 105,
              plannedWorkingMinutes: null,
              location: 'Kassel',
              clientName: 'Musterkunde',
              clientAddress: null,
              projectName: null,
              projectNumber: null,
              assignedUserIds: ['contract-caller'],
            },
          ],
        };
        window.renderQueue(0);
      }, EMPTY_CALENDAR_BOARD);
      await page.getByRole('tab', { name: 'Tag', exact: true }).click();
      const visit = card(page, 'Therme warten');
      await expect(visit).toBeVisible();
      const day = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
      await expect(day.getByText('Montag', { exact: true })).toBeVisible();
      expect(placeholder).toEqual(await visit.boundingBox());

      // The next day has no visits. Its shorter message must still start at the same spot.
      await page.getByRole('button', { name: 'Nächster Tag' }).click();
      const empty = day.locator('[data-slot="empty-state"]');
      await expect(empty).toBeVisible();
      const { x, y, width: rowWidth } = placeholder;
      expect(await empty.boundingBox()).toMatchObject({ x, y, width: rowWidth });
    });
  }
}
