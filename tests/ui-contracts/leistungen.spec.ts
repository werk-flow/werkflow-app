import { LEISTUNG_FAILURE_MESSAGES } from '@/components/angebote/leistungen/leistung-form-state';
import { packageUnconfirmedLayer, packageUnconfirmedRows } from './leistungspakete-markers';
import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The Leistungen list (docs/features/commercial-and-finance.md): a phone row
// shows the description the desktop row shows, a saved price closes its dialog
// while a refused one keeps it with the typed values and the reason, the
// archive is one filter, and from 1536 px a preview shows the row's own facts.

const DESCRIPTION = 'Geselle, je angefangene Viertelstunde';
const PRICE_DIALOG = 'Preise von „Arbeitszeit Monteur“';
const SAVE_FAILED = LEISTUNG_FAILURE_MESSAGES.save_failed ?? '';

async function openLeistungen(page: Page, width = 1280): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'leistungen', { stylesheet: true, heading: 'Leistungen' });
}

/** Commits the list's latest navigation, as the router does once the server page has arrived. */
async function commitLeistungen(page: Page): Promise<string> {
  return page.evaluate(() => {
    const request = window.listNavigationContract.requests.pop();
    if (!request) throw new Error('expected a list navigation');
    window.listNavigationContract.commit(request);
    return request;
  });
}

