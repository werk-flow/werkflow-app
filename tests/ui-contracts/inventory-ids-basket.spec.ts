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
