import { expect, test, type Page } from '@playwright/test';
import { SHARED_COPY } from '../golden/support/steps/shared';
import { expectRow } from './form-row';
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

for (const width of [375, 1280]) {
  test(`a contact against the Vorgaben goes on only with a saved reason at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'customer-communication', { stylesheet: true });
    const opener = page.getByRole('button', { name: 'Anna anrufen', exact: true });
    const guard = page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' });
    // Leaving the guard contacts nobody. A phone has the X alone.
    await opener.click();
    await expect(guard.getByRole('listitem')).toHaveCount(3);
    await expect(guard.getByRole('button', { name: SHARED_COPY.action.cancel, exact: true })).toBeVisible({
      visible: width === 1280,
    });
    await guard.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();
    await expect(guard).toHaveCount(0);
    await expect(opener).toBeFocused();

    await opener.click();
    const reason = guard.getByRole('textbox', { name: /Begründung für die Ausnahme/ });
    const goOn = guard.getByRole('button', { name: 'Begründet fortfahren', exact: true });
    await goOn.click();
    await expect(guard.getByText('Bitte begründe die Ausnahme.', { exact: true })).toBeVisible();
    await expect(reason).toBeFocused();
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

    await reason.fill('Heizung ausgefallen');
    // A refused save and a lost one: the reason stays, the call does not start.
    for (const refusal of ['update_failed', 'transport']) {
      await goOn.click();
      await expect(goOn).toBeDisabled();
      await answerHeldWrite(page, refusal);
      await expect(guard.getByRole('alert')).toHaveText(
        'Die begründete Ausnahme konnte nicht dokumentiert werden.',
      );
      await expect(reason).toHaveValue('Heizung ausgefallen');
      await expect(goOn).toBeEnabled();
    }
    await goOn.click();
    await answerHeldWrite(page, null);
    await expect(guard).toHaveCount(0);
  });
}

test('refused Kontaktvorgaben keep their values, an archived Ansprechpartner included', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'customer-communication', { stylesheet: true });
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Allgemein bearbeiten', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Allgemeine Kontaktvorgaben' });
  const contact = settings.getByRole('combobox', { name: 'Bevorzugter Ansprechpartner' });
  const channel = settings.getByRole('combobox', { name: 'Bevorzugter Kanal' });
  await expect(contact).toHaveText('Emil Ehemalig · archiviert');
  await expectRow([contact, channel], 'side by side');
  await settings.getByRole('textbox', { name: 'Sprache' }).fill('Polnisch');
  await settings.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-communication-settings');
  await answerHeldWrite(page, 'update_failed');
  await expect(settings.getByRole('alert')).toHaveText(
    'Die allgemeinen Kontaktvorgaben konnten nicht gespeichert werden.',
  );
  await expect(settings.getByRole('textbox', { name: 'Sprache' })).toHaveValue('Polnisch');
  await expect(contact).toHaveText('Emil Ehemalig · archiviert');
  await page.setViewportSize({ width: 375, height: 812 });
  await expectRow([contact, channel], 'stacked');
  await settings.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();

  await main.getByRole('button', { name: 'Präferenz', exact: true }).click();
  const preference = page.getByRole('dialog', { name: 'Kontaktpräferenz festhalten' });
  const source = preference.getByRole('textbox', { name: 'Quelle der Angabe' });
  await source.fill('Telefonat');
  await preference.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-communication-settings', 'save-communication-preference');
  await answerHeldWrite(page, 'update_failed');
  await expect(preference.getByRole('alert')).toHaveText(
    'Die Kontaktpräferenz konnte nicht gespeichert werden.',
  );
  await expect(source).toHaveValue('Telefonat');
});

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
