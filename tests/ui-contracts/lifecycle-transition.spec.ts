import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { WORK_EXECUTION_LABELS, workTransitionActionLabel } from '@/lib/work-lifecycle/types';
import { textInDom } from '../golden/support/steps/shared';
import { loadContractBundle } from './open-fixture';

// The status change closes its dialog with the click and shows the new state
// at once. A refusal restores the previous state and names the rule in the
// banner, because no dialog is left to carry it.
test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  const fixtureUrl = 'http://localhost/ui-contracts';
  await page.route(fixtureUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(fixtureUrl);
  await page.evaluate(() => {
    window.uiContractFixture = 'lifecycle';
  });
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Komponentenverträge' })).toBeVisible();
});

test('a refused status change closes the dialog, restores the previous state and reports the rule', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.uiContractLifecycle.rejectTransition = true;
  });
  const section = page.getByRole('region', {
    name: 'Arbeitsstand und Auftragsdetails',
  });
  const start = section.getByRole('button', {
    name: workTransitionActionLabel('not_started', 'in_progress'),
    exact: true,
  });
  await start.click();
  const dialog = page.getByRole('dialog', {
    name: workTransitionActionLabel('not_started', 'in_progress'),
    exact: true,
  });
  await dialog.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('keine Berechtigung');
  await expect(start).toBeEnabled();
  await expect(
    section.getByRole('button', {
      name: workTransitionActionLabel('in_progress', 'execution_complete'),
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(section.getByRole('status', { name: 'Auftragsstatus' })).toHaveText(
    WORK_EXECUTION_LABELS.not_started,
  );
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
});

/** Starts the read an event asks for; the returned release lets it answer with the state of that moment. */
async function holdEventRead(page: Page): Promise<() => Promise<void>> {
  const reads = await snapshotReads(page);
  const release = await holdSnapshotReads(page);
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  await expect.poll(() => snapshotReads(page)).toBe(reads + 1);
  return release;
}

async function holdSnapshotReads(page: Page): Promise<() => Promise<void>> {
  const release = await page.evaluateHandle(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    window.uiContractLifecycle.readsHeld = promise;
    return resolve;
  });
  return () => release.evaluate((resolve) => resolve());
}

const snapshotReads = (page: Page): Promise<number> =>
  page.evaluate(
    () => window.uiContractServices.navigation.filter((entry) => entry === 'read-work-lifecycle').length,
  );

/** Another session's transition: the server holds it, this page has not heard of it. */
const changeElsewhere = (page: Page, executionState: 'in_progress' | 'execution_complete'): Promise<void> =>
  page.evaluate((state) => {
    const { snapshot } = window.uiContractLifecycle;
    window.uiContractLifecycle.snapshot = {
      ...snapshot,
      executionState: state,
      executionVersion: snapshot.executionVersion + 1,
    };
  }, executionState);

const lifecycleButton = (page: Page, ...step: Parameters<typeof workTransitionActionLabel>) =>
  page
    .getByTestId('work-lifecycle-card')
    .getByRole('button', { name: workTransitionActionLabel(...step), exact: true });
const transitionDialog = (page: Page, ...step: Parameters<typeof workTransitionActionLabel>) =>
  page.getByRole('dialog', { name: workTransitionActionLabel(...step), exact: true });
const remoteUpdateMessage = 'Während der Eingabe hat sich der Arbeitsstand geändert.';
const remoteUpdateHint = (page: Page) => textInDom(page, remoteUpdateMessage);

