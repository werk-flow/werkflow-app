import { expect, test, type Page } from '@playwright/test';
import { openBlocker } from '@/lib/testing/fixtures/work-lifecycle';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { nextStepPanel, openContractFixture } from './open-fixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractJobRecord = 'office-project';
    window.uiContractLifecycleSeed = {
      targetType: 'project',
      targetId: 'project',
      isLegacy: true,
      executionState: 'in_progress',
      executionVersion: 2,
    };
  });
  await openContractFixture(page, 'edit-job', { stylesheet: true });
  await expect(button(page, 'Ausführung abschließen')).toBeVisible();
});

async function projectRoute(page: Page, cancelled: boolean, version = 2) {
  await page.evaluate(
    ({ event, cancelled, version }) => {
      const state = window.uiContractLifecycle;
      state.snapshot = {
        ...state.snapshot,
        executionState: cancelled ? 'cancelled' : 'in_progress',
        executionVersion: version,
        isPlanned: true,
      };
      window.dispatchEvent(new Event(event));
    },
    { event: ROUTE_REFRESH_EVENT, cancelled, version },
  );
  await expect(page.getByRole('main', { includeHidden: true }).locator('.record-meta')).toContainText(
    cancelled ? 'Storniert' : 'In Ausführung',
  );
}

async function expectCancelled(page: Page) {
  await expect(nextStepPanel(page)).toContainText('Stornierung prüfen');
  await expect(page.getByRole('main').locator('#arbeitsstand')).not.toContainText('Startbereit');
  for (const name of [
    'Ausführung abschließen',
    'Unterbrechen',
    'Parken',
    'Stornieren',
    'Blocker hinzufügen',
    'Voraussetzung hinzufügen',
  ])
    await expect(button(page, name)).toHaveCount(0);
  await expect(button(page, 'Wieder öffnen')).toBeEnabled();
}

test('project cancellation replaces commands before the jobs event and reopening restores them', async ({
  page,
}) => {
  await projectRoute(page, true, 3);
  await expectCancelled(page);
  await page.evaluate(() => {
    const state = window.uiContractLifecycle;
    state.snapshot = { ...state.snapshot, isPlanned: false };
    window.calendarContract.emit('jobs');
  });
  await expect(page.getByRole('main').locator('#arbeitsstand')).toContainText('Nicht geplant');
  await expectCancelled(page);
  await projectRoute(page, false, 3);
  await expect(button(page, 'Ausführung abschließen')).toBeEnabled();
  await expect(button(page, 'Blocker hinzufügen')).toBeEnabled();
  await expect(page.getByRole('main').locator('#arbeitsstand')).toContainText('Nicht geplant');
});

test('an older route cannot undo a newer live project cancellation', async ({ page }) => {
  await page.evaluate(() => {
    const state = window.uiContractLifecycle;
    state.snapshot = {
      ...state.snapshot,
      executionVersion: 4,
      executionState: 'cancelled',
      isPlanned: false,
    };
    window.calendarContract.emit('jobs');
  });
  await expectCancelled(page);
  await projectRoute(page, true, 3);
  await projectRoute(page, false, 3);
  await expectCancelled(page);
  await expect(page.getByRole('main').locator('#arbeitsstand')).toContainText('Nicht geplant');
});

test('an earlier jobs read cannot undo a same-version cancellation derived from child jobs', async ({
  page,
}) => {
  const release = await page.evaluateHandle(() => {
    const state = window.uiContractLifecycle;
    const { promise, resolve } = Promise.withResolvers<void>();
    state.readsHeld = promise;
    const previous = state.snapshot;
    window.calendarContract.emit('jobs');
    return () => {
      state.snapshot = { ...previous, isPlanned: false };
      resolve();
    };
  });
  await expect
    .poll(() => page.evaluate(() => window.uiContractServices.navigation.includes('read-work-lifecycle')))
    .toBe(true);
  await projectRoute(page, true);
  await expectCancelled(page);
  await release.evaluate((resume) => resume());
  await expect(page.getByRole('main').locator('#arbeitsstand')).toContainText('Nicht geplant');
  await expectCancelled(page);
});

test('a project cancelled under a blocker draft keeps the text and prevents submission', async ({ page }) => {
  await button(page, 'Blocker hinzufügen').click();
  const dialog = page.getByRole('dialog');
  const draft = dialog.getByRole('textbox', { name: /Nächster Schritt/ });
  await draft.fill('Lieferung prüfen');
  await projectRoute(page, true);
  await expect(dialog.locator('button[type="submit"]')).toBeDisabled();
  await expect(draft).toHaveValue('Lieferung prüfen');
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await button(page, 'Abbrechen').click();
  await expectCancelled(page);
});

test('a route cancellation keeps failed live reads stale until retry succeeds', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = true;
    window.calendarContract.emit('jobs');
  });
  const panel = page.getByRole('main').locator('#arbeitsstand');
  await expect(panel.locator('[inert]')).toBeVisible();
  await projectRoute(page, true);
  await expect(panel).toContainText('Stornierung prüfen');
  await expect(panel.locator('[inert]')).toBeVisible();
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = false;
  });
  await panel.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(panel.locator('[inert]')).toHaveCount(0);
  await expectCancelled(page);
});

test('a project cancellation leaves a separately versioned live blocker intact', async ({ page }) => {
  const blocker = {
    ...openBlocker('blocker'),
    job_id: null,
    project_id: 'project',
    details: 'Lieferung bestätigt',
    version: 7,
  };
  await page.evaluate((row) => {
    const state = window.uiContractLifecycle;
    state.snapshot = { ...state.snapshot, blockers: [row] };
    window.calendarContract.emit('work_blockers');
  }, blocker);
  const current = page.getByRole('main').getByText(blocker.details, { exact: true });
  await expect(current).toBeVisible();
  await page.evaluate((row) => {
    const state = window.uiContractLifecycle;
    state.snapshot = { ...state.snapshot, blockers: [{ ...row, version: 6, details: 'Termin offen' }] };
  }, blocker);
  await projectRoute(page, true, 3);
  await expectCancelled(page);
  await expect(current).toBeVisible();
  await expect(page.getByRole('main').getByText('Termin offen', { exact: true })).toHaveCount(0);
});

test('a held completion draft survives cancellation and submits against the reopened project version', async ({
  page,
}) => {
  await button(page, 'Ausführung abschließen').click();
  const dialog = page.getByRole('dialog');
  const draft = dialog.getByRole('textbox', { name: 'Grund' });
  const submit = dialog.getByRole('button', { name: 'Änderung speichern' });
  await draft.fill('Arbeit geprüft');
  await projectRoute(page, true, 3);
  await expect(submit).toBeDisabled();
  await expect(dialog.getByRole('alert')).toContainText('Das Projekt wurde storniert');
  await projectRoute(page, false, 4);
  await expect(draft).toHaveValue('Arbeit geprüft');
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(1);
});
