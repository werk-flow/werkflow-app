import type { Page } from '@playwright/test';

import { expect, test } from '../support/fixtures';
import { standaloneScreen } from '../../../lib/testing/selection/standalone-route-inventory';
import { shellSettlePlan } from '../support/acceptance-settle-plan';
import { settleShell } from '../support/settle-shell';
import { expectShellFit, withCurrentEntryAtRest } from '../support/shell-regions';
import { documentViewerFrame } from '../../golden/support/steps/documents';
import { openStandaloneScreen } from '../support/standalone-sessions';
import {
  APP_FAMILY_RUN_ORDER,
  SHELL_REFERENCES,
  STANDALONE_FAMILIES,
  currentEntryOf,
  shellReferenceName,
  shellStateOf,
  stepCalendarToNextWeek,
  type AppFamily,
  type StandaloneFamily,
} from '../support/visual-families';
import {
  DESKTOP,
  PHONE,
  acceptedDestinations,
  expectAcceptedCurrentEntry,
  expectReference,
  expectShellReference,
  holdWallClock,
  pageBody,
  prepareComparison,
  settlePage,
} from '../support/visual-references';
import { prepareVisualWorld, standaloneReplacements, visualReplacements } from '../support/visual-fixtures';
import { LAYOUTS, layoutWidths } from '../../../lib/testing/drift/layouts';
import { CONVERTED_SCREENS } from '../../../lib/testing/drift/screen-table';
import { COMPANY_SCREENS } from '../support/company/screens';
import { inEachCompanyView } from '../support/company/views';
import { expectNoDrift } from '../support/drift/check';
import { switchScheme } from '../../../lib/testing/scheme';

// Visual references (release mode only): one reference per page family
// (tests/audit/support/visual-families.ts), so a change that alters how an
// accepted screen looks fails until the owner accepts the new picture. Each
// family renders its desktop and its phone reference, each in light and dark
// mode. The app families run in `APP_FAMILY_RUN_ORDER`, the calendar last.
// The app shell has its own few references and runs first. Every app family then measures how page and
// shell fit, checks that the shell around it matches the shell's reference, and compares its page alone
// (tests/audit/support/shell-regions.ts), so a shell change rewrites no page's reference.
// docs/technical/standards-audit.md owns the acceptance and update rules.
// Each converted company screen is held to Grundlagen and its pattern here too
// (lib/testing/drift/screen-table.ts), so every product change checks it.
// Tag: @AUDIT-VISUAL.

type Replacements = readonly (readonly [string, string])[];

type Device = 'desktop' | 'phone';
type Scheme = 'light' | 'dark';

/** The desktop, then the phone, each opened anew at its width on a held wall clock and compared in light and dark. */
async function inEachView(
  page: Page,
  open: (viewport: { width: number; height: number }) => Promise<void>,
  compare: (view: { device: Device; scheme: Scheme }) => Promise<void>,
): Promise<void> {
  await holdWallClock(page);
  for (const [device, viewport] of [
    ['desktop', DESKTOP],
    ['phone', PHONE],
  ] as const) {
    await switchScheme(page, 'light');
    await open(viewport);
    await compare({ device, scheme: 'light' });
    await switchScheme(page, 'dark');
    await compare({ device, scheme: 'dark' });
  }
  await switchScheme(page, 'light');
}

async function expectAppFamily(
  page: Page,
  family: AppFamily,
  route: string,
  replacements: Replacements,
): Promise<void> {
  const open = async (viewport: { width: number; height: number }): Promise<void> => {
    await page.setViewportSize(viewport);
    await page.goto(route);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: family.heading, exact: true })).toBeVisible();
    if (family.title)
      await expect(main.getByRole('heading', { level: 2, name: family.title, exact: true })).toBeVisible();
    if (family.embeddedCalendar) await stepCalendarToNextWeek(page);
    // The shell's live reads land after the page body, some without a skeleton (the nav's badge counts).
    // The sample PDF frame replaces its skeleton on this page, with no dialog trigger to settle before.
    if (route === '/einstellungen/dokumente')
      await expect(documentViewerFrame(main, 'Musterangebot')).toBeVisible();
    await settleShell(page, shellSettlePlan('page', route).whenReady);
    const body = pageBody(main);
    await settlePage(page, body);
    if (family.readyText) await expect(body.getByText(family.readyText)).toBeVisible();
  };
  await inEachView(page, open, async ({ device, scheme }) => {
    const name = `${family.id}-${device}-${scheme}`;
    await prepareComparison(page, replacements, Boolean(family.calendarWeek ?? family.embeddedCalendar));
    // The shell comes first: an update writes no page picture where the shell or the fit is wrong.
    const marked = shellReferenceName(family.role, device, 'aufgaben', scheme);
    const entry = currentEntryOf(route);
    // The phone's tab bar holds three entries; an area without a tab marks none there.
    const current =
      device === 'desktop' || (entry && acceptedDestinations(marked).includes(entry)) ? entry : null;
    await expectShellFit(page, name, { desktop: device === 'desktop', current });
    await expectAcceptedCurrentEntry(page, marked, name);
    const state = shellStateOf(route, device);
    await expectShellReference(page, shellReferenceName(family.role, device, state, scheme), {
      atRest: state === 'ruhe',
      on: name,
    });
    await expectReference(page, name, 'page');
  });
}

