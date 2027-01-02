import { expect, test, type Page } from '@playwright/test';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { composeReadiness } from '@/lib/dispatch/readiness';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { appFonts } from './app-fonts';
import { nextStepPanel, openContractFixture } from './open-fixture';

async function openRecord(page: Page, state: NonNullable<Window['uiContractJobRecord']>) {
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

test('the project job holds its header, next action, readiness and visit in place as it loads', async ({
  page,
  context,
}) => {
  const ready = await context.newPage();
  await ready.clock.setFixedTime(new Date('2026-12-29T10:00:00Z'));
  await Promise.all([openRecord(page, 'project-loading'), openRecord(ready, 'project')]);
  const visits = ready.getByRole('region', { name: 'Einsätze', exact: true });
  await expect(visits.getByText('08:30', { exact: true })).toBeVisible();
  await expect(visits.getByText('Mehrere Termine', { exact: true })).toBeVisible();
  for (const width of [375, 768, 1280, 1920]) {
    const size = { width, height: 900 };
    await page.setViewportSize(size);
    await ready.setViewportSize(size);
    const loading = await layout(page);
    const loaded = await layout(ready);
    // Seen from 2026 the date needs its year, on the phone's narrow column too.
    await expect(visits.getByText(/15\.01\.2027$/).filter({ visible: true })).toHaveCount(1);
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

test('the project job keeps the next step below the title beside the tablet sidebar', async ({
  page,
  context,
}) => {
  const ready = await context.newPage();
  await ready.addInitScript(() => {
    window.uiContractVisit = { plannedDate: '2027-01-15', scheduledVisitCount: 1 };
  });
  await Promise.all([openRecord(page, 'project-loading'), openRecord(ready, 'project')]);
  const [loading, loaded] = await Promise.all([officeHeader(page, 768), officeHeader(ready, 768)]);
  expect(frameBreaches(loading, loaded)).toEqual([]);
  const { title, tools } = loaded.parts;
  expect(title.y).toBeGreaterThan(tools.y + tools.height);
});

test('office job actions keep keyboard order and return focus', async ({ page }) => {
  await openRecord(page, 'ready');
  const main = page.getByRole('main');
  const menu = main.getByRole('button', { name: 'Weitere Aktionen', exact: true });
  const path = main.getByRole('link', { name: 'Aufträge', exact: true });
  await expect(path).toHaveAttribute('href', '/auftraege');
  for (const width of [375, 768]) {
    await officeHeader(page, width);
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

test('long office job details leave the next step in place on arrival', async ({ page, context }) => {
  const loading = await context.newPage();
  await Promise.all([openRecord(page, 'ready'), openRecord(loading, 'loading')]);
  // Stress the three labels in the shared fixture without changing its job or the actions it allows.
  await page.addStyleTag({
    content:
      '.record-summary span.wrap-anywhere::after { content: " Hausverwaltung Wohnungsbaugesellschaft Westend und Partner mit Zweigstelle in Berlin"; }',
  });
  const details = page.getByRole('main').locator('.record-summary').getByRole('button', { expanded: false });
  for (const width of [375, 768, 1280, 1920]) {
    const pending = await officeHeader(loading, width);
    await officeHeader(page, width);
    if (width === 768) await expect(details).toHaveCount(3);
    expect(frameBreaches(pending, await officeHeader(page, width)), 'long labels at ' + width).toEqual([]);
  }
  await officeHeader(page, 768);
  const customer = page.getByRole('button', { name: /^Familie Beispiel/ });
  await customer.focus();
  await page.keyboard.press('Enter');
  await expect(customer).toHaveAttribute('aria-expanded', 'true');
  await customer.press('Space');
  await expect(customer).toHaveAttribute('aria-expanded', 'false');
});

test('one live state heads the office record and the visit keeps the dated board link', async ({ page }) => {
  await openRecord(page, 'ready');
  const main = page.getByRole('main');
  const visits = main.getByRole('region', { name: 'Einsätze', exact: true });
  await expect(visits.getByText('Geplanter Termin', { exact: true })).toBeVisible();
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

test('the project job links to its parent, names its lead read-only and sends multiple visits to the board', async ({
  page,
}) => {
  await openRecord(page, 'project');
  const main = page.getByRole('main');
  const href = '/auftraege/projekt/PRO-2026-007';
  await expect(main.getByRole('link', { name: 'PRO-2026-007', exact: true })).toHaveAttribute('href', href);
  await expect(main.getByRole('link', { name: 'Zur Plantafel', exact: true })).toHaveAttribute(
    'href',
    '/kalender?date=2027-01-15',
  );
  await page.setViewportSize({ width: 375, height: 844 });
  await expect(main.getByRole('link', { name: 'Heizzentrale Nord', exact: true })).toHaveAttribute(
    'href',
    href,
  );
  await expect(main.getByText('PRO-2026-007', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(main.getByText('Alex Beispiel', { exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: /Projektleitung/ })).toHaveCount(0);
});

test('a project lead failure offers a retry beside the working parent link', async ({ page }) => {
  await openRecord(page, 'project-failed');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Heizzentrale Nord', exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
});

test('a project job refreshes when the lead changes or either source of the name changes', async ({
  page,
}) => {
  await openRecord(page, 'project');
  await expect(
    page
      .getByRole('region', { name: 'Projektleitung', exact: true })
      .getByText('Alex Beispiel', { exact: true }),
  ).toBeVisible();
  const refreshes = () =>
    page.evaluate(() => window.uiContractServices.navigation.filter((n) => n === 'refresh').length);
  for (const table of ['profile_signals', 'employee_records', 'work_leads'] as const) {
    const before = await refreshes();
    await page.evaluate((source) => window.calendarContract.emit(source), table);
    await expect.poll(refreshes, { message: table }).toBe(before + 1);
  }
});

test('a failed refresh retains the last project lead until a new read succeeds', async ({ page }) => {
  await openRecord(page, 'project');
  const main = page.getByRole('main');
  const lead = main.getByText('Alex Beispiel', { exact: true });
  await expect(lead).toBeVisible();
  await routeRead(page, true);
  const stale = main.locator('[data-stale]').filter({ hasText: 'Alex Beispiel' });
  await expect(stale.locator('[inert]')).toContainText('Alex Beispiel');
  await expect(stale.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  await routeRead(page, false);
  await expect(stale).toHaveCount(0);
  await expect(lead).toBeVisible();
});

test('a past visit still counts as planned but neither check claims another visit', async ({ page }) => {
  const { dimensions, unplannedReason } = composeReadiness({
    planning: { state: 'no_visit' },
    site: { known: false, reason: 'missing' },
    travelNotes: [],
    material: { state: 'no_demand' },
  });
  await page.clock.setFixedTime(new Date('2027-01-16T10:00:00Z'));
  await page.addInitScript(
    (readiness) => {
      window.uiContractJobRecord = 'ready';
      window.uiContractVisit = { plannedDate: '2027-01-15', scheduledVisitCount: 1 };
      window.uiContractLifecycleSeed = { executionState: 'handed_over', isPlanned: true, readiness };
    },
    { dimensions, unplannedReason, snapshot: [] },
  );
  await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
  await expect(page.getByRole('main').getByText('Geplant', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Einsatzbereitschaft', exact: true })
      .getByText('Kein weiterer Termin geplant.'),
  ).toHaveCount(2);
});
