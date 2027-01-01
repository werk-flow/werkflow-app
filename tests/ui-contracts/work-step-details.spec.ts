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
      evidence: [{ id: 'evidence-1', description: 'Foto vom Ventil', documentCategory: 'photo' }],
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
