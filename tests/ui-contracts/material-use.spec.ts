import { expect, test } from '@playwright/test';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { isUuid } from '@/lib/validation/uuid';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Recording used material names article, quantity, unit and effect before the
// booking, closes the dialog and shows the new facts in the first frame. A
// refusal restores the line's facts and reopens the dialog with the reason.
async function bookUse(page: import('@playwright/test').Page) {
  await openContractFixture(page, 'material-use');
  // By test id: an open dialog hides `main` from the accessibility tree.
  const line = page.getByTestId('job-material-line');
  await expect(line).toContainText('2 Stück entnommen');
  await line.getByRole('button', { name: 'Verbraucht', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Verbrauch buchen', exact: true });
  await expect(dialog).toContainText('Kupferrohr 15 mm');
  const quantity = dialog.getByRole('textbox', { name: 'Menge', exact: true });
  await expect(quantity).toHaveValue('2');
  await quantity.fill('1');
  await expect(dialog).toContainText(
    'Diese Zeile bucht 1 Stück als verbraucht. Der Lagerbestand bleibt gleich.',
  );
  await expect(dialog.getByRole('button', { name: /Lager/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Verbrauch buchen', exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(line).toContainText('2 Stück entnommen · 1 Stück verbraucht · 1 Stück noch offen');
  await expect(line.getByRole('status', { name: 'Wird gespeichert', exact: true })).toBeVisible();
  await expectHeldWrite(page, 'record-job-material-use');
  await expect(page.getByRole('alert')).toHaveCount(0);
  return { line, dialog, quantity };
}

test('reopening a use shows the refreshed article name, unit and type', async ({ page }) => {
  await openContractFixture(page, 'material-use-off-page');
  const line = page.getByTestId('job-material-line');
  const use = line.getByRole('button', { name: 'Verbraucht', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Verbrauch buchen', exact: true });
  await use.click();
  await expect(dialog).toContainText('Kupferrohr 15 mm');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page.evaluate((event) => {
    window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((entry) => ({
      ...entry,
      itemName: 'Kupferrohr 15 × 1 mm',
      unit: 'meter',
      itemType: 'consumable',
    }));
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(line).toContainText('Kupferrohr 15 × 1 mm');
  await use.click();
  await expect(dialog).toContainText('Kupferrohr 15 × 1 mm');
  await expect(dialog).toContainText('Verbrauchsmaterial');
  await expect(dialog).toContainText('2 Meter als verbraucht');
});

test('a refused use restores the line and reopens the dialog with the reason', async ({ page }) => {
  const { line, dialog, quantity } = await bookUse(page);

  await answerHeldWrite(page, 'use_exceeds_taken');
  await expect(line).not.toContainText('Stück verbraucht');
  await expect(line).toContainText('2 Stück entnommen');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText(
    'So viel ist nicht mehr offen. Verbrauchen kannst du nur, was entnommen und noch nicht verbraucht oder zurückgelegt wurde.',
  );
  await expect(quantity).toHaveValue('1');
  expect(
    await page.evaluate(() => window.uiContractMaterial.lines.map((entry) => entry.usedQuantity)),
  ).toEqual([0]);
});

/** The operation id of every use the page sent, in order. */
function sentOperationIds(page: import('@playwright/test').Page): Promise<unknown[]> {
  return page.evaluate(() =>
    window.uiContractWrites.calls.map((call) =>
      typeof call.input === 'object' && call.input !== null && 'operationId' in call.input
        ? call.input.operationId
        : null,
    ),
  );
}

// One dialog opening names its booking once: a press after a failed answer
// sends the same operation id, so a booking whose answer was lost books once.
// A new opening is a new booking with a new id.
test('a retried use sends the operation id of its dialog opening, a new opening a new one', async ({
  page,
}) => {
  const { line, dialog } = await bookUse(page);

  await answerHeldWrite(page, 'use_failed');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Verbrauch buchen', exact: true }).click();
  await expect.poll(() => sentOperationIds(page)).toHaveLength(2);
  await answerHeldWrite(page, null);
  await expect(line.getByRole('status', { name: 'Wird gespeichert', exact: true })).toHaveCount(0);

  await line.getByRole('button', { name: 'Verbraucht', exact: true }).click();
  await dialog.getByRole('button', { name: 'Verbrauch buchen', exact: true }).click();
  await expect.poll(() => sentOperationIds(page)).toHaveLength(3);
  await answerHeldWrite(page, 'material_idempotency_conflict');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Diese Buchung wurde schon mit anderen Angaben gespeichert. Schließe den Dialog und prüfe die Materialposition.',
  );

  const [first, retry, next] = await sentOperationIds(page);
  expect(typeof first === 'string' && isUuid(first)).toBe(true);
  expect(retry).toBe(first);
  expect(next).not.toBe(first);
});

test('an accepted use keeps the new facts once the line is read again', async ({ page }) => {
  const { line } = await bookUse(page);

  await answerHeldWrite(page, null);
  await expect(line.getByRole('status', { name: 'Wird gespeichert', exact: true })).toHaveCount(0);
  await expect(line).toContainText('2 Stück entnommen · 1 Stück verbraucht · 1 Stück noch offen');
});

// The use dialog names its article from the line when the loaded catalog page
// lacks it. A take on the same line afterwards still reads the article's stock,
// so the dialog offers the Lager to take from.
async function openOffPageTake(page: import('@playwright/test').Page, catalogFailed: boolean) {
  await openContractFixture(page, 'material-use-off-page');
  const line = page.getByTestId('job-material-line');
  await line.getByRole('button', { name: 'Verbraucht', exact: true }).click();
  const useDialog = page.getByRole('dialog', { name: 'Verbrauch buchen', exact: true });
  await expect(useDialog).toContainText('Kupferrohr 15 mm');
  await useDialog.getByRole('textbox', { name: 'Menge', exact: true }).fill('1');
  await useDialog.getByRole('button', { name: 'Verbrauch buchen', exact: true }).click();
  await expectHeldWrite(page, 'record-job-material-use');
  await answerHeldWrite(page, null);
  await expect(line.getByRole('status', { name: 'Wird gespeichert', exact: true })).toHaveCount(0);

  await page.evaluate(
    ({ event, catalogFailed }) => {
      window.uiContractMaterial.pickerIssue = 'failed';
      window.uiContractMaterial.catalogFailed = catalogFailed;
      window.dispatchEvent(new Event(event));
    },
    { event: ROUTE_REFRESH_EVENT, catalogFailed },
  );
  await line.getByRole('button', { name: 'Aktionen für Kupferrohr 15 mm', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Plan entfernen' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Entnahme buchen', exact: true }).click();
  return page.getByRole('dialog', { name: 'Entnahme buchen', exact: true });
}

test('a take after a use on an article off the loaded page still offers its Lager', async ({ page }) => {
  const takeDialog = await openOffPageTake(page, true);
  const catalogError = takeDialog.getByRole('alert').filter({ hasText: 'Der Katalog' });
  await catalogError.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(catalogError).toHaveCount(0);
  await expect(takeDialog.getByRole('alert')).toContainText('Der Bestand konnte nicht geladen werden');
  await expect(takeDialog).not.toContainText('Kein Lager');
  await expect(takeDialog.getByRole('button', { name: 'Entnahme buchen' })).toHaveCount(0);
  const amount = takeDialog.getByRole('textbox', { name: 'Menge' });
  const note = takeDialog.getByRole('textbox', { name: 'Notiz' });
  await amount.fill('3');
  await note.fill('Für den Keller');
  await page.evaluate(() => {
    delete window.uiContractMaterial.pickerIssue;
  });
  await takeDialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(takeDialog.locator('button[id$="-location"]')).toContainText('Hauptlager · 20 Stück');
  await expect(takeDialog).toContainText('Kupferrohr 15 mm');
  await expect(amount).toHaveValue('3');
  await expect(note).toHaveValue('Für den Keller');
  await expect(takeDialog.getByRole('button', { name: 'Entnahme buchen' })).toBeEnabled();
});

test('a successful stock retry that finds no article ends the retry without offering a take', async ({
  page,
}) => {
  const dialog = await openOffPageTake(page, false);
  await page.evaluate(() => {
    window.uiContractMaterial.pickerIssue = 'missing';
  });
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Der Artikel zu dieser Materialposition wurde nicht gefunden',
  );
  await expect(dialog).not.toContainText('Kein Lager');
  await expect(retry).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Entnahme buchen' })).toHaveCount(0);
});

test('the office can put back an open take and edit its plan from the row menu', async ({ page }) => {
  await openContractFixture(page, 'material-use', { stylesheet: true });
  const line = page.getByTestId('job-material-line');
  const amount = line.getByText('2 Stk', { exact: true });
  await expect(line).toContainText('Bedarf 2 Stück · 2 Stück entnommen');
  await expect(amount).toBeVisible();
  await page.setViewportSize({ width: 375, height: 844 });
  expect(await line.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
  const menu = line.getByRole('button', { name: 'Aktionen für Kupferrohr 15 mm', exact: true });
  await expect(line.getByRole('button')).toHaveCount(2);
  await expect(line.getByRole('button', { name: 'Verbraucht', exact: true })).toBeEnabled();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Reservieren' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Plan entfernen' })).toBeEnabled();
  await page.getByRole('menuitem', { name: 'Zurücklegen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Material zurücklegen', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Position bearbeiten', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Materialposition bearbeiten', exact: true })).toBeVisible();
});

test('only stock on hand allows a take, while reserving needs free stock', async ({ page }) => {
  await openContractFixture(page, 'material-use');
  const line = page.getByTestId('job-material-line');
  await expect(line.getByRole('button', { name: 'Verbraucht', exact: true })).toBeVisible();
  for (const onHand of [0, 2]) {
    await page.evaluate(
      ({ event, onHand }) => {
        window.uiContractMaterial.lines = window.uiContractMaterial.lines.map((item) => ({
          ...item,
          status: 'planned',
          takenQuantity: 0,
          billableQuantity: 0,
          availableQuantity: 0,
          stockByPlace: item.stockByPlace.map((stock) => ({ ...stock, onHand, reservedByOthers: onHand })),
        }));
        window.dispatchEvent(new Event(event));
      },
      { event: ROUTE_REFRESH_EVENT, onHand },
    );
    await expect(line.getByRole('button', { name: 'Entnahme buchen', exact: true })).toHaveCount(
      onHand ? 1 : 0,
    );
    await expect(line.getByRole('button')).toHaveCount(onHand ? 2 : 1);
    await line.getByRole('button', { name: 'Aktionen für Kupferrohr 15 mm', exact: true }).click();
    await expect(
      page.getByRole('menuitem', { name: 'Reservieren – kein freier Bestand', exact: true }),
    ).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: /Zurücklegen|Verbraucht|Entnahme buchen/ })).toHaveCount(
      0,
    );
    await expect(page.getByRole('menuitem', { name: 'Position bearbeiten', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');
  }
});

test('a cancelled project still shows the stock action in the office material menu', async ({ page }) => {
  await openContractFixture(page, 'material-cancelled-project');
  const menu = page.getByRole('button', { name: 'Weitere Materialaktionen', exact: true });
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Aus Lager entnehmen', exact: true })).toBeVisible();
});
