import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { composeReadiness } from '@/lib/dispatch/readiness';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { appFonts } from './app-fonts';
import { nextStepPanel, openContractFixture } from './open-fixture';

async function openRecord(page: Page, state: 'loading' | 'ready') {
  const { dimensions, unplannedReason } = composeReadiness({
    planning: { state: 'assessed', localDate: '2027-01-15', conflicts: [] },
    site: { known: true, name: 'Werkhalle Nord', accessNotes: null },
    travelNotes: [],
    material: { state: 'no_demand' },
  });
  await page.addInitScript(
    ({ mode, readiness }) => {
      window.uiContractJobRecord = mode;
      window.uiContractLifecycleSeed = { readiness };
    },
    { mode: state, readiness: { dimensions, unplannedReason, snapshot: [] } },
  );
  await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function layout(page: Page) {
  return page.getByRole('main').evaluate((main) => {
    const boxes: Record<string, number[]> = {};
    for (const key of ['header', 'quick', 'next', 'main', 'facts']) {
      const node = main.querySelector('[data-pattern-region="' + key + '"]');
      if (!node) throw Error(key);
      const { x, y, width, height } = node.getBoundingClientRect();
      // The material and document lists precede the facts on small screens.
      boxes[key] = key === 'facts' ? [x, width] : [x, y, width, height];
    }
    return boxes;
  });
}

test('the first visit opens its date without sending the staffing action to a past visit', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2027-01-16T10:00:00Z'));
  await page.addInitScript(() => {
    window.uiContractJobRecord = 'ready';
    window.uiContractVisit = { plannedDate: '2027-01-15', scheduledVisitCount: 3 };
    window.uiContractLifecycleSeed = {
      readiness: { dimensions: [], unplannedReason: 'no_assignees', snapshot: [] },
    };
  });
  await openContractFixture(page, 'edit-job');
  const visits = page.getByRole('region', { name: 'Einsätze', exact: true });
  await expect(visits.getByRole('link', { name: 'Zur Plantafel' })).toHaveAttribute(
    'href',
    '/kalender?date=2027-01-15',
  );
  await expect(nextStepPanel(page).getByRole('link', { name: 'In der Plantafel planen' })).toHaveAttribute(
    'href',
    '/kalender',
  );
});

test('the office record holds its header, next action, readiness and visit in place as it loads', async ({
  page,
  context,
}) => {
  const ready = await context.newPage();
  await ready.clock.setFixedTime(new Date('2026-12-29T10:00:00Z'));
  await Promise.all([openRecord(page, 'loading'), openRecord(ready, 'ready')]);
  const visits = ready.getByRole('region', { name: 'Einsätze', exact: true });
  const time = visits.getByText('08:30', { exact: true });
  await expect(time).toHaveCSS('font-weight', '400');
  await expect(visits.getByText('Geplanter Termin', { exact: true })).toBeVisible();
  for (const width of [320, 375, 768, 1280, 1920]) {
    const size = { width, height: 900 };
    await page.setViewportSize(size);
    await ready.setViewportSize(size);
    const loading = await layout(page);
    const loaded = await layout(ready);
    const date = visits.getByText(/15\.01\.2027$/).filter({ visible: true });
    await expect(date).toHaveCSS('font-weight', '400');
    const lines = await time.evaluate((node) => {
      const day = node.previousElementSibling?.getBoundingClientRect();
      if (!day) throw Error('Missing date above the scheduled start');
      const start = node.getBoundingClientRect();
      return {
        offset: start.left - day.left,
        gap: start.top - day.bottom,
        height: day.height,
        width: start.width,
      };
    });
    expect(lines, 'date and time at ' + width).toEqual({
      offset: 0,
      gap: 2,
      height: 20,
      width: width < 640 ? 92 : 110,
    });
    for (const [name, box] of Object.entries(loaded)) {
      for (const [i, n] of box.entries()) {
        expect(Math.abs(n - (loading[name]?.[i] ?? NaN)), name + ' at ' + width).toBeLessThanOrEqual(8);
      }
    }
  }
});

