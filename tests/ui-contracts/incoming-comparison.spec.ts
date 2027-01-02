import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function mountComparison(page: Page, width: number, mode: NonNullable<Window['comparisonMode']>) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
  await page.addInitScript((value) => {
    window.recordMode = 'clean';
    window.comparisonMode = value;
  }, mode);
  const options = { stylesheet: true, extraCss: appFonts(), heading: 'Handel Nord' };
  await openContractFixture(page, 'incoming-record', options);
  return page.getByRole('region', { name: 'Bestellung und Lieferung', exact: true });
}
const behindDialog = (page: Page) =>
  page.getByRole('region', { name: 'Bestellung und Lieferung', includeHidden: true });
async function receipt(page: Page, mode: NonNullable<Window['comparisonMode']>) {
  await page.evaluate((value) => {
    window.comparisonMode = value;
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'inventory_page_signals' }));
  }, mode);
}
for (const width of [375, 1280]) {
  test('the comparison holds its place while it loads at ' + width, async ({ page }) => {
    const region = await mountComparison(page, width, 'loading');
    await expect(region.getByRole('status')).toBeVisible();
    const height = async () => (await region.boundingBox())?.height ?? 0;
    const held = await height();
    await page.evaluate(() => window.dispatchEvent(new Event('comparison-failed')));
    await page.evaluate(() => {
      window.comparisonMode = 'reference';
    });
    await region.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(region).toContainText('Die Bestellung AB 999 gibt es in WerkFlow nicht.');
    // The skeleton audit allows the same 8 px.
    expect(Math.abs((await height()) - held)).toBeLessThanOrEqual(8);
  });
  test('incompatible units keep each invoice quantity separate at ' + width, async ({ page }) => {
    const region = await mountComparison(page, width, 'incompatible');
    await expect(region).toContainText('2 Dutzend');
    await expect(region).not.toContainText('2 Dutzend, zusammen mit');
    await expect(region).toContainText(
      'Einheit passt nicht zur Bestellung, Menge bitte selbst vergleichen, zusammen mit R-517',
    );
    await expect(region.getByRole('link', { name: 'R-517' })).toHaveAttribute('href', /eingang\/.*2$/);
  });
  test('equal prices per thousand show no ordered price at ' + width, async ({ page }) => {
    const region = await mountComparison(page, width, 'thousand');
    await expect(region).toContainText('271,50 € je 1.000 Stück');
    await expect(region).not.toContainText(/(statt|bestellt) 271,50/);
  });
  test('deliveries refresh counts and contributing invoices at ' + width, async ({ page }) => {
    const region = await mountComparison(page, width, 'many');
    await expect(region.getByText('1 von 2 Positionen weicht ab')).toBeVisible();
    await expect(region).toContainText('1 Stück mehr berechnet als geliefert, zusammen mit NL-204102');
    await expect(region.getByRole('link', { name: 'NL-204102' })).toHaveAttribute('href', /eingang\/.*2$/);
    await expect(region).toContainText('12,50 € je Stück teurer');
    const order = region.getByRole('link', { name: /Bestellung B-71 öffnen/ });
    await expect(order).toHaveAttribute('href', /bestellungen\/.*2$/);
    await expect(region.getByRole('link', { name: /Bestellung B-72 öffnen/ })).toBeVisible();
    await expect(region.getByRole('table')).toHaveCount(width === 375 ? 0 : 1);
    await receipt(page, 'shared');
    await expect(region).toContainText('2 Stück, zusammen mit NL-204102');
    await expect(region).toContainText('Zusammen berechnet mit NL-204102');
    await expect(region.getByRole('link', { name: 'NL-204102' })).toHaveCount(2);
    await expect(region.getByRole('link', { name: 'Bestellung B-71 (1) öffnen' })).toBeVisible();
    await expect(region.getByRole('link', { name: 'Bestellung B-71 (2) öffnen' })).toBeVisible();
    await receipt(page, 'reference');
    await expect(region).toContainText('Die Bestellung AB 999 gibt es in WerkFlow nicht.');
    await receipt(page, 'filled');
    await expect(region.getByRole('link', { name: 'Bestellung B-2026-0214 öffnen' })).toHaveText('Öffnen');
    await expect(region).toContainText('3 von 4 Positionen weichen ab');
    await expect(region).toContainText('1 weitere Position stimmt');
    await expect(region).toContainText(
      width === 375 ? 'Preis netto 284,00 € statt 271,50 €' : 'bestellt 271,50 €',
    );
    await expect(region).toContainText('pauschal');
    await receipt(page, 'unknown');
    await expect(region).toContainText('Kein Preis zum Vergleichen');
    await expect(region).not.toContainText('stimmt');
    await expect(region).not.toContainText('0,00 €');
    if (width === 375) await expect(region).not.toContainText('–');
    await receipt(page, 'fits');
    await expect(region).toContainText('Die Position stimmt mit Bestellung und Lieferung überein.');
    await receipt(page, 'failed');
    await expect(page.getByRole('status').getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
    await expect(region).toContainText('Die Position stimmt');
    await receipt(page, 'credit');
    await expect(region).toHaveCount(0);
  });
}
test('checks stay visible while the comparison loads and retries independently', async ({ page }) => {
  const region = await mountComparison(page, 1280, 'loading');
  const checks = page.getByRole('region', { name: 'Prüfung', exact: true });
  await expect(checks.getByText(/Beträge passen/)).toBeVisible();
  await expect(region.getByRole('heading', { name: 'Bestellung und Lieferung' })).toBeVisible();
  await expect(region.getByRole('status')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('comparison-failed')));
  await expect(region).toContainText('Der Vergleich konnte nicht geladen werden');
  await page.evaluate(() => {
    window.comparisonMode = 'fits';
  });
  await region.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(region).toContainText('Die Position stimmt');
  await receipt(page, 'supplier');
  await expect(region).toContainText('Lieferanten');
  await expect(region.getByRole('button', { name: 'Bestellung zuordnen' })).toHaveCount(0);
});
test('a comparison of newer values stays away from the values on screen', async ({ page }) => {
  await page.addInitScript(() => {
    window.invoiceRevision = 1;
  });
  const region = await mountComparison(page, 1280, 'fits');
  await expect(region).toContainText('Der Vergleich konnte nicht geladen werden');
  await expect(region).not.toContainText('Die Position stimmt');
  await page.evaluate(() => {
    window.invoiceRevision = 2;
  });
  await region.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(region).toContainText('Die Position stimmt');
});
test('a later page is selectable and a lost assignment answer reuses the dialog key', async ({ page }) => {
  const region = await mountComparison(page, 375, 'missing');
  await region.getByRole('button', { name: 'Bestellung zuordnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestellung zuordnen' });
  await dialog.getByRole('combobox').click();
  const invoice = () => page.evaluate(() => window.optionContract.requests[0]?.supplierInvoiceId);
  await expect.poll(invoice).toBeTruthy();
  await page.evaluate(() => window.optionContract.resolve(0, [{ value: 'a', label: 'Warenkorb' }], [], true));
  await page.getByRole('button', { name: 'Weitere Ergebnisse laden' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests[1]?.offset)).toBe(50);
  await page.evaluate(() => window.optionContract.resolve(1, [{ value: 'b', label: 'B-71 · Storniert' }]));
  await page.getByRole('option', { name: /Storniert/ }).click();
  const submit = dialog.getByRole('button', { name: 'Zuordnen', exact: true });
  const approve = page.getByRole('button', { name: 'Freigeben', includeHidden: true });
  await submit.click();
  await expect(submit).toHaveAttribute('aria-busy', 'true');
  await expect(behindDialog(page)).toContainText('keine Bestellnummer');
  await expect(page.getByRole('button', { name: 'Weitere Aktionen', includeHidden: true })).toHaveCount(0);
  await expect(approve).toBeDisabled();
  await answerHeldWrite(page, 'lost');
  await expect(dialog).toContainText('Versuche es erneut');
  await expect(approve).toBeDisabled();
  await submit.click();
  await expectHeldWrite(page, 'link', 'link');
  const [first, retry] = await page.evaluate(() => window.uiContractWrites.calls);
  expect(first?.input).toMatchObject({ attemptKey: expect.any(String), orderId: 'b' });
  expect(retry).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(region).toContainText('Die Position stimmt');
});

