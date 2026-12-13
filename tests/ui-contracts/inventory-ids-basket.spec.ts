import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a basket line whose article does not fit its unit blocks the takeover, proposals go out with their article, and a database refusal marks its line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'ids-basket-takeover', { stylesheet: true });
  const main = page.getByRole('main');
  const first = page.getByRole('combobox', { name: 'Übernahme von Position 1', exact: true });
  const second = page.getByRole('combobox', { name: 'Übernahme von Position 2', exact: true });
  const submit = page.getByRole('button', { name: 'Bestellung übernehmen', exact: true });

  // Every line matches an article or a catalog row, so no wholesaler lookup is offered.
  await expect(main.getByRole('button', { name: 'Beim Großhandel nachschlagen', exact: true })).toHaveCount(
    0,
  );

  // The server proposes each line; no error shows before the first attempt.
  await expect(first).toHaveText(/Kupferrohr 15 mm \(über Lieferanten-Nr\.\)/);
  await expect(second).toHaveText(/Rohrschelle 15 mm \(über EAN\)/);
  await expect(
    main.getByText('Shop 4,27 € je Meter · Artikel 4,00 € je Meter (+6,8 %)', { exact: true }),
  ).toBeVisible();
  await expect(second).not.toHaveAttribute('aria-invalid', 'true');

  // The article's price belongs to the proposal: another choice shows the shop's price alone.
  await first.click();
  await page.getByRole('option', { name: 'Artikel wählen', exact: true }).click();
  await expect(main.getByText('Shop 4,27 € je Meter', { exact: true })).toBeVisible();
  await first.click();
  await page.getByRole('option', { name: 'Kupferrohr 15 mm (über Lieferanten-Nr.)', exact: true }).click();
  await expect(
    main.getByText('Shop 4,27 € je Meter · Artikel 4,00 € je Meter (+6,8 %)', { exact: true }),
  ).toBeVisible();

  await submit.click();
  await expect(
    main.getByText('Einheit passt nicht: Shop liefert Meter, Artikel zählt in Stück', { exact: true }),
  ).toBeVisible();
  await expect(second).toHaveAttribute('aria-invalid', 'true');
  await expect(first).not.toHaveAttribute('aria-invalid', 'true');
  await expect(second).toBeFocused();

  await second.click();
  await page.getByRole('option', { name: 'Nicht übernehmen', exact: true }).click();
  await expect(second).not.toHaveAttribute('aria-invalid', 'true');

  // Lines 3 and 4 go out with their EAN and catalog proposals' articles, so the action's schema accepts the
  // decisions and the stand-in database refuses line 1: the form names the reason, marks and focuses that
  // line, and stays usable.
  await submit.click();
  await expect(
    main.getByText('Bei einer Position passt die Einheit nicht zum Artikel.', { exact: true }),
  ).toBeVisible();
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  await expect(first).toBeFocused();
  await expect(submit).toBeEnabled();
});

test('a basket line nothing matches is looked up at the wholesaler: a refusal is retried, the takeover never waits, and after the confirm the line proposes the catalog article while the office’s other decision stays', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'ids-basket-omd', { stylesheet: true });
  const main = page.getByRole('main');
  const lookup = main.getByRole('region', { name: 'Unbekannte Artikelnummern' });
  const lookUp = lookup.getByRole('button', { name: 'Beim Großhandel nachschlagen', exact: true });
  const first = page.getByRole('combobox', { name: 'Übernahme von Position 1', exact: true });
  const second = page.getByRole('combobox', { name: 'Übernahme von Position 2', exact: true });
  await expect(lookup.getByText(/^1 Artikelnummer passt zu keinem Artikel/)).toBeVisible();
  await expect(second).toHaveText(/Artikel wählen/);

  // The office leaves line 1 out before it asks the wholesaler.
  await first.click();
  await page.getByRole('option', { name: 'Nicht übernehmen', exact: true }).click();

  // A refused lookup names its reason and leaves the button for another try.
  await lookUp.click();
  await expect(lookup.getByText('Dieser Großhandel ist für Preisabfragen nicht eingerichtet.')).toBeVisible();
  await expect(lookUp).toBeEnabled();

  // The retry is busy at once while the wholesaler answers, and the takeover stays usable.
  await page.evaluate(() => {
    window.uiContractOmd.answers = true;
    window.uiContractOmd.held = true;
  });
  await lookUp.click();
  await expect(lookUp).toHaveAttribute('aria-busy', 'true');
  await expect(main.getByRole('button', { name: 'Bestellung übernehmen', exact: true })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.uiContractOmd.release !== null)).toBe(true);
  await page.evaluate(() => window.uiContractOmd.release?.());

  // The preview names the found article with its price and the refused one with its reason.
  await expect(lookup.getByText('Kupferrohr 18 mm für Testanlagen', { exact: true })).toBeVisible();
  await expect(lookup.getByText('Nettopreis 123,45 € je 100 Meter', { exact: true })).toBeVisible();
  await expect(lookup.getByText('Den Artikel gibt es beim Großhandel nicht.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractOmd.baskets)).toEqual([
    '944c0000-0000-4000-8000-000000000001',
    '944c0000-0000-4000-8000-000000000001',
  ]);

  await lookup.getByRole('button', { name: 'In den Katalog übernehmen', exact: true }).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Übernommen. 155 Artikel stehen jetzt im Großhandelskatalog.' }),
  ).toBeVisible();
  await expect(second).toHaveText(/Kupferrohr 18 mm für Testanlagen \(aus dem Großhandelskatalog\)/);
  await expect(first).toHaveText(/Nicht übernehmen/);
  await expect(lookup).toHaveCount(0);
});
