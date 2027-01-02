import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

test('a refused save of a step names the values the dialog opened with and keeps the typed ones', async ({
  page,
}) => {
  await openContractFixture(page, 'work-step-details', { heading: 'Schrittdetails bearbeiten' });
  const dialog = page.getByRole('dialog', { name: 'Schrittdetails bearbeiten' });
  const notes = dialog.getByRole('textbox', { name: 'Hinweise' });
  await notes.fill('Ventil vorher entlüften');
  await page.evaluate(() => window.uiContractRefreshStep());
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateInstructionItemDetails');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    notes: 'Ventil vorher entlüften',
    shown: {
      itemKind: 'checklist',
      requirementState: 'required',
      groupLabel: null,
      notes: 'Ventil langsam öffnen',
      evidence: [
        { id: 'evidence-1', description: 'Foto vom Ventil', documentCategory: 'photo' },
        { id: 'evidence-2', description: 'Druckprotokoll', documentCategory: 'report' },
      ],
      predecessorItemIds: ['item-2'],
    },
  });
  await answerHeldWrite(page, 'instruction_item_details_stale');
  await expect(
    dialog.getByText(
      'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu und trag deine Änderung noch einmal ein.',
    ),
  ).toBeVisible();
  await expect(notes).toHaveValue('Ventil vorher entlüften');
});

test('a piece of evidence replaced in one save shares no place with another, and a lost access is named', async ({
  page,
}) => {
  await openContractFixture(page, 'work-step-details', { heading: 'Schrittdetails bearbeiten' });
  const dialog = page.getByRole('dialog', { name: 'Schrittdetails bearbeiten' });
  const evidenceRow = (description: string) => dialog.locator(`div:has(> input[value="${description}"])`);
  await evidenceRow('Foto vom Ventil').getByRole('button', { name: 'Nachweis entfernen' }).click();
  await dialog.getByRole('button', { name: 'Nachweis ergänzen' }).click();
  await evidenceRow('').getByRole('textbox', { name: 'Nachweisbeschreibung' }).fill('Foto vom Raum');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'updateInstructionItemDetails');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    evidence: [
      { id: 'evidence-2', description: 'Druckprotokoll', documentCategory: 'report', sortOrder: 1 },
      { description: 'Foto vom Raum', documentCategory: 'photo', sortOrder: 2 },
    ],
  });
  await answerHeldWrite(page, 'not_authorized');
  await expect(dialog.getByText('Du hast keine Berechtigung für diese Aktion.')).toBeVisible();
  await expect(evidenceRow('Foto vom Raum')).toBeVisible();
});

test('the details say why a step stays once somebody ticked it, beside the typed values', async ({
  page,
}) => {
  await openContractFixture(page, 'work-step-details', { heading: 'Schrittdetails bearbeiten' });
  const dialog = page.getByRole('dialog', { name: 'Schrittdetails bearbeiten' });
  const reason = dialog.getByText(
    'Der Schritt kann nicht gelöscht werden, damit klar bleibt, wer ihn wann abgehakt hat.',
  );
  const notes = dialog.getByRole('textbox', { name: 'Hinweise' });
  await notes.fill('Ventil vorher entlüften');
  await expect(reason).toHaveCount(0);
  // The tick was taken back: the step is open again, but not without history.
  await page.evaluate(() => window.uiContractRefreshStep({ isCompleted: false, completionVersion: 2 }));
  await expect(reason).toBeVisible();
  await expect(notes).toHaveValue('Ventil vorher entlüften');
});