test('each order keeps its own key while an earlier answer is missing', async ({ page }) => {
  const region = await mountComparison(page, 1280, 'missing');
  await region.getByRole('button', { name: 'Bestellung zuordnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestellung zuordnen' });
  const choice = dialog.getByRole('combobox');
  await choice.click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  const options = ['a', 'b'].map((value) => ({ value, label: 'Bestellung ' + value }));
  await page.evaluate((rows) => window.optionContract.resolve(0, rows), options);
  for (const [index, value] of ['a', 'b', 'a'].entries()) {
    if (index) await choice.click();
    await page.getByRole('option', { name: 'Bestellung ' + value }).click();
    await dialog.getByRole('button', { name: 'Zuordnen', exact: true }).click();
    await answerHeldWrite(page, 'lost');
    await expect(dialog).toContainText('Versuche es erneut');
  }
  const [first, second, retry] = await page.evaluate(() => window.uiContractWrites.calls);
  expect(first?.input).toMatchObject({ attemptKey: expect.any(String), orderId: 'a' });
  expect(second?.input).toMatchObject({ attemptKey: expect.any(String), orderId: 'b' });
  expect(second?.input).not.toMatchObject({ attemptKey: Object(first?.input).attemptKey });
  expect(retry).toEqual(first);
});
test('a numbered order label never repeats an order number', async ({ page }) => {
  const region = await mountComparison(page, 1280, 'suffixed');
  for (const number of [1, 2, 3]) {
    const link = region.getByRole('link', { name: 'Bestellung B-71 (' + number + ') öffnen' });
    await expect(link).toHaveCount(1);
  }
});

