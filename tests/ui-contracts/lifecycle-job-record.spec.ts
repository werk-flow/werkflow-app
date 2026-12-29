import { expect, test, type Page } from '@playwright/test';
import { composeReadiness } from '@/lib/dispatch/readiness';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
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
      if (
        key === 'main' &&
        window.uiContractJobRecord?.startsWith('office-project') &&
        node.querySelector('[data-slot="list-row"]')
      ) {
        boxes[key] = [x, y, width];
        boxes.progress = [
          ...Array.from(node.children)
            .slice(1)
            .map((child) => child.getBoundingClientRect().y),
        ];
      }
    }
    return boxes;
  });
}

for (const [project, placeholder] of [
  ['ready', 'loading'],
  ['project', 'project-loading'],
  ['office-project', 'office-project-loading'],
] as const)
  test(`the ${project} office record holds its header, next action and work in place as it loads`, async ({
    page,
    context,
  }) => {
    const ready = await context.newPage();
    await openRecord(page, placeholder);
    await openRecord(ready, project);
    for (const width of [320, 375, 768, 1280, 1920]) {
      const size = { width, height: 900 };
      await page.setViewportSize(size);
      await ready.setViewportSize(size);
      const loading = await layout(page);
      const loaded = await layout(ready);
      for (const [name, box] of Object.entries(loaded)) {
        for (const [i, n] of box.entries()) {
          expect(Math.abs(n - (loading[name]?.[i] ?? NaN)), name + ' at ' + width).toBeLessThanOrEqual(8);
        }
      }
    }
  });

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

test('the project job links to its parent, names its lead read-only and sends multiple visits to the board', async ({
  page,
}) => {
  await openRecord(page, 'project');
  const main = page.getByRole('main');
  const href = '/auftraege/projekt/PRO-2026-007';
  await expect(main.getByRole('link', { name: 'PRO-2026-007', exact: true })).toHaveAttribute('href', href);
  await expect(main.getByRole('link', { name: 'Zur Plantafel', exact: true })).toHaveAttribute(
    'href',
    '/kalender',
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

test('the project next step updates when another session completes the last job', async ({ page }) => {
  await openRecord(page, 'office-project');
  const next = nextStepPanel(page);
  await expect(next).toContainText('Arbeit fortführen oder Ausführung abschließen');
  await page.evaluate(() => {
    window.uiContractLifecycle.snapshot = {
      ...window.uiContractLifecycle.snapshot,
      targetType: 'project',
      targetId: 'project',
      isLegacy: true,
      readiness: null,
      executionState: 'execution_complete',
    };
    window.calendarContract.emit('jobs');
  });
  await expect(next).toContainText('Nächster Schritt: Ausführung abgeschlossen');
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

for (const record of [false, true]) {
  const label = record ? 'Hinzufügen' : 'Voraussetzung hinzufügen';
  test(`the prerequisite hint names its visible button “${label}”`, async ({ page }) => {
    if (record) await openRecord(page, 'project');
    else await openContractFixture(page, 'lifecycle');
    const main = page.getByRole('main');
    await expect(main.getByRole('button', { name: 'Voraussetzung hinzufügen', exact: true })).toHaveText(
      label,
    );
    await expect(main.getByText('Diese Arbeit wartet auf keine andere.')).toContainText(`„${label}“`);
  });
}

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
