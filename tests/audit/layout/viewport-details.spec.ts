import type { Locator } from '@playwright/test';
import { DEFAULT_SETTINGS_SECTION_SLUG, getSettingsHref } from '../../../lib/settings/sections';
import { expect, test } from '../support/fixtures';
import {
  DYNAMIC_PHONE_ROUTES,
  MANAGER_PHONE_ROUTES,
  PHONE_REDIRECTS,
} from '../../../lib/testing/selection/mobile-route-inventory';
import { layoutNames, prepareLayoutDetails } from '../support/layout-fixtures';
import { calendarGrid } from '../support/performance-steps';
import { detailDestination, openSurface, surfaceDestination } from '../support/surface-routes';
import {
  expectMainThreadSettles,
  expectNoControlUnderClock,
  expectPhoneLayout,
  expectWideLayout,
} from '../support/viewport-audit';
import {
  clockInLauncher,
  clockInOnJob,
  clockOut,
  runningClockLauncher,
} from '../../golden/support/steps/time-clock';
import { timeHistoryPanel, timeHistoryTab } from '../../golden/support/steps/time-entries';
import { monthlyResultListRow, monthlyResults } from '../../golden/support/steps/time-periods';

// Design canon (werkflow-design, "Density and layout"): the detail pages, the
// field worker's work packs and the route aliases fit a 375 px phone, and every
// manager page and detail page fits the tablet and laptop widths (768, 1024,
// 1280 and 1680 px). The list pages at 375 px run in audit:layout
// (mobile-viewport.spec.ts). Tag: @AUDIT-LAYOUT.

test.describe('@AUDIT-LAYOUT tablet and laptop widths: no horizontal scroll', () => {
  for (const route of MANAGER_PHONE_ROUTES) {
    test(`admin ${route} fits 768, 1024, 1280 and 1680 px`, async ({ adminPage, world, businessDate }) => {
      const destination = await surfaceDestination(route, adminPage, world, businessDate);
      await expectWideLayout(adminPage, destination.route, world);
    });
  }

  for (const pattern of DYNAMIC_PHONE_ROUTES) {
    test(`admin ${pattern} fits 768, 1024, 1280 and 1680 px`, async ({ adminPage, world, businessDate }) => {
      const destination = await detailDestination(pattern, adminPage, world, businessDate);
      await expectWideLayout(adminPage, destination.route, world);
    });
  }
});

test.describe('@AUDIT-LAYOUT phone details and route aliases', () => {
  for (const pattern of DYNAMIC_PHONE_ROUTES) {
    test(`admin ${pattern} fits a 375 px viewport`, async ({ adminPage, world, businessDate }, testInfo) => {
      const destination = await detailDestination(pattern, adminPage, world, businessDate);
      await expectPhoneLayout(adminPage, destination.route, testInfo, destination.heading);
      if (pattern === '/zeiterfassung/perioden/[periodId]') {
        const employeeName = `${world.users.employee.firstName} ${world.users.employee.lastName}`;
        await expect(
          monthlyResultListRow(monthlyResults(adminPage), employeeName).getByText(employeeName, {
            exact: true,
          }),
        ).toBeVisible();
      }
    });
  }

  test('admin scoped project handover fits a 375 px viewport', async ({ adminPage, world }, testInfo) => {
    const details = await prepareLayoutDetails(world);
    await expectPhoneLayout(
      adminPage,
      `/auftraege/uebergaben/projekt/${details.projectId}`,
      testInfo,
      layoutNames(world).project,
    );
  });

  for (const pattern of [
    '/auftraege/[jobNumber]',
    '/auftraege/projekt/[projectNumber]/[jobNumber]',
  ] as const) {
    test(`employee ${pattern} work pack fits a 375 px viewport`, async ({
      adminPage,
      employeePage,
      world,
      businessDate,
    }, testInfo) => {
      const destination = await detailDestination(pattern, adminPage, world, businessDate);
      await expectPhoneLayout(employeePage, destination.route, testInfo, destination.heading);
      // A lifecycle transition reloads the pack with a flash param, which the
      // page strips with a route transition while hydration work is pending.
      await employeePage.goto(`${destination.route}?field_transition=updated`);
      await expect(employeePage).toHaveURL(
        (url) => decodeURIComponent(url.pathname) === destination.route && url.search === '',
      );
      // The URL changes before the replace's server render arrives; the loop began after that render.
      await employeePage.waitForLoadState('networkidle');
      await expectMainThreadSettles(employeePage, `${destination.route} after a lifecycle transition`);
    });
  }

  for (const alias of PHONE_REDIRECTS) {
    test(`admin ${alias.route} redirects to its audited page`, async ({ adminPage }, testInfo) => {
      await adminPage.goto(alias.route);
      await expect(adminPage).toHaveURL((url) => url.pathname === alias.destination);
      await expectPhoneLayout(adminPage, alias.destination, testInfo);
    });
  }
});