async function officeHeader(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  return page.getByRole('main').evaluate((main, width) => {
    // Match the shell's sidebar and the space it leaves for phone search and report.
    main.style.marginInlineStart = width >= 768 ? '248px' : '0';
    main.style.setProperty('--shell-actions', width >= 768 ? '0px' : '80px');
    function box(selector: string) {
      const node = main.querySelector(selector);
      if (!node) throw Error(selector);
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    }
    const parts = {
      path: box('[data-page-header] nav'),
      tools: box('[data-page-header] > div'),
      title: box('.record-summary h1'),
      details: box('.record-meta'),
      quick: box('[data-pattern-region="quick"]'),
      next: box('[data-pattern-region="next"]'),
      visit: box('section[aria-label="Einsätze"]'),
    };
    return { parts, skeletons: {}, headerRetained: false };
  }, width);
}

test('the tablet scrollbar leaves the next action and visit in place', async ({ page, context }) => {
  const ready = await context.newPage();
  await Promise.all([openRecord(page, 'loading'), openRecord(ready, 'ready')]);
  for (const gutter of [10, 20]) {
    const narrow = async (view: Page) => {
      await view.addStyleTag({ content: `main { margin-inline-end: ${gutter}px }` });
      return officeHeader(view, 768);
    };
    const [loading, loaded] = await Promise.all([narrow(page), narrow(ready)]);
    expect(frameBreaches(loading, loaded), 'scrollbar width ' + gutter).toEqual([]);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`office job identity and actions fit beside the sidebar in ${theme}`, async ({ page, context }) => {
    const loading = await context.newPage();
    await Promise.all([openRecord(page, 'ready'), openRecord(loading, 'loading')]);
    await Promise.all([switchScheme(page, theme), switchScheme(loading, theme)]);
    const main = page.getByRole('main');
    const menu = main.getByRole('button', { name: 'Weitere Aktionen', exact: true });
    const path = main.getByRole('link', { name: 'Aufträge', exact: true });
    await expect(path).toHaveAttribute('href', '/auftraege');
    for (const width of [320, 375, 768, 1280, 1920]) {
      const [pending, ready] = await Promise.all([officeHeader(loading, width), officeHeader(page, width)]);
      expect(frameBreaches(pending, ready), 'loading at ' + width).toEqual([]);
      const { title, tools, next } = ready.parts;
      if (width === 768) {
        expect(title.width).toBe(next.width);
        expect(title.y).toBeGreaterThan(tools.y + tools.height);
      } else if (width >= 1280) {
        expect(title.y).toBe(tools.y);
        expect(title.x + title.width).toBeLessThan(tools.x);
      }
      await expect(
        main.getByRole('heading', { name: 'Heizkörper entlüften', exact: true }).getByRole('button'),
      ).toHaveCount(0);
      await path.focus();
      for (const name of ['Rechnung erstellen', 'Bearbeiten']) {
        const button = main.getByRole('button', { name, exact: true });
        if (width < 768) await expect(button).toBeHidden();
        else {
          await page.keyboard.press('Tab');
          await expect(button).toBeFocused();
        }
      }
      await page.keyboard.press('Tab');
      await expect(menu).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Auftrag löschen', exact: true })).toBeVisible();
      for (const name of ['Rechnung erstellen', 'Bearbeiten']) {
        await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible({ visible: width < 768 });
      }
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
    }
  });

  test(`long office job details expand without moving the next step on arrival in ${theme}`, async ({
    page,
    context,
  }) => {
    const loading = await context.newPage();
    await Promise.all([openRecord(page, 'ready'), openRecord(loading, 'loading')]);
    await Promise.all([switchScheme(page, theme), switchScheme(loading, theme)]);
    // Stress the three labels in the shared fixture without changing its job or the actions it allows.
    await page.addStyleTag({
      content:
        '.record-summary span.wrap-anywhere::after { content: " Hausverwaltung Wohnungsbaugesellschaft Westend und Partner mit Zweigstelle in Berlin"; }',
    });
    const details = page
      .getByRole('main')
      .locator('.record-summary')
      .getByRole('button', { expanded: false });
    for (const width of [320, 375, 768, 1280, 1920]) {
      const pending = await officeHeader(loading, width);
      await officeHeader(page, width);
      if (width === 320 || width === 768) await expect(details).toHaveCount(3);
      expect(frameBreaches(pending, await officeHeader(page, width)), 'long labels at ' + width).toEqual([]);
    }
    await officeHeader(page, 768);
    await expect(details).toHaveCount(3);
    const customer = page.getByRole('button', { name: /^Familie Beispiel/ });
    await customer.press('Enter');
    await expect(customer).toHaveAttribute('aria-expanded', 'true');
    await customer.press('Space');
    await expect(customer).toHaveAttribute('aria-expanded', 'false');
  });
}

test('one live state heads the office record and the visit keeps the dated board link', async ({ page }) => {
  await openRecord(page, 'ready');
  const main = page.getByRole('main');
  await expect(main.getByText('Nicht begonnen', { exact: true })).toHaveCount(1);
  await expect(main.getByRole('heading', { name: 'Verlauf', exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Zur Plantafel', exact: true })).toHaveAttribute(
    'href',
    '/kalender?date=2027-01-15',
  );
  await expect(main.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Rechnung erstellen', exact: true })).toBeVisible();
  await expect(main.getByText('Startbereit', { exact: true })).toHaveCount(0);
  await expect(main.getByText('Nicht bewertet', { exact: true })).toHaveCount(2);
  await page.setViewportSize({ width: 375, height: 844 });
  await expect(main.getByRole('button', { name: 'Rechnung erstellen', exact: true })).toHaveCount(0);
  await main.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Rechnung erstellen', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Bearbeiten', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Auftrag löschen', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = true;
  });
  await nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ausführung starten', exact: true });
  await dialog.getByRole('button', { name: 'Änderung speichern', exact: true }).click();
  const stale = main.locator('[data-stale] [data-job-state]');
  await expect(stale).toHaveText(/In Ausführung/);
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = false;
  });
  await main.getByTestId('work-lifecycle-card').getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(stale).toHaveCount(0);
  await expect(main.locator('[data-job-state]').getByText('In Ausführung', { exact: true })).toBeVisible();
  await expect(main.getByText('Nicht begonnen', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(1);
});

function routeRead(page: Page, failed: boolean) {
  return page.evaluate(
    ({ event, failed }) => {
      window.uiContractJobReadFailed = failed;
      window.dispatchEvent(new Event(event));
    },
    { event: ROUTE_REFRESH_EVENT, failed },
  );
}

test('recovery seeds the first live read, including stale controls on failure', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractJobReadFailed = true;
  });
  await openRecord(page, 'ready');
  const main = page.getByRole('main');
  await expect(main.getByText('Arbeitsstand nicht verfügbar')).toBeVisible();
  await routeRead(page, false);
  await expect(main.locator('[data-job-state]')).toBeVisible();
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = true;
    window.calendarContract.emit('jobs');
  });
  await expect(main.locator('[data-stale] [data-job-state]')).toBeVisible();
  await expect(main.getByTestId('work-lifecycle-card').locator('[inert]')).toBeVisible();
});

test('a failed route read keeps the record and cancellation draft mounted', async ({ page }) => {
  await openRecord(page, 'ready');
  const facts = await page.getByRole('heading', { name: 'Details', exact: true }).elementHandle();
  await page.getByTestId('work-lifecycle-card').getByRole('button', { name: 'Stornieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stornieren' });
  const reason = dialog.getByRole('textbox', { name: 'Grund' });
  await reason.fill('Falscher Auftrag');
  await routeRead(page, true);
  const save = dialog.getByRole('button', { name: 'Änderung speichern' });
  await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(reason).toHaveValue('Falscher Auftrag');
  expect(await facts.evaluate((node) => node.isConnected)).toBe(true);
  await routeRead(page, false);
  await expect(save).toBeEnabled();
  await expect(reason).toHaveValue('Falscher Auftrag');
  expect(await facts.evaluate((node) => node.isConnected)).toBe(true);
});

test('legacy completion stays distinct from a recorded handover state', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractJobRecord = 'ready';
    window.uiContractLifecycleSeed = { executionState: 'execution_complete', isLegacy: true };
  });
  await openContractFixture(page, 'edit-job');
  await expect(page.getByRole('main').locator('[data-job-state]')).toContainText('Fertig · Altbestand');
});
