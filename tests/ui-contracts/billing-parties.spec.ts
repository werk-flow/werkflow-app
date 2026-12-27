import { expect, test } from '@playwright/test';
import { expectDockedActions } from './dialog-actions';
import { openContractFixture } from './open-fixture';

test('a stale service case keeps the billing retry available but locks editing until the case recovers', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Servicefall öffnen' }).click();
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await retry.focus();
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('button', {
    name: 'Auftraggeber und Rechnungsempfänger ändern',
    includeHidden: true,
  });
  await expect(edit).toBeDisabled();
  await page.getByRole('button', { name: 'Servicefall aktualisieren' }).click();
  await expect(edit).toBeEnabled();
  await edit.click();

  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  await dialog.getByRole('button', { name: /Lindenhof GmbH/ }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('contract-case-stale')));
  await expect(edit).toBeDisabled();
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  expect(await page.evaluate(() => window.uiContractBillingSaves)).toBe(0);
  const retryCase = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retryCase).toBeFocused();
  await retryCase.click();
  await expect(retryCase).toHaveCount(0);
  await expect(dialog.getByRole('combobox', { name: 'Rechnungsempfänger', exact: true })).toContainText(
    'Lindenhof GmbH',
  );
  await save.click();
  expect(await page.evaluate(() => window.uiContractBillingRecipients)).toEqual([
    'contract-client-lindenhof',
  ]);
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Auftraggeber und Rechnungsempfänger gespeichert.' }),
  ).toBeVisible();
});

// Two office users opened the same Auftraggeber and Rechnungsempfänger: a
// save from the outdated version is refused, says why, reads the parties
// again and starts the choice from the new version, so it never writes back
// the Auftraggeber the other user replaced (werk-flow/werkflow-planning#327).
test('a save from an outdated version says why and starts the choice from the current one', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const auftraggeber = dialog.getByRole('combobox', { name: 'Auftraggeber', exact: true });
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();

  await expect(dialog.getByText(/wurden gerade geändert/)).toBeVisible();
  await expect(auftraggeber).toContainText('Hausverwaltung Birkenhain GmbH');
  await expect(dialog).toBeVisible();

  // Saving the refreshed choice sends the version it now shows, so it saves.
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Auftraggeber und Rechnungsempfänger gespeichert.' }),
  ).toBeVisible();
});

test('a newer read landing while the dialog is open never replaces the choice without the notice', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const auftraggeber = dialog.getByRole('combobox', { name: 'Auftraggeber', exact: true });
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');

  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-newer')));
  // The form keeps what it showed; nothing told the user, so nothing changes under them.
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');
  await expect(dialog.getByText(/wurden gerade geändert/)).toHaveCount(0);

  // Its save is refused, says why, and only then shows the newer pair.
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByText(/wurden gerade geändert/)).toBeVisible();
  await expect(auftraggeber).toContainText('Hausverwaltung Birkenhain GmbH');

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Auftraggeber und Rechnungsempfänger gespeichert.' }),
  ).toBeVisible();
});

test('a failed reread after a refused save keeps the choice and offers the read again', async ({ page }) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const auftraggeber = dialog.getByRole('combobox', { name: 'Auftraggeber', exact: true });
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-fails')));

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  // No claim that the current pair is shown: the read failed, the choice stays.
  await expect(dialog.getByRole('alert')).toContainText('konnten nicht geladen werden');
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toHaveCount(0);
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');

  // The retry runs the same reread; now the newer pair arrives with the notice.
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toBeVisible();
  await expect(auftraggeber).toContainText('Hausverwaltung Birkenhain GmbH');

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('the pickers wait while a retried reread runs, so nothing chosen then is overwritten', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const auftraggeber = dialog.getByRole('combobox', { name: 'Auftraggeber', exact: true });
  const recipient = dialog.getByRole('combobox', { name: 'Rechnungsempfänger', exact: true });
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-fails')));
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('konnten nicht geladen werden');

  // While the retried read runs, the pair it may bring cannot meet an edit.
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-hold')));
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(auftraggeber).toBeDisabled();
  await expect(recipient).toBeDisabled();

  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-release')));
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toBeVisible();
  await expect(auftraggeber).toContainText('Hausverwaltung Birkenhain GmbH');
  await expect(auftraggeber).toBeEnabled();
  await expect(recipient).toBeEnabled();
});

