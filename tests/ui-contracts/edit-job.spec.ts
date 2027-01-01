import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import { expect, test } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// „Bearbeiten“ in the job page's actions menu opens the edit dialog on the
// title. The menu's focus return to its trigger pulled focus out of the
// dialog, whose trap took it back with the field's whole value selected: one
// stray keystroke replaced the Auftragsnummer, and then the title.

test('the job edit dialog opens on the title and leaves the Auftragsnummer unselected', async ({ page }) => {
  await openContractFixture(page, 'edit-job');
  const trigger = page.getByRole('button', { name: 'Aktionen öffnen' });
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftrag bearbeiten' });
  await expect(dialog.getByLabel('Titel')).toBeFocused();
  // The menu's close animation ends after the dialog opened; its focus return lands then.
  await expect(page.getByRole('menu', { includeHidden: true })).toHaveCount(0);
  await page.keyboard.type('!');
  await expect(dialog.getByLabel('Titel')).toHaveValue('Heizkörper entlüften!');
  await expect(dialog.getByLabel('Auftragsnummer')).toHaveValue('AUF-2026-155');
  const numberSelection = await dialog
    .getByLabel('Auftragsnummer')
    .evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
    );
  expect(numberSelection, 'the Auftragsnummer keeps no selected text a keystroke could replace').toBe('');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger, 'closing the dialog returns focus to the menu that opened it').toBeFocused();
});

test('a title edit sends only the title with the one the dialog opened with, and a refusal keeps the entered text', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  await openContractFixture(page, 'edit-job');
  await page.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftrag bearbeiten' });
  await expect(dialog.getByText('Wird geladen…', { exact: true })).toHaveCount(0);
  const title = dialog.getByLabel('Titel');
  await title.fill('Heizkörper spülen');
  // A colleague's save reaches the page behind the open dialog.
  await page.evaluate((event) => window.dispatchEvent(new Event(event)), ROUTE_REFRESH_EVENT);
  await expect(
    page.getByRole('heading', { name: 'Heizkörper tauschen', level: 1, includeHidden: true }),
  ).toBeAttached();

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-job');
  const sent = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
  expect(sent).toEqual({
    jobId: '9a000000-0000-4000-8000-000000000155',
    input: {
      title: 'Heizkörper spülen',
      expected: { title: 'Heizkörper entlüften' },
      assignmentApproval: null,
      planningApproval: null,
    },
  });
  await answerHeldWrite(page, 'job_changed');
  await expect(
    dialog.getByText(
      'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu und trag deine Änderung noch einmal ein.',
    ),
  ).toBeVisible();
  await expect(title).toHaveValue('Heizkörper spülen');
});

test('a save without changes closes the dialog and hands the page no job to wait for', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  await openContractFixture(page, 'edit-job');
  await page.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftrag bearbeiten' });
  await expect(dialog.getByText('Wird geladen…', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-job');
  await answerHeldWrite(page, 'no_changes');
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Auftrag gespeichert.')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractJobsHandedOver)).toBeUndefined();
});

test('a project name edit keeps its opening value and the entered name after a conflict', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOfficeProject = { failed: [] };
  });
  await openContractFixture(page, 'office-project-page');
  await page.getByRole('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Projekt bearbeiten' });
  const name = dialog.getByLabel('Titel');
  await expect(name).toHaveValue('Heizzentrale Nord');
  await name.fill('North');
  await page.evaluate((event) => {
    window.uiContractOfficeProject = { failed: [], renamed: true };
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(
    page.getByRole('heading', { name: 'Heizzentrale West', level: 1, includeHidden: true }),
  ).toBeAttached();

  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const edit = { projectId: 'project', input: { name: 'North', expected: { name: 'Heizzentrale Nord' } } };
  await save.click();
  await expectHeldWrite(page, 'update-project');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual(edit);
  await answerHeldWrite(page, 'project_changed');
  await expect(dialog.getByText(CHANGED_MEANWHILE)).toBeVisible();
  await expect(name).toHaveValue('North');
  await save.click();
  await expectHeldWrite(page, 'update-project', 'update-project');
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toEqual(edit);
  await answerHeldWrite(page, 'project_changed');
  await expect(dialog.getByText(CHANGED_MEANWHILE)).toBeVisible();
});
