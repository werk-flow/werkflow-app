import { CHANGED_MEANWHILE, JOB_IS_PARKED } from '@werkflow/copy/action-messages';
import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { visibleText, typeIntoDatePicker } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

const PHONE = { width: 375, height: 812 };

async function openEdit(page: Page) {
  await page.setViewportSize(PHONE);
  await openContractFixture(page, 'edit-job', { stylesheet: true });
  const trigger = page.getByRole('button', { name: 'Weitere Aktionen' });
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  return { trigger, dialog: page.getByRole('dialog', { name: 'Auftrag bearbeiten' }) };
}

// On a phone „Bearbeiten“ stands in the job page's actions menu. It opens the edit dialog on the
// title. The menu's focus return to its trigger pulled focus out of the
// dialog, whose trap took it back with the field's whole value selected: one
// stray keystroke replaced the Auftragsnummer, and then the title.

test('the job edit dialog opens on the title and leaves the Auftragsnummer unselected', async ({ page }) => {
  const { trigger, dialog } = await openEdit(page);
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

  await discardDialogEdits(page);
  await expect(dialog).toHaveCount(0);
  await expect(trigger, 'closing the dialog returns focus to the menu that opened it').toBeFocused();
});

test('a title edit sends only the title with the one the dialog opened with, and a refusal keeps the entered text', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  const { dialog } = await openEdit(page);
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

  // Somebody parked the job meanwhile, and a parked job takes no date.
  await typeIntoDatePicker(dialog, 'Geplantes Datum', '20112037');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-job', 'update-job');
  expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
    input: { plannedDate: '2037-11-20', expected: { plannedDate: null } },
  });
  await answerHeldWrite(page, 'planning_job_parked');
  await expect(dialog.getByText(JOB_IS_PARKED)).toBeVisible();
});

test('a save without changes closes the dialog and hands the page no job to wait for', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  const { dialog } = await openEdit(page);
  await expect(dialog.getByText('Wird geladen…', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-job');
  await answerHeldWrite(page, 'no_changes');
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, 'Auftrag gespeichert.')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractJobsHandedOver)).toBeUndefined();
});

test('an emptied Projektnummer is asked for at its field and sends nothing', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfficeProject = { failed: [] };
  });
  await openContractFixture(page, 'office-project-page');
  await page.getByRole('main').getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Projekt bearbeiten' });
  const number = dialog.getByLabel('Projektnummer');
  await expect(number).not.toHaveValue('');
  await dialog.getByLabel('Titel').fill('North');
  await number.fill(' ');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();

  await expect(number).toHaveAccessibleDescription('Bitte gib eine Projektnummer ein.');
  await expect(number).toBeFocused();
  await expect(dialog.getByLabel('Titel')).toHaveValue('North');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await number.fill('PRJ-2027-9');
  await expect(number).toHaveAccessibleDescription('');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'update-project');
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

/** The editor of one of the project page's facts, just opened. */
async function openProjectFact(page: Page, label: string) {
  await page.addInitScript(() => {
    window.uiContractOfficeProject = { failed: [] };
  });
  await openContractFixture(page, 'office-project-page');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: `${label} bearbeiten`, exact: true }).click();
  const field = main.getByRole('group', { name: label, exact: true });
  return { field, save: field.getByRole('button', { name: 'Speichern', exact: true }) };
}

const lastWrite = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input);

test('a title edited on the project page keeps its opening value after a colleague’s rename, and a refusal keeps the entered text', async ({
  page,
}) => {
  const { field, save } = await openProjectFact(page, 'Titel');
  const input = field.getByRole('textbox');
  await input.fill('North');
  await page.evaluate((event) => {
    window.uiContractOfficeProject = { failed: [], renamed: true };
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(page.getByRole('heading', { name: 'Heizzentrale West', level: 1 })).toBeVisible();

  await save.click();
  await expectHeldWrite(page, 'update-project');
  expect(await lastWrite(page)).toEqual({
    projectId: 'project',
    input: { name: 'North', expected: { name: 'Heizzentrale Nord' } },
  });
  await answerHeldWrite(page, 'project_changed');
  await expect(field.getByText(CHANGED_MEANWHILE)).toBeVisible();
  await expect(input).toHaveValue('North');

  await save.click();
  await expectHeldWrite(page, 'update-project', 'update-project');
  await answerHeldWrite(page, 'update_failed');
  await expect(field.getByText('Die Änderung konnte nicht gespeichert werden.')).toBeVisible();
  await expect(input).toHaveValue('North');
});

test('a description added on the project page names the stored empty one', async ({ page }) => {
  const { field, save } = await openProjectFact(page, 'Beschreibung');
  await field.getByRole('textbox').fill('Zugang über den Hof');
  await save.click();
  await expectHeldWrite(page, 'update-project');
  expect(await lastWrite(page)).toEqual({
    projectId: 'project',
    input: { description: 'Zugang über den Hof', expected: { description: null } },
  });
  await answerHeldWrite(page, 'project_changed');
  await expect(field.getByText(CHANGED_MEANWHILE)).toBeVisible();
});

for (const { label, edit } of [
  { label: 'Geplanter Beginn', edit: { plannedStartDate: '', expected: { plannedStartDate: '2027-01-15' } } },
  { label: 'Geplantes Ende', edit: { plannedEndDate: '', expected: { plannedEndDate: '2027-02-22' } } },
])
  test(`„${label}“ cleared on the project page names the stored date`, async ({ page }) => {
    const { field, save } = await openProjectFact(page, label);
    await field.getByRole('button', { name: 'Leeren', exact: true }).click();
    await save.click();
    await expectHeldWrite(page, 'update-project');
    expect(await lastWrite(page)).toEqual({ projectId: 'project', input: edit });
    await answerHeldWrite(page, 'project_changed');
    await expect(field.getByText(CHANGED_MEANWHILE)).toBeVisible();
  });