const savedWrites = (page: Page) => page.evaluate(() => window.uiContractLeistungen.writes);
const nameButton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function openPrices(page: Page) {
  await nameButton(page, 'Arbeitszeit Monteur').click();
  const dialog = page.getByRole('dialog', { name: PRICE_DIALOG });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('a phone row shows the description its desktop row shows', async ({ page }) => {
  for (const width of [375, 1280]) {
    await openLeistungen(page, width);
    await expect(visibleText(page, DESCRIPTION, true)).toBeVisible();
  }
});

test('a phone row opens its prices anywhere but on its menu', async ({ page }) => {
  await openLeistungen(page, 375);
  const row = page.getByRole('group', { name: 'Arbeitszeit Monteur' });
  await expect(row).toContainText('L-100 · Arbeit · MwSt. 19 %');
  await expect(row).toContainText('65,00 € / Std');
  await expect(row).toContainText('Neuer Preis ab 01.01.2027');
  await row.getByText('L-100').click();
  const dialog = page.getByRole('dialog', { name: PRICE_DIALOG });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await row.getByRole('button', { name: 'Aktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Bearbeiten', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Leistung bearbeiten' })).toBeVisible();
});

test('a refused price keeps the dialog with the typed price and the reason; a saved price closes it', async ({
  page,
}) => {
  await openLeistungen(page);
  await page.evaluate(() => {
    window.uiContractLeistungen.refuse = true;
  });
  const dialog = await openPrices(page);
  const salePrice = dialog.getByLabel('Verkaufspreis');
  await salePrice.fill('72,50');
  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect(dialog.getByText(SAVE_FAILED)).toBeVisible();
  await expect(salePrice).toHaveValue('72,50');

  await page.evaluate(() => {
    window.uiContractLeistungen.refuse = false;
  });
  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await savedWrites(page)).toEqual([
    {
      action: 'price',
      input: expect.objectContaining({ leistungId: 'monteur', salePriceCents: 7250, costRateCents: 4000 }),
    },
  ]);
});

test('an existing Leistung shows its unit without a choice and saves without one, a unit outside the list too', async ({
  page,
}) => {
  await openLeistungen(page);
  const edit = async (name: string) => {
    await page
      .getByRole('row', { name: new RegExp(name) })
      .getByRole('button', { name: 'Bearbeiten', exact: true })
      .click();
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
  await expect(monteur.getByText('Erster Preis')).toHaveCount(0);
  await monteur.getByRole('button', { name: 'Abbrechen', exact: true }).click();

  // A unit outside the list asks for no choice either: the rename saves.
  const anfahrt = await edit('Anfahrt Zone 1');
  await expect(anfahrt.getByRole('textbox', { name: 'Einheit' })).toHaveValue('Unbekannte Einheit');
  await anfahrt.getByRole('textbox', { name: 'Name' }).fill('Anfahrt Stadtgebiet');
  await anfahrt.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(anfahrt).toHaveCount(0);
  expect(await savedWrites(page)).toEqual([
    { action: 'update', input: expect.objectContaining({ name: 'Anfahrt Stadtgebiet' }) },
  ]);
});

test('a new Leistung without number, name and price marks them, focuses the first and saves nothing', async ({
  page,
}) => {
  await openLeistungen(page);
  await page.getByRole('button', { name: 'Leistung anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Leistung anlegen' });
  await dialog.getByRole('button', { name: 'Leistung anlegen', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'Nummer' })).toBeFocused();
  for (const message of [
    'Gib eine Nummer ein, zum Beispiel L-100.',
    'Gib der Leistung einen Namen.',
    'Gib den Verkaufspreis ein.',
  ])
    await expect(dialog.getByText(message)).toBeVisible();
  expect(await savedWrites(page)).toEqual([]);
});

test('„Leistung anlegen“ is hidden while the list failed to load and opens its dialog once the list loads', async ({
  page,
}) => {
  await openLeistungen(page);
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?q=neue&fehler=1'));
  const create = page.getByRole('button', { name: 'Leistung anlegen', exact: true });
  await expect(page.getByRole('alert').getByText('Leistungen konnten nicht geladen werden')).toBeVisible();
  await expect(create).toHaveCount(0);
  // The tools stay usable while the rows are missing.
  await expect(page.getByRole('textbox', { name: 'Leistungen durchsuchen' })).toBeEditable();

  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts'));
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Leistung anlegen' })).toBeVisible();
});

test('the filter shows the archive, a chip leads back, and an archived Leistung takes no new price', async ({
  page,
}) => {
  await openLeistungen(page);
  await expect(nameButton(page, 'Notdienstpauschale')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ansicht: Aktive Leistungen' }).click();
  await page.getByRole('radio', { name: 'Archivierte' }).click();
  // The choice shows before the server page arrives.
  const chip = page.getByRole('button', { name: 'Ansicht: Archivierte entfernen' });
  await expect(chip).toBeVisible();
  expect(await commitLeistungen(page)).toBe('/ui-contracts?ansicht=archiviert&page=1');
  await page.keyboard.press('Escape');

  const row = page.getByRole('row', { name: /Notdienstpauschale/ });
  await expect(row).toContainText('Archiviert');
  await expect(row.getByRole('button', { name: 'Bearbeiten', exact: true })).toHaveCount(0);
  await nameButton(page, 'Notdienstpauschale').click();
  const dialog = page.getByRole('dialog', { name: 'Preise von „Notdienstpauschale“' });
  await expect(dialog).toContainText('Stelle sie wieder her, um einen neuen Preis zu erfassen.');
  await expect(dialog.getByRole('button', { name: 'Preis speichern' })).toHaveCount(0);
  await dialog.locator('[data-pattern-region="actions"]').getByRole('button', { name: 'Schließen' }).click();
  await expect(dialog).toHaveCount(0);

  await chip.click();
  expect(await commitLeistungen(page)).toBe('/ui-contracts?page=1');
  await expect(nameButton(page, 'Arbeitszeit Monteur')).toBeVisible();
});

test('a wide list previews a row with its recorded prices, and the name still opens them', async ({
  page,
}) => {
  await openLeistungen(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane.getByRole('heading', { name: 'Arbeitszeit Monteur', exact: true })).toBeVisible();
  await expect(pane.getByText(DESCRIPTION)).toBeVisible();
  await expect(pane.getByRole('region', { name: 'Preisverlauf' }).getByRole('listitem')).toHaveText([
    /^69,00 € \/ Std.*ab 01\.01\.2027.*Kommt$/,
    /^65,00 € \/ Std.*ab 01\.01\.2026.*Gilt heute$/,
    /^62,00 € \/ Std.*ab 01\.01\.2025.*Früher$/,
  ]);

  const opener = page.getByRole('button', { name: 'Vorschau: L-200 Anfahrt Zone 1' });
  await opener.click();
  await expect(opener).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.getByRole('heading', { name: 'Anfahrt Zone 1', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const prices = await openPrices(page);
  await page.keyboard.press('Escape');
  await expect(prices).toHaveCount(0);
  await pane.getByRole('button', { name: 'Preise', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Preise von „Anfahrt Zone 1“' })).toBeVisible();
  await page.keyboard.press('Escape');

  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(opener).toBeFocused();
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

for (const width of [375, 1280]) {
  test(`a failed refresh closes the open service menu at ${width}px`, async ({ page }) => {
    await openLeistungen(page, width);
    await nameButton(page, 'Liste aktualisieren').click();
    const row = page.getByRole(width === 375 ? 'group' : 'row', { name: /Arbeitszeit Monteur/ });
    await row.getByRole('button', { name: 'Aktionen öffnen' }).click();
    const archive = page.getByRole('menuitem', { name: 'Archivieren', exact: true });
    await expect(archive).toBeVisible();
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?fehler=1'));
    await expect(nameButton(page, 'Erneut versuchen')).toBeVisible();
    await expect(archive).toHaveCount(0);
    expect(await savedWrites(page)).toEqual([]);
  });
}

test('archived price history offers retry inside the dialog after a failed refresh', async ({ page }) => {
  await openLeistungen(page);
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?ansicht=archiviert'));
  await nameButton(page, 'Notdienstpauschale').click();
  const dialog = page.getByRole('dialog', { name: 'Preise von „Notdienstpauschale“' });
  await page.evaluate(() =>
    window.listNavigationContract.commit('/ui-contracts?ansicht=archiviert&fehler=1'),
  );
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?ansicht=archiviert'));
  await expect(retry).toHaveCount(0);
  await expect(dialog).toContainText('99,00 €');
  await expect(dialog.getByRole('button', { name: 'Preis speichern' })).toHaveCount(0);
});

test('a failed refresh keeps the price draft but waits for fresh data before saving', async ({ page }) => {
  await openLeistungen(page);
  const dialog = await openPrices(page);
  const sale = dialog.getByLabel('Verkaufspreis');
  await sale.fill('72,50');
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?fehler=1'));
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  const submit = dialog.getByRole('button', { name: 'Preis speichern', exact: true });
  await submit.click();
  await expect(retry).toBeFocused();
  expect(await savedWrites(page)).toEqual([]);
  await retry.click();
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts'));
  await expect(retry).toHaveCount(0);
  await expect(sale).toHaveValue('72,50');
  await submit.click();
  await expect(dialog).toHaveCount(0);
  expect(await savedWrites(page)).toHaveLength(1);
});

test('the first service can be created from the empty list', async ({ page }) => {
  await openLeistungen(page, 375);
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?leer=1'));
  await page.getByRole('button', { name: 'Erste Leistung anlegen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Leistung anlegen' })).toBeVisible();
});

test('the service header, search and results keep their positions after loading', async ({ page }) => {
  await openLeistungen(page);
  const positions = () =>
    page.getByRole('heading', { name: 'Leistungen', exact: true }).evaluate((heading) => {
      const frame = heading.closest('[data-pattern="list-page"]');
      return ['header', 'tools', 'filters', 'results', 'primary', 'detail'].flatMap((region) =>
        Array.from(frame?.querySelectorAll('[data-pattern-region="' + region + '"]') ?? [])
          .filter((el) => el.getClientRects().length)
          .map((el) => {
            const { x, y } = el.getBoundingClientRect();
            return { region, x, y };
          }),
      );
    });
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?laedt=1'));
    const search = page.getByRole('textbox', { name: 'Leistungen durchsuchen' });
    await expect(search).toHaveCount(0);
    const loading = await positions();
    expect(loading.map((item) => item.region)).toEqual(
      expect.arrayContaining(['header', 'tools', 'results', 'primary']),
    );
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts'));
    await expect(search).toBeEditable();
    const ready = await positions();
    expect(ready.map((item) => item.region)).toEqual(loading.map((item) => item.region));
    for (const [index, item] of ready.entries()) {
      const before = loading[index];
      if (!before) throw new Error('Missing loading region');
      expect(
        Math.max(Math.abs(item.x - before.x), Math.abs(item.y - before.y)),
        width + 'px ' + item.region,
      ).toBeLessThanOrEqual(8);
    }
  }
});