test('a read that answers under an open dialog leaves the dialog alone, names a change, and shows on close', async ({
  page,
}) => {
  // The same state under the dialog is no change.
  let release = await holdEventRead(page);
  await lifecycleButton(page, 'not_started', 'in_progress').click();
  const dialog = transitionDialog(page, 'not_started', 'in_progress');
  await expect(dialog).toBeVisible();
  await release();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-live-read-pending')))
    .toBe(false);
  await expect(remoteUpdateHint(page)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  release = await holdEventRead(page);
  await lifecycleButton(page, 'not_started', 'in_progress').click();
  await expect(dialog).toBeVisible();
  await changeElsewhere(page, 'in_progress');
  await release();
  await expect(remoteUpdateHint(page)).toBeVisible();
  await expect(dialog).toBeVisible();
  // The answer was kept: closing the dialog shows it without another read.
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(lifecycleButton(page, 'in_progress', 'execution_complete')).toBeVisible();
  await expect(remoteUpdateHint(page)).toHaveCount(0);
  expect(await snapshotReads(page)).toBe(2);
});

test('a read somebody waits for shows its state under the open dialog', async ({ page }) => {
  // „Aktualisieren“ in the hint.
  let release = await holdEventRead(page);
  await lifecycleButton(page, 'not_started', 'in_progress').click();
  await changeElsewhere(page, 'in_progress');
  await release();
  const dialog = transitionDialog(page, 'not_started', 'in_progress');
  await expect(dialog.getByRole('status')).toHaveText(remoteUpdateMessage);
  await expect(remoteUpdateHint(page)).toHaveCount(1);
  await expect(page.getByText('Aktualisieren', { exact: true })).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Aktualisieren' })).toBeFocused();
  await page.keyboard.press('Enter');
  const refreshed = transitionDialog(page, 'in_progress', 'in_progress');
  await expect(refreshed).toBeVisible();
  await expect(refreshed).toBeFocused();
  expect(await snapshotReads(page)).toBe(2);
  await expect(remoteUpdateHint(page)).toHaveCount(0);
  await refreshed.getByRole('button', { name: 'Abbrechen' }).click();

  // A refused save of the held state: the dialog that stays open asks for the newer state's reason.
  release = await holdEventRead(page);
  await lifecycleButton(page, 'in_progress', 'execution_complete').click();
  const completion = transitionDialog(page, 'in_progress', 'execution_complete');
  await changeElsewhere(page, 'execution_complete');
  await release();
  await expect(remoteUpdateHint(page)).toBeVisible();
  await expect(completion.getByRole('textbox', { name: 'Grund' })).toHaveCount(0);
  await completion.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(completion.getByRole('textbox', { name: 'Grund' })).toBeVisible();
  await expect(completion).toContainText('Der Arbeitsstand wurde inzwischen geändert.');
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
});

test('refresh inside the dialog keeps the typed reason and never submits it', async ({ page }) => {
  await lifecycleButton(page, 'not_started', 'cancelled').click();
  const dialog = transitionDialog(page, 'not_started', 'cancelled');
  const reason = dialog.getByRole('textbox', { name: 'Grund' });
  await reason.fill('Termin fällt aus');
  await changeElsewhere(page, 'in_progress');
  await page.evaluate(() => window.calendarContract.emit('jobs'));
  const refresh = dialog.getByRole('button', { name: 'Aktualisieren' });
  await expect(refresh).toBeVisible();
  await expect(reason).toBeFocused();
  const release = await holdSnapshotReads(page);
  await refresh.click();
  await expect(refresh).toBeDisabled();
  const save = dialog.getByRole('button', { name: 'Änderung speichern' });
  await expect(save).toBeDisabled();
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = true;
  });
  await release();
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(reason).toHaveValue('Termin fällt aus');
  await page.evaluate(() => {
    window.uiContractLifecycle.failSnapshot = false;
  });
  await retry.click();
  await expect(save).toBeEnabled();
  await expect(remoteUpdateHint(page)).toHaveCount(0);
  await expect(reason).toHaveValue('Termin fällt aus');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(lifecycleButton(page, 'in_progress', 'execution_complete')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(0);
});

test('route metadata of a cancelled legacy job shows the work state, not the legacy status', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.uiContractLifecycle.snapshot = {
      ...window.uiContractLifecycle.snapshot,
      executionState: 'cancelled',
    };
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  const section = page.getByRole('region', { name: 'Arbeitsstand und Auftragsdetails' });
  await expect(section.getByRole('status', { name: 'Auftragsstatus' })).toHaveText(
    WORK_EXECUTION_LABELS.cancelled,
  );
});
