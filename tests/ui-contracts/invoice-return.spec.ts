import { discardDialogEdits } from './dialog-actions';
import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Zurückgeben“ (docs/features/commercial-and-finance.md): the first return is saved and its answer lost. The
// Admin changes the note and presses again, and the server refuses it.
test('a return repeated with another note keeps it, says why, and shows the first note once closed', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-return');
  const main = page.getByRole('main');
  const trigger = main.getByRole('button', { name: 'Zurückgeben', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Rechnung zurückgeben?' });
  const note = dialog.getByRole('textbox', { name: 'Hinweis fürs Büro' });
  const submit = dialog.getByRole('button', { name: 'Zurückgeben', exact: true });
  await note.fill('Leistungszeitraum prüfen');
  await submit.click();
  await expectHeldWrite(page, 'returnInvoiceToDraft');
  await answerHeldWrite(page, 'answer_lost');
  await expect(dialog.getByRole('alert')).toBeVisible();

  await note.fill('Menge prüfen');
  await submit.click();
  await expectHeldWrite(page, 'returnInvoiceToDraft', 'returnInvoiceToDraft');
  const [first, second] = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
  expect(first).toMatchObject({ note: 'Leistungszeitraum prüfen', attemptKey: expect.any(String) });
  expect(second).toEqual({ ...Object(first), note: 'Menge prüfen' });
  await answerHeldWrite(page, 'attempt_changed');
  await expect(dialog.getByRole('alert')).toContainText('Ein früherer Versuch hat andere Werte gespeichert.');
  await expect(note).toHaveValue('Menge prüfen');

  await discardDialogEdits(page);
  await expect(dialog).toHaveCount(0);
  await expect(main).toContainText('Zurückgegeben von Erika Musterfrau. Leistungszeitraum prüfen');
  await expect(trigger).toHaveCount(0);
});
