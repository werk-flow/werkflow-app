import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The office deletes an employee's block: the confirmation stays open with its
// action busy until the answer, then both layers close, the banner confirms the
// deletion and the calendar reads again once.
test('a deletion closes the dialog with its banner once the server has confirmed it', async ({ page }) => {
  await openContractFixture(page, 'entry-details');
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Arbeitsblock löschen?', exact: true });
  const confirm = confirmation.getByRole('button', { name: 'Löschen', exact: true });
  await confirm.click();
  await expectHeldWrite(page, 'delete-entry-block');
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirmation.getByRole('button', { name: 'Abbrechen', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, null);
  await expect(confirmation).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Arbeitsblock wurde gelöscht.');
  await expect(page.getByLabel('Kalender neu gelesen', { exact: true })).toHaveText('1');
});

test('a refused deletion names the reason in the confirmation and says that nothing changed', async ({
  page,
}) => {
  await openContractFixture(page, 'entry-details');
  await page.getByRole('button', { name: 'Eintrag öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag Details', exact: true });
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Arbeitsblock löschen?', exact: true });
  await confirmation.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expectHeldWrite(page, 'delete-entry-block');
  await answerHeldWrite(page, 'invalid_input');
  await expect(confirmation.getByRole('alert')).toHaveText(
    'Diese Änderung ist so nicht möglich. Öffne den Eintrag und prüfe Datum, Uhrzeit und Dauer. Es wurde nichts geändert.',
  );
  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toBeVisible();
});