test('the current-data notice waits until the reread after a refusal has landed', async ({ page }) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const auftraggeber = dialog.getByRole('combobox', { name: 'Auftraggeber', exact: true });
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-hold')));

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  // While the reread runs, the dialog says it loads and claims nothing about the shown pair.
  await expect(dialog.getByRole('status').filter({ hasText: 'werden geladen' })).toBeVisible();
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toHaveCount(0);
  await expect(dialog.getByText(/konnten nicht geladen werden/)).toHaveCount(0);
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');

  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-release')));
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toBeVisible();
  await expect(auftraggeber).toContainText('Hausverwaltung Birkenhain GmbH');
  await expect(dialog.getByRole('status').filter({ hasText: 'werden geladen' })).toHaveCount(0);
});

test('after a failed reread, Speichern sends nothing and points to the reread', async ({ page }) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-fails')));
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('konnten nicht geladen werden');
  const savesBefore = await page.evaluate(() => window.uiContractBillingSaves);

  // The submit stays enabled, but the outdated version is never sent.
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeFocused();
  await expect(dialog.getByRole('alert')).toContainText('konnten nicht geladen werden');
  expect(await page.evaluate(() => window.uiContractBillingSaves)).toBe(savesBefore);
});

test('a running retry keeps the dialog open on Escape, so the kept choice stays', async ({ page }) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-fails')));
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('konnten nicht geladen werden');

  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-hold')));
  await dialog.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-release')));
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a newer version that arrives before a failed reread never replaces the kept choice', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const auftraggeber = dialog.getByRole('combobox', { name: 'Auftraggeber', exact: true });
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');

  // The other user's version reaches the page, then the save from the old one is refused and its reread fails.
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-newer')));
  await page.evaluate(() => window.dispatchEvent(new Event('contract-billing-reread-fails')));
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();

  await expect(dialog.getByRole('alert')).toContainText('Deine Auswahl bleibt erhalten');
  await expect(auftraggeber).toContainText('WEG Lindenstraße 5');
  await expect(dialog.getByText(/Hier stehen jetzt die aktuellen Angaben/)).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`at ${width} px the dialog says what saving copies and keeps its button in view`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openContractFixture(page, 'billing-parties', { stylesheet: true });
    await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
    await expectDockedActions(dialog.locator('[data-pattern-region="actions"]'));
    await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByText(/werden beim Speichern übernommen/)).toBeInViewport({ ratio: 1 });

    const top = async (name: string) =>
      (await dialog.getByRole('combobox', { name, exact: true }).boundingBox())?.y;
    const auftraggeber = await top('Auftraggeber');
    if (width === 375) expect(await top('Rechnungsempfänger')).toBeGreaterThan(auftraggeber ?? 0);
    else expect(await top('Rechnungsempfänger')).toBe(auftraggeber);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

// The default recipient is the Auftraggeber; the Rechnungsempfänger the
// Einsatzort records is one click away, named with its role, and the save
// sends it (werk-flow/werkflow-planning#675).
test('the Einsatzort’s Rechnungsempfänger is one click away, keeps the focus in the form, and the save sends it', async ({
  page,
}) => {
  await openContractFixture(page, 'billing-parties');
  await page.getByRole('button', { name: 'Rechnung ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftraggeber und Rechnungsempfänger' });
  const recipient = dialog.getByRole('combobox', { name: 'Rechnungsempfänger', exact: true });
  await expect(recipient).toContainText('WEG Lindenstraße 5');

  const choice = dialog.getByRole('button', {
    name: 'Hausverwaltung Lindenhof GmbH (Rechnungsempfänger am Einsatzort)',
    exact: true,
  });
  // From the keyboard: the choice applies and stays pressed, so the focus stays on it.
  await expect(choice).toHaveAttribute('aria-pressed', 'false');
  await choice.focus();
  await page.keyboard.press('Enter');
  await expect(recipient).toContainText('Hausverwaltung Lindenhof GmbH');
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await expect(choice).toBeFocused();

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByText(/wurden gerade geändert/)).toBeVisible();
  expect(await page.evaluate(() => window.uiContractBillingRecipients)).toEqual([
    'contract-client-lindenhof',
  ]);
});
