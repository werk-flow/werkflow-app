import { packageUnconfirmedLayer, packageUnconfirmedRows } from './leistungspakete-markers';
import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The Leistungen list (docs/features/commercial-and-finance.md): a phone card
// shows the description the desktop row shows, a saved price closes its dialog
// while a refused one keeps it with the typed values and the reason, and
// „Leistung anlegen“ is offered only while the list that holds its dialog is
// loaded.

const DESCRIPTION = 'Geselle, je angefangene Viertelstunde';
const PRICE_DIALOG = 'Preise von „Arbeitszeit Monteur“';
const SAVE_FAILED = 'Die Leistung konnte nicht gespeichert werden. Bitte versuche es erneut.';

async function openLeistungenFixture(page: Page): Promise<void> {
  await openContractFixture(page, 'leistungen');
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
}

async function openPrices(page: Page) {
  await page.getByRole('button', { name: 'Arbeitszeit Monteur', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: PRICE_DIALOG });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('a phone card shows the description its desktop row shows', async ({ page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await openLeistungenFixture(page);
    await expect(visibleText(page, DESCRIPTION, true)).toBeVisible();
  }
});

test('a refused price keeps the dialog with the typed price and the reason; a saved price closes it', async ({
  page,
}) => {
  await openLeistungenFixture(page);
  await page.evaluate(() => {
    window.uiContractLeistungen.refusePrice = true;
  });
  const dialog = await openPrices(page);
  const salePrice = dialog.getByLabel('Verkaufspreis');
  await salePrice.fill('72,50');
  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect(dialog.getByText(SAVE_FAILED)).toBeVisible();
  await expect(salePrice).toHaveValue('72,50');

  await page.evaluate(() => {
    window.uiContractLeistungen.refusePrice = false;
  });
  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractLeistungen.savedPrices)).toEqual(['monteur 72,50']);
});

test('an existing Leistung shows its unit without a choice and saves without one, a unit outside the list too', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLeistungenFixture(page);
  const edit = async (name: string) => {
    await page
      .getByRole('row', { name: new RegExp(name) })
      .getByRole('button', { name: 'Aktionen öffnen' })
      .click();
    await page.getByRole('menuitem', { name: 'Bearbeiten', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Leistung bearbeiten' });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  const monteur = await edit('Arbeitszeit Monteur');
  const unit = monteur.getByRole('textbox', { name: 'Einheit' });
  await expect(unit).toHaveValue('Stunde');
  await expect(unit).not.toBeEditable();
  await expect(monteur.getByRole('combobox', { name: 'Einheit' })).toHaveCount(0);
  await expect(
    monteur.getByText(
      'Bleibt, weil die Preise in ihr gelten. Für eine andere Einheit legst du eine neue Leistung an.',
    ),
  ).toBeVisible();
  await monteur.getByRole('button', { name: 'Abbrechen', exact: true }).click();

  // A unit outside the list asks for no choice either: the rename saves.
  const anfahrt = await edit('Anfahrt Zone 1');
  await expect(anfahrt.getByRole('textbox', { name: 'Einheit' })).toHaveValue('Unbekannte Einheit');
  await anfahrt.getByRole('textbox', { name: 'Name' }).fill('Anfahrt Stadtgebiet');
  await anfahrt.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(anfahrt).toHaveCount(0);
  expect(
    await page.evaluate(() => window.uiContractLeistungen.savedEdits.map((submit) => submit.fields.name)),
  ).toEqual(['Anfahrt Stadtgebiet']);
});

test('„Leistung anlegen“ is hidden while the list failed to load and opens its dialog once the list loads', async ({
  page,
}) => {
  await openLeistungenFixture(page);
  const create = page.getByRole('button', { name: 'Leistung anlegen', exact: true });
  const list = page.getByRole('region', { name: 'Liste' });
  await expect(list.getByText('Leistungen konnten nicht geladen werden')).toBeVisible();
  await expect(create).toHaveCount(0);

  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await create.click();
  await expect(list.getByLabel('Anlegen-Dialog')).toHaveText('offen');
});

for (const width of [375, 1280]) {
  test(`package archive projects immediately and rolls back a refusal at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'leistungen-packages', { stylesheet: true });
    await page
      .getByRole('button', { name: 'Aktionen öffnen', exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole('menuitem', { name: 'Archivieren', exact: true }).click();
    await expectHeldWrite(page, 'archive-package');
    await expect(page.getByRole('button', { name: 'Wartung', exact: true })).toHaveCount(0);
    await expect(packageUnconfirmedLayer(page)).toHaveAttribute('data-unconfirmed-layer', '');
    await answerHeldWrite(page, 'save_failed');
    await expect(
      page.getByRole('button', { name: 'Wartung', exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('konnte nicht geändert werden');
  });
  test(`a refused package edit restores the row and keeps the entered name at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'leistungen-packages', { stylesheet: true });
    await page.getByRole('button', { name: 'Wartung', exact: true }).filter({ visible: true }).click();
    const dialog = page.getByRole('dialog');
    const name = dialog.getByRole('textbox', { name: 'Name', exact: false });
    await name.fill('Neue Wartung');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, 'save-package');
    await expect(
      page
        .getByRole('button', { name: 'Neue Wartung', exact: true, includeHidden: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await answerHeldWrite(page, 'save_failed');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(name).toHaveValue('Neue Wartung');
    await expect(
      page
        .getByRole('button', { name: 'Wartung', exact: true, includeHidden: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(packageUnconfirmedRows(page)).toHaveCount(0);
  });

  test(`package edit projects before the answer and confirms on the next read at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'leistungen-packages', { stylesheet: true });
    await page.getByRole('button', { name: 'Wartung', exact: true }).filter({ visible: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Name', exact: false }).fill('Neue Wartung');
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expectHeldWrite(page, 'save-package');
    const row = page
      .getByRole('button', { name: 'Neue Wartung', exact: true, includeHidden: true })
      .filter({ visible: true });
    await expect(row).toBeVisible();
    await expect(packageUnconfirmedRows(page).filter({ visible: true })).toHaveCount(1);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
    await expect(packageUnconfirmedRows(page).filter({ visible: true })).toHaveCount(1);
    await page.getByRole('button', { name: 'Gespeicherten Stand lesen' }).click();
    await expect(row).toBeVisible();
    await expect(packageUnconfirmedRows(page)).toHaveCount(0);
  });
}

test('an edited package leaving the current page clears its unconfirmed layer', async ({ page }) => {
  await openContractFixture(page, 'leistungen-packages', { stylesheet: true });
  await page.getByRole('button', { name: 'Wartung', exact: true }).filter({ visible: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Name', exact: false }).fill('Neue Wartung');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expectHeldWrite(page, 'save-package');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Archivierten Stand lesen' }).click();
  await expect(packageUnconfirmedRows(page)).toHaveCount(0);
  await expect(packageUnconfirmedLayer(page)).not.toHaveAttribute('data-unconfirmed-layer');
});
