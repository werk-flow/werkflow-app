import { expect, test, type Page } from '@playwright/test';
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

test('the article dialog stays open while its OMD fetch runs, and the accepted price confirms with a Banner', async ({
  page,
}) => {
  await openContractFixture(page, 'article-terms', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractArticleTermsOmdOffered = true;
    window.uiContractOmd.answers = true;
    window.uiContractOmd.held = true;
  });
  await page.getByRole('button', { name: 'Artikel mit Preisen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await dialog.getByRole('tab', { name: 'Preise', exact: true }).click();
  const close = dialog
    .getByLabel('Preise', { exact: true })
    .getByRole('button', { name: 'Schließen', exact: true });
  const fetch = dialog.getByRole('region', { name: 'Preis beim Großhandel' });
  await fetch.getByRole('button', { name: 'Beim Großhandel abrufen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractOmd.release !== null)).toBe(true);
  await expect(close).toBeDisabled();

  await page.evaluate(() => window.uiContractOmd.release?.());
  await expect(close).toBeEnabled();
  await fetch.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(confirmedBanner(page)).toBeVisible();
  await expect(fetch.getByText(CONFIRMED)).toHaveCount(0);
  await expect(fetch.getByRole('button', { name: 'Beim Großhandel abrufen', exact: true })).toBeVisible();
});

test('closing the article dialog drops the OMD draft it shows', async ({ page }) => {
  await openContractFixture(page, 'article-terms', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractArticleTermsOmdOffered = true;
    window.uiContractOmd.answers = true;
  });
  await page.getByRole('button', { name: 'Artikel mit Preisen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await dialog.getByRole('tab', { name: 'Preise', exact: true }).click();
  const fetch = dialog.getByRole('region', { name: 'Preis beim Großhandel' });
  await fetch.getByRole('button', { name: 'Beim Großhandel abrufen', exact: true }).click();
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
