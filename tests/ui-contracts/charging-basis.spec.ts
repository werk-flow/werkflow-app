import { expect, test, type Locator, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const openDialog = async (page: Page): Promise<Locator> => {
  await openContractFixture(page, 'charging-basis');
  await expect(visibleText(page, 'Keine Abrechnungsgrundlage erfasst.')).toBeVisible();
  await page.getByRole('button', { name: 'Abrechnungsgrundlage erfassen', exact: true }).click();
  return page.getByRole('dialog', { name: 'Abrechnungsgrundlage erfassen' });
};

const choose = async (page: Page, dialog: Locator, field: string, option: string) => {
  await dialog.getByRole('combobox', { name: field }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

const fillFestpreis = async (page: Page, dialog: Locator) => {
  await choose(page, dialog, 'Abrechnung', 'Festpreis');
  await dialog.getByRole('textbox', { name: 'Festpreis netto' }).fill('480,00');
  await dialog.getByRole('textbox', { name: 'Was der Festpreis umfasst' }).fill('Spülkasten tauschen');
  await dialog.getByRole('textbox', { name: 'Beauftragt von' }).fill('Erika Musterfrau');
  await choose(page, dialog, 'Beauftragt per', 'Telefon');
};

const savedBanner = (page: Page) =>
  page
    .getByRole('alert', { includeHidden: true })
    .filter({ hasText: 'Die Abrechnungsgrundlage ist erfasst.' });

test('a save without kind, ordering person and channel marks the fields, focuses the first and sends nothing', async ({
  page,
}) => {
  const dialog = await openDialog(page);
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(dialog.getByText('Wähle, wie abgerechnet wird.')).toBeVisible();
  await expect(dialog.getByText('Trag ein, wer beauftragt hat.')).toBeVisible();
  await expect(dialog.getByText('Wähle, wie beauftragt wurde.')).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Abrechnung' })).toBeFocused();
  await expect(save).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

// The save holds the dialog with every field disabled; a refusal keeps the values and the retry key;
// an accepted save stays pending until the page's render shows the version, then closes with the banner.
test('a save holds the dialog, keeps its values after a refusal and closes once the page shows the version', async ({
  page,
}) => {
  const dialog = await openDialog(page);
  await fillFestpreis(page, dialog);
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  const amount = dialog.getByRole('textbox', { name: 'Festpreis netto' });
  await save.click();
  await expectHeldWrite(page, 'recordWorkChargingBasis');
  await expect(save).toBeDisabled();
  await expect(amount).toBeDisabled();
  await expect(dialog.getByRole('textbox', { name: 'Beauftragt von' })).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    target: { targetType: 'job', targetId: 'contract-job' },
    expectedVersion: 0,
    reason: '',
    orderedByName: 'Erika Musterfrau',
    orderedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    orderChannel: 'telefon',
    note: '',
    basis: { kind: 'festpreis', fixedPriceCents: 48_000, fixedPriceText: 'Spülkasten tauschen' },
    skontoTiers: [],
    attemptKey: expect.any(String),
  });

  await answerHeldWrite(page, 'prices_changed');
  await expect(
    dialog.getByText('Preise oder Kundenkonditionen haben sich gerade geändert. Speichere noch einmal.'),
  ).toBeVisible();
  await expect(amount).toHaveValue('480,00');
  await expect(amount).toBeEnabled();
  await expect(save).toBeEnabled();
  await expect(savedBanner(page)).toHaveCount(0);

  // The same values keep their retry key: the refused call stored nothing under it.
  await save.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  const keys = await page.evaluate(() =>
    window.uiContractWrites.calls.map((call) =>
      typeof call.input === 'object' && call.input !== null && 'attemptKey' in call.input
        ? call.input.attemptKey
        : null,
    ),
  );
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  await answerHeldWrite(page, null);
  // Accepted, but the page does not show the version yet: the dialog stays pending.
  await expect(dialog).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(savedBanner(page)).toHaveCount(0);

  await page.evaluate(() => window.landChargingBasisRender?.());
  await expect(dialog).toHaveCount(0);
  await expect(savedBanner(page)).toBeVisible();
  await expect(visibleText(page, 'Festpreis 480,00 € netto')).toBeVisible();
  const basis = page.getByRole('region', { name: 'Abrechnungsgrundlage', exact: true });
  const review = basis.getByRole('link', { name: 'Abrechnung prüfen', exact: true });
  await expect(review).toBeVisible();
  await expect(review).toHaveAttribute('href', '/auftraege/abrechnung/auftrag/contract-job');
  const bill = basis.getByRole('button', { name: 'Alles Offene abrechnen', exact: true });
  await expect(bill).toBeVisible();
  await expect(bill).toBeEnabled();
  await expect(visibleText(page, 'Skonto für Anzahlung: 2 % Skonto bei 20 % Anzahlung.')).toBeVisible();
});

// A change starts from the recorded version's tiers, so a new version never drops them unseen; a share
// that does not read marks its field and focuses it; the save sends the tiers as changed.
test('a change starts from the recorded tiers, marks a share that does not read and sends the changed tiers', async ({
  page,
}) => {
  await openContractFixture(page, 'charging-basis');
  await page.evaluate(() => window.landChargingBasisRender?.());
  await page.getByRole('button', { name: 'Ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Abrechnungsgrundlage ändern' });
  const share = dialog.getByRole('textbox', { name: 'Anzahlung in %' });
  await expect(share).toHaveValue('20');
  await expect(dialog.getByRole('textbox', { name: 'Skonto in %' })).toHaveValue('2');
  await fillFestpreis(page, dialog);
  await dialog.getByRole('textbox', { name: 'Grund der Änderung' }).fill('Kunde zahlt mehr an');
  await share.fill('viel');
  await dialog.getByRole('textbox', { name: 'Skonto in %' }).fill('1,5');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(
    dialog.getByText('Gib einen Prozentsatz von 0,01 bis 100 an, zum Beispiel 20 oder 2,5.'),
  ).toBeVisible();
  await expect(share).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await share.fill('10');
  await save.click();
  await expectHeldWrite(page, 'recordWorkChargingBasis');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedVersion: 1,
    reason: 'Kunde zahlt mehr an',
    skontoTiers: [{ prepaymentShareBasisPoints: 1000, skontoBasisPoints: 150 }],
  });
});

test('a change of a recorded version asks for its reason', async ({ page }) => {
  await openContractFixture(page, 'charging-basis');
  await page.evaluate(() => window.landChargingBasisRender?.());
  await page.getByRole('button', { name: 'Ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Abrechnungsgrundlage ändern' });
  await fillFestpreis(page, dialog);
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog.getByText('Gib den Grund der Änderung an.')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Grund der Änderung' })).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});