async function expectStandaloneFamily(
  page: Page,
  family: StandaloneFamily,
  path: string,
  replacements: Replacements,
): Promise<void> {
  const open = async (viewport: { width: number; height: number }): Promise<void> => {
    await page.setViewportSize(viewport);
    await page.goto(path);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: family.heading, exact: true })).toBeVisible();
    await settlePage(page, main);
  };
  await inEachView(page, open, async ({ device, scheme }) => {
    await prepareComparison(page, replacements);
    await expectReference(page, `${family.id}-${device}-${scheme}`);
  });
}

test.describe('@AUDIT-VISUAL rendered references of the app shell', () => {
  for (const { role, device, state, route } of SHELL_REFERENCES)
    test(`the ${role} shell on the ${device} matches its reference „${state}“`, async ({
      rolePage,
      world,
    }) => {
      await prepareVisualWorld(world);
      const page = await rolePage(role);
      const replacements = await visualReplacements(world);
      await holdWallClock(page);
      await page.setViewportSize(device === 'desktop' ? DESKTOP : PHONE);
      await page.goto(route);
      await settleShell(page, shellSettlePlan('page', route).whenReady);
      await settlePage(page, pageBody(page.getByRole('main')));
      for (const scheme of ['light', 'dark'] as const) {
        await switchScheme(page, scheme);
        const name = shellReferenceName(role, device, state, scheme);
        await prepareComparison(page, replacements);
        await expectShellFit(page, name, { desktop: device === 'desktop', current: currentEntryOf(route) });
        if (state === 'ruhe') {
          const marked = shellReferenceName(role, device, 'aufgaben', scheme);
          await expectAcceptedCurrentEntry(page, marked, name);
          await withCurrentEntryAtRest(page, () => expectReference(page, name, 'shell'));
        } else await expectReference(page, name, 'shell');
      }
    });
});

test.describe('@AUDIT-VISUAL rendered references of every page family', () => {
  for (const family of APP_FAMILY_RUN_ORDER) {
    if (family.role === 'admin')
      test(`${family.id} matches its references`, async ({ adminPage, world }) => {
        const details = await prepareVisualWorld(world);
        const route = await family.route(details, adminPage, world);
        await expectAppFamily(adminPage, family, route, await visualReplacements(world));
      });
    else
      test(`${family.id} matches its references`, async ({ employeePage, world }) => {
        const details = await prepareVisualWorld(world);
        const route = await family.route(details, employeePage, world);
        await expectAppFamily(employeePage, family, route, await visualReplacements(world));
      });
  }

  for (const family of STANDALONE_FAMILIES) {
    test(`${family.id} matches its references`, async ({ browser, baseURL, world }) => {
      const screen = standaloneScreen(family.screen);
      const opened = await openStandaloneScreen({ browser, baseURL, world, screen });
      const { context, page, email, path } = opened;
      try {
        const replacements = [...(await visualReplacements(world)), ...standaloneReplacements(world, email)];
        await expectStandaloneFamily(page, family, path, replacements);
      } finally {
        await context.close();
      }
    });
  }
});

test.describe('@AUDIT-VISUAL converted screens hold to Grundlagen and their pattern', () => {
  for (const screen of COMPANY_SCREENS.filter(({ id }) => CONVERTED_SCREENS.includes(id)))
    test(`${screen.id} has no drift`, async ({ rolePage, browser, baseURL, world }, testInfo) => {
      const layout = LAYOUTS[screen.id];
      await inEachCompanyView(
        { rolePage, browser, baseURL, world },
        screen,
        async ({ page, width, scheme }) => {
          await expectNoDrift(page, testInfo, screen.id, { width, scheme });
          await screen.check?.(page, { width, scheme });
        },
        layout ? layoutWidths(layout) : undefined,
      );
    });
});
