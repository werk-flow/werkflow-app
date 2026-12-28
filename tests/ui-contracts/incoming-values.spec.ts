import { typeIntoDatePickerById } from '../golden/support/steps/shared';
import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { appFonts } from './app-fonts';

async function mount(page: Page, mode: 'standard' | 'pdf-scan' | 'mismatch', width = 1280) {
  await page.setViewportSize({ width, height: 820 });
  await page.addInitScript((value) => {
    window.recordMode = value;
  }, mode);
  const heading = {
    'pdf-scan': 'NL-204518.pdf',
    standard: 'Haustechnik Sonnenberg und Partner GmbH',
    mismatch: 'Handel Nord',
  }[mode];
  await openContractFixture(page, 'incoming-record', { stylesheet: true, extraCss: appFonts(), heading });
}
const clearCheck = 'Beträge passen zusammen, keine doppelte Rechnung gefunden.';
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));

async function refreshInvoice(page: Page, hidden?: boolean) {
  await page.evaluate((value) => {
    if (value !== undefined) window.invoiceHidden = value;
    window.recordMode = 'clean';
    window.invoiceRevision = 3;
    if (value !== undefined) window.dispatchEvent(new Event('ui-contract:route-refresh'));
    else window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  }, hidden);
}

for (const scenario of ['save', 'discard', 'return to a stale draft'])
  test('a scan waits for refreshed values after ' + scenario, async ({ page }) => {
    await mount(page, 'pdf-scan', 375);
    const font = (name: string) =>
      page.getByRole('heading', { name, exact: true }).evaluate((el) => getComputedStyle(el).font);
    expect(await font('Rechnungsdaten')).toEqual(await font('Original'));
    const main = page.getByRole('main');
    const form = main.locator('form');
    await expect(form.getByRole('combobox', { name: 'USt.-Satz' })).toHaveText('19 %');
    const regions = main.locator('[data-pattern-region="original"],[data-pattern-region="facts"]');
    const order = await regions.evaluateAll((els) => els.map((el) => el.getAttribute('data-pattern-region')));
    expect(order).toEqual(['original', 'facts']);
    await form.getByText('Werte speichern').click();
    await expect(form.getByText('Trage den Bruttobetrag ein.')).toBeVisible();
    expect(await writes(page)).toEqual([]);
    await form.getByLabel('Brutto').fill('119');
    const number = form.getByLabel('Rechnungsnummer');
    await number.fill('E-1');
    await typeIntoDatePickerById(form, 'issueDate', '2026-03-10');
    await form.getByRole('combobox', { name: 'Lieferant' }).click();
    await page.getByRole('button', { name: 'Neuen Lieferanten anlegen' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('Nord');
    await page.getByRole('button', { name: 'Übernehmen' }).click();
    await form.getByText('Werte speichern').click();
    await expectHeldWrite(page, 'review');
    await answerHeldWrite(page, scenario === 'save' ? null : 'stale_version');
    if (scenario === 'return to a stale draft') {
      await expect(form.getByText('Neu-3')).toBeVisible();
      await refreshInvoice(page);
      await expect(main.getByText(clearCheck)).toBeVisible();
      await refreshInvoice(page, true);
      await expect(number).toBeHidden();
      await refreshInvoice(page, false);
      await expect(number).toHaveValue('E-1');
      await page.getByRole('link', { name: 'Eingangsrechnungen' }).click();
      await page.getByRole('alertdialog').getByText('Verwerfen', { exact: true }).click();
      const requests = await page.evaluate(() => window.listNavigationContract.requests);
      expect(requests).toEqual(['http://localhost/rechnungen/eingang']);
      await refreshInvoice(page, true);
      await expect(page.getByRole('heading', { name: 'Handel Nord' })).toBeHidden();
      await refreshInvoice(page, false);
      await expect(page.getByRole('button', { name: 'Freigeben' })).toBeEnabled();
      return;
    }
    if (scenario === 'discard') {
      await form.getByText('Neue Fassung öffnen').click();
      await page.getByRole('alertdialog').getByText('Verwerfen und öffnen').click();
    } else await expect(page.getByRole('alert').getByText('Werte gespeichert.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ablehnen' })).toHaveCount(0);
    await expect(number).toBeDisabled();
    await expect(number).toHaveValue('E-1');
    await refreshInvoice(page);
    await expect(form).toHaveCount(0);
  });

test('a retry keeps edits, version and key across resizes and shows the new version', async ({ page }) => {
  await mount(page, 'mismatch');
  await page.getByRole('button', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  await expect(number).toHaveValue('NL-204518');
  await number.fill('E-2');
  await refreshInvoice(page);
  await expect(page.getByRole('main').getByText(clearCheck)).toBeVisible();
  await expect(number).toHaveValue('E-2');
  const save = page.getByRole('button', { name: 'Werte speichern' });
  await save.click();
  await expectHeldWrite(page, 'review');
  await page.getByRole('link', { name: 'Eingangsrechnungen' }).click();
  await expect(page.getByRole('button', { name: 'Verwerfen', exact: true })).toBeDisabled();
  await page.getByRole('alertdialog').getByText('Abbrechen').click();
  const competing = /Freigeben|Weitere Aktionen|Skonto bis bearbeiten/;
  await expect(page.getByRole('button', { name: competing })).toHaveCount(0);
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'save_failed');
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(number).toHaveValue('E-2');
  }
  await save.click();
  await expectHeldWrite(page, 'review', 'review');
  const [original, retry] = await writes(page);
  const edits = { invoiceNumber: 'E-2' };
  expect(original).toMatchObject({ version: 2, attemptKey: expect.any(String), edits });
  expect(retry).toEqual(original);
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('main').getByText('Neu-3')).toBeVisible();
  await expect(number).toHaveValue('E-2');
  await page.getByRole('button', { name: 'Neue Fassung öffnen' }).click();
  await expect(page.getByRole('alertdialog').getByText('Verwerfen und öffnen')).toBeVisible();
});

test('assignment names every duplicate and needs a reason before sending all ids', async ({ page }) => {
  await mount(page, 'standard');
  await page.getByRole('button', { name: 'Lieferant zuordnen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/DE999000637/)).toBeVisible();
  await expect(dialog.getByText(/GmbH \(neu\)/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Zuordnen', exact: true }).click();
  await expectHeldWrite(page, 'review');
  await answerHeldWrite(page, 'supplier_invoice_duplicate');
  await expect(dialog.getByRole('link', { name: 'Ansehen' })).toHaveCount(2);
  const accept = dialog.getByRole('button', { name: 'Trotzdem aufnehmen' });
  await accept.click();
  await expect(dialog.getByLabel('Grund')).toBeFocused();
  await dialog.getByLabel('Grund').fill('Zweite Lieferung');
  await accept.click();
  await expectHeldWrite(page, 'review', 'review');
  const invoiceIds = ['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002'];
  expect((await writes(page))[1]).toMatchObject({ duplicateOf: { invoiceIds, reason: 'Zweite Lieferung' } });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a discarded scan can be rejected without a values write', async ({ page }) => {
  await mount(page, 'pdf-scan');
  await page.getByLabel('Rechnungsnummer').fill('E-1');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('alertdialog').getByText('Verwerfen', { exact: true }).click();
  await expect(page.getByLabel('Rechnungsnummer')).toHaveValue('');
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Nie bestellt');
  await dialog.getByRole('button', { name: 'Ablehnen' }).click();
  await expectHeldWrite(page, 'reject');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('button', { name: 'Werte speichern' })).toHaveCount(0);
});
