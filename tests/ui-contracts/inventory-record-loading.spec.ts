import { expect, test } from '@playwright/test';
import { openContractFixture, nextStepPanel } from './open-fixture';

/** What each basket says about the order, under its title. */
const BASKET_STATES: Record<string, readonly [pill: string, note: string]> = {
  Warenkorb: ['Im Shop bestellt', 'Der Shop hat die Bestellung schon'],
  'Nicht bestellt': ['Nur Warenkorb', 'Noch nicht bestellt'],
  'Ohne Rückmeldung': ['Bestellung unklar', 'Shop hat nicht gesagt, ob bestellt wurde'],
};

for (const [record, words] of Object.entries(BASKET_STATES))
  test(`${record} says after loading what the shop knows about the order`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await openContractFixture(page, 'inventory-record-loading', { stylesheet: true });
    await page.getByRole('button', { name: record, exact: true }).click();
    await page.getByRole('button', { name: 'Anzeigen', exact: true }).click();
    await expect(
      nextStepPanel(page).getByRole('heading', { name: 'Nächster Schritt: Positionen prüfen', exact: true }),
    ).toBeVisible();
    for (const text of words)
      await expect(page.getByRole('main').getByText(text, { exact: true })).toBeVisible();
  });

/** After the takeover the order page is the only place left that says whether the shop ordered. */
for (const [record, words, never] of [
  ['Offene Bestellung', ['Bestellung nicht bestätigt', 'Frag beim Großhändler nach'], 'Noch nicht bestellt'],
  ['Verworfen', ['Was du im Shop bestellt hast, bleibt dort bestellt.'], 'ohne Bestellung'],
] as const)
  test(`${record} never claims that the shop did not order`, async ({ page }) => {
    await openContractFixture(page, 'inventory-record-loading', { stylesheet: true });
    await page.getByRole('button', { name: record, exact: true }).click();
    await page.getByRole('button', { name: 'Anzeigen', exact: true }).click();
    const main = page.getByRole('main');
    for (const text of words) await expect(main.getByText(text)).toBeVisible();
    await expect(main.getByText(never)).toHaveCount(0);
  });
