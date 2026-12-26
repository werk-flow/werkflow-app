import { expect, test, type Page } from '@playwright/test';
import { WORK_DEPENDENCY_EFFECT_LABELS } from '@/lib/work-lifecycle/types';
import { openContractFixture } from './open-fixture';

// werk-flow/werkflow-planning#1347: the choices of „Voraussetzung hinzufügen“ belong to the open
// dialog. The card and its live events never read them.
test.beforeEach(async ({ page }) => openContractFixture(page, 'lifecycle'));

const predecessorReads = (page: Page): Promise<string[]> =>
  page.evaluate(() => window.uiContractLifecycle.predecessorReads);
const snapshotReads = (page: Page): Promise<number> =>
  page.evaluate(
    () => window.uiContractServices.navigation.filter((entry) => entry === 'read-work-lifecycle').length,
  );
const emitJobChange = (page: Page): Promise<void> =>
  page.evaluate(() => window.calendarContract.emit('jobs'));
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Voraussetzung hinzufügen', exact: true });
const predecessorOf = (page: Page) =>
  dialogOf(page).getByRole('combobox', { name: 'Voraussetzung', exact: true });
const openDialog = (page: Page): Promise<void> =>
  page
    .getByTestId('work-lifecycle-card')
    .getByRole('button', { name: 'Voraussetzung hinzufügen', exact: true })
    .click();

async function choose(page: Page, field: string, option: string): Promise<void> {
  await dialogOf(page).getByRole('combobox', { name: field, exact: true }).click();
  await page.getByRole('option', { name: option }).click();
}

test('the choices load with the open dialog, which keeps what was picked while they arrive', async ({
  page,
}) => {
  await emitJobChange(page);
  await expect.poll(() => snapshotReads(page)).toBe(1);
  expect(await predecessorReads(page), 'the closed dialog reads no choices').toEqual([]);

  const release = await page.evaluateHandle(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    window.uiContractLifecycle.predecessorsHeld = promise;
    return resolve;
  });
  await openDialog(page);
  const loading = dialogOf(page).getByRole('status').filter({ hasText: 'Auswahl wird geladen…' });
  await expect(loading).toBeVisible();
  await choose(page, 'Auswirkung', WORK_DEPENDENCY_EFFECT_LABELS.warning);
  await release.evaluate((resolve) => resolve());

  await expect(predecessorOf(page)).toHaveText('Voraussetzung auswählen');
  await expect(dialogOf(page).getByRole('combobox', { name: 'Auswirkung', exact: true })).toHaveText(
    WORK_DEPENDENCY_EFFECT_LABELS.warning,
  );
  expect(await predecessorReads(page)).toEqual(['job:']);
});

test('a live change under the open dialog waits for it, leaves the pick alone and reads no choices', async ({
  page,
}) => {
  await openDialog(page);
  await expect(predecessorOf(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(
    dialogOf(page).getByRole('combobox', { name: 'Art', exact: true }),
    'the arriving choices leave the focus at the start of the dialog',
  ).toBeFocused();
  await choose(page, 'Voraussetzung', 'AUF-2026-2 · Bad sanieren');
  await emitJobChange(page);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-live-read-held')))
    .toBe(true);
  await expect(predecessorOf(page)).toHaveText('AUF-2026-2 · Bad sanieren');
  expect(await predecessorReads(page)).toEqual(['job:']);
  await dialogOf(page).getByRole('button', { name: 'Abbrechen' }).click();
  await expect.poll(() => snapshotReads(page)).toBe(1);
  expect(await predecessorReads(page)).toEqual(['job:']);
});

test('a failed read of the choices says so and loads them on retry', async ({ page }) => {
  await page.evaluate(() => {
    window.uiContractLifecycle.failPredecessors = true;
  });
  await openDialog(page);
  await expect(dialogOf(page).getByRole('alert')).toContainText('Die Auswahl konnte nicht geladen werden');
  await expect(predecessorOf(page)).toHaveCount(0);
  await dialogOf(page).getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(dialogOf(page).getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();
  await page.evaluate(() => {
    window.uiContractLifecycle.failPredecessors = false;
  });
  await dialogOf(page).getByRole('button', { name: 'Erneut versuchen' }).click();
  await choose(page, 'Voraussetzung', 'AUF-2026-1 · Heizung warten');
  await expect(predecessorOf(page)).toHaveText('AUF-2026-1 · Heizung warten');
});

test('each kind reads its own choices, and a searched pick keeps its name when the list opens again', async ({
  page,
}) => {
  await openDialog(page);
  await predecessorOf(page).click();
  await page.getByRole('textbox', { name: 'Voraussetzung suchen…' }).fill('Lüftung');
  await page.getByRole('option', { name: 'AUF-2026-90 · Lüftung einbauen' }).click();
  await predecessorOf(page).click();
  await expect(page.getByRole('option', { name: 'AUF-2026-1 · Heizung warten' })).toBeVisible();
  await expect(predecessorOf(page)).toHaveText('AUF-2026-90 · Lüftung einbauen');
  await page.getByRole('textbox', { name: 'Voraussetzung suchen…' }).fill('x');
  await expect(page.getByRole('listbox').getByText('Keine passende Voraussetzung')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(predecessorOf(page)).toHaveText('AUF-2026-90 · Lüftung einbauen');

  await choose(page, 'Art', 'Projekt');
  await expect(predecessorOf(page)).toHaveText('Voraussetzung auswählen');
  await choose(page, 'Voraussetzung', 'PRJ-2026-1 · Neubau Süd');
  await choose(page, 'Art', 'Deklarierte Voraussetzung');
  await choose(page, 'Voraussetzung', 'Lieferung');
  expect(await predecessorReads(page)).toEqual(['job:', 'job:Lüftung', 'project:']);
});
