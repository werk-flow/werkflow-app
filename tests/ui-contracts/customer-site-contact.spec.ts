import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A saved reference missing from the customer's active relations stays visible
// as deactivated and can be cleared through each form's real submit path.
for (const fixture of ['edit-job', 'offers'] as const) {
  test(`${fixture} clears saved deactivated site and contact with no active alternatives`, async ({
    page,
  }) => {
    const dialog = await openSavedRelations(page, fixture);
    const site = dialog.getByRole('combobox', { name: 'Einsatzort', exact: true });
    const contact = dialog.getByRole('combobox', { name: 'Ansprechpartner', exact: true });
    await expect(site).toHaveText('Gespeicherter Einsatzort (deaktiviert)');
    await expect(contact).toHaveText('Gespeicherter Ansprechpartner (deaktiviert)');

    // Opening by keyboard and clearing return focus to the field.
    await site.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Einsatzort suchen…', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'Kein Einsatzort', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(site).toHaveText('Kein Einsatzort');
    await expect(site).toBeFocused();
    await contact.click();
    await page.getByRole('option', { name: 'Kein Ansprechpartner', exact: true }).click();
    await expect(contact).toHaveText('Kein Ansprechpartner');
    if (fixture === 'edit-job')
      await expect(dialog.getByRole('textbox', { name: 'Ort', exact: true })).toHaveValue(
        'Lindenstraße 5, 10115 Berlin',
      );
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, fixture === 'edit-job' ? 'update-job' : 'update-offer');
    const input = await page.evaluate(() => window.uiContractWrites.calls[0]?.input);
    expect(input).toMatchObject(
      fixture === 'edit-job' ? { input: { siteId: '', contactId: '' } } : { siteId: null, contactId: null },
    );
    await answerHeldWrite(page, 'update_failed');
  });
}

async function openSavedRelations(page: Page, fixture: 'edit-job' | 'offers') {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
  });
  await openContractFixture(page, fixture);
  if (fixture === 'edit-job') {
    await page.getByRole('button', { name: 'Aktionen öffnen' }).click();
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  } else {
    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  }
  const dialog = page.getByRole('dialog', {
    name: fixture === 'edit-job' ? 'Auftrag bearbeiten' : 'Angebotskopf bearbeiten',
  });
  await expect(dialog.getByText('Wird geladen…', { exact: true })).toHaveCount(0);
  return dialog;
}

test('loading saved relations hides ids and a failed read offers retry before clearing', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
    window.uiContractHoldRelations = true;
    window.uiContractRelationsFailure = true;
  });
  await openContractFixture(page, 'offers');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Angebotskopf bearbeiten' });
  const site = dialog.getByRole('combobox', { name: 'Einsatzort', exact: true });
  const contact = dialog.getByRole('combobox', { name: 'Ansprechpartner', exact: true });
  await expect(site).toHaveText('Wird geladen…');
  await expect(site).toBeDisabled();
  await expect(contact).toHaveText('Wird geladen…');
  await expect(contact).toBeDisabled();
  await page.evaluate(() => window.uiContractReleaseRelations?.());
  await expect(
    dialog.getByText('Einsatzorte und Ansprechpartner konnten nicht geladen werden'),
  ).toBeVisible();
  await expect(site).toHaveCount(0);
  await page.evaluate(() => {
    window.uiContractHoldRelations = false;
    window.uiContractRelationsFailure = false;
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(site).toHaveText('Gespeicherter Einsatzort (deaktiviert)');
  await expect(site).toBeEnabled();
  await expect(contact).toHaveText('Gespeicherter Ansprechpartner (deaktiviert)');
});