test('Escape returns focus to the order button', async ({ page }) => {
  const region = await mountComparison(page, 1280, 'missing');
  const link = region.getByRole('button', { name: 'Bestellung zuordnen' });
  await link.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();
});

test('a remote link refreshes the comparison and keeps the choice', async ({ page }) => {
  const region = await mountComparison(page, 375, 'missing');
  await region.getByRole('button', { name: 'Bestellung zuordnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bestellung zuordnen' });
  await dialog.getByRole('combobox').click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() => window.optionContract.resolve(0, [{ value: 'one', label: 'B-77' }]));
  await page.getByRole('option', { name: 'B-77' }).click();
  await page.evaluate(() => {
    window.comparisonMode = 'fits';
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  });
  await expect(behindDialog(page).getByText(/Die Position stimmt/)).toHaveCount(1);
  await expect(dialog.getByRole('combobox')).toContainText('B-77');
});

test('unanswered decisions lock assignment', async ({ page }) => {
  const region = await mountComparison(page, 1280, 'missing');
  const link = region.getByRole('button', { name: 'Bestellung zuordnen' });
  const dispute = page.getByRole('button', { name: 'Als strittig markieren' });
  await expect(link).toBeEnabled();
  await dispute.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bestellung zuordnen', includeHidden: true })).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click();
  await expect(link).toBeEnabled();
  const approve = page.getByRole('button', { name: 'Freigeben', exact: true });
  await approve.click();
  await expectHeldWrite(page, 'approve');
  await expect(link).toHaveCount(0);
  await answerHeldWrite(page, 'lost');
  await expect(approve).toBeEnabled();
  await expect(link).toHaveCount(0);
  await dispute.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(approve).toBeEnabled();
  await expect(link).toHaveCount(0);
  await dispute.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Grund').fill('Falsche Menge');
  const submit = dialog.getByRole('button', { name: 'Als strittig markieren' });
  for (const result of ['lost', 'not_authorized', 'save_failed']) {
    await submit.click();
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await answerHeldWrite(page, result);
    await expect(submit).toBeEnabled();
  }
  await discardDialogEdits(page);
  await expect(dialog).toBeHidden();
  await expect(link).toHaveCount(0);
  await approve.click();
  await expectHeldWrite(page, 'approve', 'dispute', 'dispute', 'dispute', 'approve');
  // The caller check refuses before the attempt key is read, so the first approval can still have saved.
  await answerHeldWrite(page, 'not_authorized');
  await expect(approve).toBeEnabled();
  await expect(link).toHaveCount(0);
  await approve.click();
  await expectHeldWrite(page, 'approve', 'dispute', 'dispute', 'dispute', 'approve', 'approve');
  const [first, second, ...retries] = await page.evaluate(() => window.uiContractWrites.calls);
  expect(retries).toEqual([second, second, first, first]);
  await answerHeldWrite(page, 'save_failed');
  await expect(link).toBeEnabled();
});
test('corrections lock assignment until the new comparison', async ({ page }) => {
  const region = await mountComparison(page, 1280, 'missing');
  const link = region.getByRole('button', { name: 'Bestellung zuordnen' });
  await expect(link).toBeEnabled();
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Werte korrigieren' }).click();
  await expect(link).toHaveCount(0);
  await page.getByLabel('Rechnungsnummer').fill('E-2');
  await page.getByRole('button', { name: 'Werte speichern' }).click();
  await expectHeldWrite(page, 'review');
  await expect(link).toHaveCount(0);
  await answerHeldWrite(page, 'save_failed');
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: 'Werte speichern' }).click();
  await expectHeldWrite(page, 'review', 'review');
  await answerHeldWrite(page, null);
  await expect(region).toContainText('Die Position stimmt');
  await expect(link).toHaveCount(0);
});
