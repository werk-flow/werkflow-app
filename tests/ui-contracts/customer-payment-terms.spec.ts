import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { expectRow } from './form-row';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const openDialog = async (page: Page) => {
  await openContractFixture(page, 'customer-payment-terms');
  return openOwnTerms(page);
};

const openOwnTerms = async (page: Page) => {
  await page.getByRole('button', { name: 'Zahlungsbedingungen ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Zahlungsbedingungen' });
  await dialog.getByRole('checkbox', { name: /Eigene Zahlungsbedingungen/ }).click();
  return dialog;
};

const settling = (page: Page) =>
  // The open dialog hides the page from the accessibility tree; the spinner is there all the same.
  page.getByRole('status', { name: 'Zahlungsbedingungen werden aktualisiert', includeHidden: true });

test('a Skonto past the Zahlungsziel marks its field and sends nothing', async ({ page }) => {
  const dialog = await openDialog(page);
  // Own terms start empty: no value of the Einstellungen becomes the customer's unseen.
  await expect(dialog.getByRole('textbox', { name: 'Zahlungsziel in Tagen' })).toHaveValue('');
  await dialog.getByRole('textbox', { name: 'Zahlungsziel in Tagen' }).fill('14');
  await dialog.getByRole('textbox', { name: 'Skonto in %' }).fill('2');
  await dialog.getByRole('textbox', { name: 'Skontofrist in Tagen' }).fill('20');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(
    dialog.getByText('Gib die Skontofrist in Tagen an, höchstens bis zum Zahlungsziel.'),
  ).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Skontofrist in Tagen' })).toBeFocused();
  await expect(save).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

// A save holds the dialog; a refusal keeps the typed values and waits for no refresh; an accepted
// save closes the dialog and the section settles once the page's render carries the new terms.
test('the three terms share a row on desktop and stack on phones', async ({ page }) => {
  await openContractFixture(page, 'customer-payment-terms', { stylesheet: true });
  for (const [width, layout] of [
    [1280, 'side by side'],
    [375, 'stacked'],
  ] as const) {
    await page.setViewportSize({ width, height: 812 });
    const dialog = await openOwnTerms(page);
    await expectRow(
      ['Zahlungsziel in Tagen', 'Skonto in %', 'Skontofrist in Tagen'].map((name) =>
        dialog.getByRole('textbox', { name }),
      ),
      layout,
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('a save holds the dialog, keeps its values after a refusal and settles once the page shows the terms', async ({
  page,
}) => {
  const dialog = await openDialog(page);
  const due = dialog.getByRole('textbox', { name: 'Zahlungsziel in Tagen' });
  await due.fill('30');
  await dialog.getByRole('textbox', { name: 'Skonto in %' }).fill('2');
  await dialog.getByRole('textbox', { name: 'Skontofrist in Tagen' }).fill('10');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expectHeldWrite(page, 'saveCustomerPaymentTerms');
  await expect(save).toBeDisabled();
  await expect(due).toBeDisabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    clientId: 'contract-client',
    expectedVersion: 1,
    terms: { paymentDueDays: 30, discountDays: 10, discountBasisPoints: 200 },
  });

  await answerHeldWrite(page, 'stale_version');
  await expect(dialog.getByText(/Jemand hat die Zahlungsbedingungen inzwischen geändert/)).toBeVisible();
  await expect(due).toHaveValue('30');
  await expect(save).toBeEnabled();
  await expect(settling(page)).toHaveCount(0);

  await save.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await expect(settling(page)).toBeVisible();
  await page.getByRole('button', { name: 'Seite aktualisieren', exact: true }).click();
  await expect(visibleText(page, '30 Tage, 2 % Skonto in 10 Tagen')).toBeVisible();
  await expect(settling(page)).toHaveCount(0);
});

// A refresh that fails to read the terms while the dialog is open keeps the dialog and the typed values;
// the card behind it shows the read error.
test('a failed refresh keeps the open dialog and its typed values', async ({ page }) => {
  const dialog = await openDialog(page);
  const due = dialog.getByRole('textbox', { name: 'Zahlungsziel in Tagen' });
  await due.fill('30');
  await page.evaluate(() => window.uiContractFailPaymentTermsRefresh?.());
  await expect(
    visibleText(page, 'Die Zahlungsbedingungen dieses Kunden konnten nicht geladen werden'),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(due).toHaveValue('30');
});