// The clock dock never covers a page control, in either clock state, at any
// scroll position: while clocked in, the activity and the two hot keys sit in
// the dock; clocked out, the dock holds the start button. The pages are the
// ones where the floating clock covered controls (werk-flow/werkflow-planning#59
// and #89). The phone list and detail pages run the same check clocked out.
test.describe('@AUDIT-LAYOUT the clock dock never covers a control', () => {
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1280, height: 800 },
  ]) {
    test(`employee at ${viewport.width} px, clocked out and clocked in on a job: work pack, time pages and settings stay clear`, async ({
      adminPage,
      employeePage,
      world,
      businessDate,
    }) => {
      const pack = await detailDestination('/auftraege/[jobNumber]', adminPage, world, businessDate);
      await employeePage.setViewportSize(viewport);
      const expectFieldPagesClear = async (state: string, launcher: Locator): Promise<void> => {
        // /einstellungen redirects to its default section once the client router runs; open that page.
        const settings = { route: getSettingsHref(DEFAULT_SETTINGS_SECTION_SLUG) };
        for (const destination of [pack, { route: '/zeiterfassung' }, settings]) {
          await openSurface(employeePage, destination);
          await expect(launcher).toBeEnabled();
          await expectNoControlUnderClock(employeePage, `${state}, ${destination.route}`);
        }
        await openSurface(employeePage, { route: '/zeiterfassung' });
        await timeHistoryTab(employeePage).click();
        await expect(timeHistoryPanel(employeePage)).toBeVisible();
        await expectNoControlUnderClock(employeePage, `${state}, /zeiterfassung Verlauf`);
      };
      await expectFieldPagesClear('clocked out', clockInLauncher(employeePage));
      await clockInOnJob(employeePage, pack.heading);
      try {
        await expectFieldPagesClear('clocked in', runningClockLauncher(employeePage));
      } finally {
        await clockOut(employeePage);
      }
    });

    test(`admin clocked out at ${viewport.width} px: the period's findings stay clear`, async ({
      adminPage,
      world,
      businessDate,
    }) => {
      const period = await detailDestination(
        '/zeiterfassung/perioden/[periodId]',
        adminPage,
        world,
        businessDate,
      );
      await adminPage.setViewportSize(viewport);
      await openSurface(adminPage, period);
      await expect(clockInLauncher(adminPage)).toBeEnabled();
      await expectNoControlUnderClock(adminPage, period.route);
    });
  }
});

// werk-flow/werkflow-planning#685: the office start loads its layout's and
// calendar's code after the page. When the first Aufgaben read answered before
// that code arrived, its update reached the server-rendered boundary, React
// rendered it anew and showed the fallback over the drawn calendar, and the
// skeleton's week grid overflowed the column at 768 px.
test.describe('@AUDIT-LAYOUT the office start never swaps a drawn calendar for its skeleton', () => {
  test('admin /dashboard: the tasks answering before the calendar code arrives keep the calendar', async ({
    adminPage,
  }) => {
    // The scripts the document names pass; every later script chunk waits until the tasks answered.
    const documentScripts = new Set<string>();
    let heldChunks = 0;
    let releaseChunks = (): void => {};
    const chunksReleased = new Promise<void>((resolve) => {
      releaseChunks = resolve;
    });
    await adminPage.route('**/dashboard', async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const response = await route.fetch();
      const body = await response.text();
      for (const [path] of body.matchAll(/\/_next\/static\/chunks\/[^"'\s]+?\.js/g))
        documentScripts.add(path);
      return route.fulfill({ response, body });
    });
    await adminPage.route('**/_next/static/chunks/*.js', async (route) => {
      if (!documentScripts.has(new URL(route.request().url()).pathname)) {
        heldChunks += 1;
        await chunksReleased;
      }
      return route.fallback();
    });
    // What the calendar's place showed, in order: its skeleton or the calendar.
    await adminPage.addInitScript(() => {
      const shown: string[] = [];
      Reflect.set(window, '__officeStartCalendar', shown);
      // Seen means drawn: React keeps a suspended calendar mounted but hidden beside its skeleton.
      const seen = (selector: string): boolean =>
        Array.from(document.querySelectorAll(selector)).some(
          (element) => element.getClientRects().length > 0,
        );
      new MutationObserver(() => {
        const state = seen('[aria-label="Kalender wird geladen"]')
          ? 'skeleton'
          : seen('[data-calendar-scroll-container]')
            ? 'calendar'
            : null;
        if (state && shown.at(-1) !== state) shown.push(state);
      }).observe(document, { subtree: true, childList: true, attributes: true });
    });
    const tasksAnswered = adminPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/background-read' &&
        new URL(response.url()).searchParams.get('kind') === 'attention-overview',
    );
    // The held chunks hold the load event too, so the navigation ends with the parsed document.
    await adminPage.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await tasksAnswered;
    // The page asked for the code it waits for: the answer's update reached its boundary first.
    await expect.poll(() => heldChunks).toBeGreaterThan(0);
    releaseChunks();
    await expect(calendarGrid(adminPage)).toBeVisible();
    const shown = await adminPage.evaluate(() => {
      const value: unknown = Reflect.get(window, '__officeStartCalendar');
      return Array.isArray(value) ? value.map(String) : [];
    });
    expect(shown.slice(shown.indexOf('calendar')), 'once drawn, the calendar stays').toEqual(['calendar']);
  });
});
