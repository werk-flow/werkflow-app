import { expect, test, type Page } from '@playwright/test';
import { filledPrimaryActions } from '../../lib/testing/primary-actions';
import { openContractFixture } from './open-fixture';

// Prices from a wholesaler's Open Masterdata service (docs/features/inventory.md,
// "Prices"): while an article's fetch runs its dialog stays open, and an
// accepted fetch confirms with a Banner. The bulk refresh hands each part the
// timeout streak the previous part ended with, closes on success and keeps a
// failed confirm open with its preview and sentence.

const CONFIRMED = 'Übernommen. 3 Preise eigener Artikel gelten ab heute.';

// An open dialog hides the page's Banner from the accessibility tree, not from view.
const confirmedBanner = (page: Page) =>
  page.getByRole('alert', { includeHidden: true }).filter({ hasText: CONFIRMED });

async function openArticlePrices(page: Page, held = false) {
  await openContractFixture(page, 'article-terms', { stylesheet: true });
  await page.evaluate((hold) => {
    window.uiContractArticleTermsOmdOffered = true;
    window.uiContractOmd.answers = true;
    window.uiContractOmd.held = hold;
  }, held);
  await page.getByRole('button', { name: 'Artikel mit Preisen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await dialog.getByRole('tab', { name: 'Preise', exact: true }).click();
  const fetch = dialog.getByRole('region', { name: 'Preis beim Großhandel' });
  const lookup = fetch.getByRole('button', { name: 'Beim Großhandel abrufen', exact: true });
  return { dialog, fetch, lookup };
}

test('the article dialog stays open while its OMD fetch runs, and the accepted price confirms with a Banner', async ({
  page,
}) => {
  const { dialog, fetch, lookup } = await openArticlePrices(page, true);
  const close = dialog
    .getByLabel('Preise', { exact: true })
    .getByRole('button', { name: 'Schließen', exact: true });
  await lookup.click();
  await expect.poll(() => page.evaluate(() => window.uiContractOmd.release !== null)).toBe(true);
  await expect(close).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Schließen', exact: true, disabled: true })).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Preis speichern', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('tab', { name: 'Stammdaten' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.mouse.click(1, 1);
  await expect(dialog).toBeVisible();

  await page.evaluate(() => window.uiContractOmd.release?.());
  await expect(close).toBeEnabled();
  await expect(fetch.getByRole('button', { name: 'Verwerfen', exact: true })).toBeFocused();
  await fetch.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(confirmedBanner(page)).toBeVisible();
  await expect(fetch.getByText(CONFIRMED)).toHaveCount(0);
  await expect(lookup).toBeVisible();
  await expect(lookup).toBeFocused();
});

test('a late quote leaves Enter with the manual price being typed', async ({ page }) => {
  const { dialog, fetch, lookup } = await openArticlePrices(page, true);
  await lookup.click();
  await expect.poll(() => page.evaluate(() => window.uiContractOmd.release !== null)).toBe(true);
  const amount = dialog.getByRole('textbox', { name: 'Betrag netto', exact: true });
  await amount.fill('12,50');
  await page.evaluate(() => window.uiContractOmd.release?.());
  const discard = fetch.getByRole('button', { name: 'Verwerfen', exact: true });
  await expect(discard).toBeEnabled();
  await expect(amount).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(amount).toHaveValue('');
  await expect(discard).toBeVisible();
  expect(await page.evaluate(() => window.uiContractArticleTermsWrites)).toMatchObject([
    { write: 'addPrice', input: { amountCents: 1250 } },
  ]);
});

test('a failed wholesaler confirmation keeps the preview and Enter saves only the manual price', async ({
  page,
}) => {
  const { dialog, fetch, lookup } = await openArticlePrices(page);
  await page.evaluate(() => {
    window.uiContractWholesalerImport.confirmError = 'save_failed';
  });
  const amount = dialog.getByRole('textbox', { name: 'Betrag netto', exact: true });
  await amount.fill('12,50');
  await lookup.click();
  const confirm = fetch.getByRole('button', { name: 'Übernehmen', exact: true });
  await expect(confirm).toHaveAttribute('type', 'button');
  const primary = await page.evaluate(filledPrimaryActions, '[role="dialog"]');
  expect(primary.map(({ actions }) => actions)).toEqual([['Preis speichern']]);
  await confirm.click();
  await expect(fetch.getByRole('alert')).toBeVisible();
  await expect(confirm).toBeEnabled();
  await expect(amount).toHaveValue('12,50');
  await amount.press('Enter');
  await expect(amount).toHaveValue('');
  await expect(confirm).toBeVisible();
  expect(await page.evaluate(() => window.uiContractArticleTermsWrites)).toMatchObject([
    { write: 'addPrice', input: { amountCents: 1250 } },
  ]);
  await fetch.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(fetch.getByRole('alert')).toHaveCount(0);
  await expect(lookup).toBeFocused();
});

test('closing the article dialog drops the OMD draft it shows', async ({ page }) => {
  const { dialog, fetch, lookup } = await openArticlePrices(page);
  await lookup.click();
  await expect(fetch.getByRole('button', { name: 'Übernehmen', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWholesalerImport.abandoned)).toEqual([]);

  await dialog
    .getByLabel('Preise', { exact: true })
    .getByRole('button', { name: 'Schließen', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.uiContractWholesalerImport.abandoned))
    .toEqual(['omd-article']);
});

test('the bulk refresh keeps a failed confirm open with its preview, and closes with a Banner on success', async ({
  page,
}) => {
  await openContractFixture(page, 'omd-refresh', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractOmd.answers = true;
    window.uiContractWholesalerImport.confirmError = 'save_failed';
  });
  await page.getByRole('button', { name: 'Preise vom Großhandel holen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Preise vom Großhandel holen' });
  await dialog.getByRole('combobox', { name: 'Großhändler' }).click();
  await page.getByRole('option', { name: 'Großhandel Nordrohr', exact: true }).click();
  await dialog.getByRole('button', { name: 'Preise abfragen', exact: true }).click();
  const accept = dialog.getByRole('button', { name: 'Übernehmen', exact: true });
  await expect(accept).toBeVisible();
  // The second part counts on from the two timeouts the first one ended with.
  expect(await page.evaluate(() => window.uiContractOmd.parts)).toEqual([
    { importId: 'omd-refresh', after: null, timeouts: 0 },
    { importId: 'omd-refresh', after: 'NR-1504', timeouts: 2 },
  ]);
  await accept.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(
    dialog.getByText('Vorschau der Preise von Großhandel Nordrohr. Noch ist nichts übernommen.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(accept).toBeEnabled();
  await expect(confirmedBanner(page)).toHaveCount(0);

  await accept.click();
  await expect(dialog).toHaveCount(0);
  await expect(confirmedBanner(page)).toBeVisible();
});

test('the bulk refresh shows how far it is and stays open meanwhile, and „Verwerfen“ drops its preview on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'omd-refresh', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractOmd.answers = true;
    window.uiContractOmd.held = true;
  });
  await page.getByRole('button', { name: 'Preise vom Großhandel holen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Preise vom Großhandel holen' });
  await dialog.getByRole('combobox', { name: 'Großhändler' }).click();
  await page.getByRole('option', { name: 'Großhandel Nordrohr', exact: true }).click();
  await dialog.getByRole('button', { name: 'Preise abfragen', exact: true }).click();

  const bar = dialog.getByRole('progressbar', { name: 'Abgefragte Artikel' });
  const releasePart = () =>
    page.evaluate(() => {
      const { release } = window.uiContractOmd;
      window.uiContractOmd.release = null;
      release?.();
    });
  const partWaits = () => page.evaluate(() => window.uiContractOmd.release !== null);
  await expect.poll(partWaits).toBe(true);
  await expect(dialog.getByRole('status')).toHaveText('Die Preise werden abgefragt … 0 von 8 Artikeln');
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await expect(dialog.getByRole('button', { name: 'Abbrechen', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await releasePart();
  await expect(dialog.getByRole('status')).toHaveText('Die Preise werden abgefragt … 4 von 8 Artikeln');
  await expect(bar).toHaveAttribute('aria-valuenow', '50');
  await expect.poll(partWaits).toBe(true);
  await releasePart();

  // A price from the wholesaler's service has no rebate group, so the preview asks nothing.
  const prices = dialog.getByRole('region', { name: 'Preise eigener Artikel' });
  await expect(prices).toContainText('Mehrschichtverbundrohr 16 mm');
  await expect(prices.getByRole('textbox')).toHaveCount(0);
  const refused = dialog.getByRole('region', { name: 'Artikel ohne neuen Preis' });
  await expect(refused).toContainText('Nr. NR-1508');
  await expect(bar).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.uiContractWholesalerImport.abandoned))
    .toEqual(['omd-refresh']);
});
