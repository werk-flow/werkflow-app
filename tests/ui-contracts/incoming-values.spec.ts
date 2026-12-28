import { expect, test, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { appFonts } from './app-fonts';

async function mount(page: Page, mode: Window['recordMode'], width = 1280) {
  await page.setViewportSize({ width, height: 820 });
  await page.addInitScript((value) => {
    window.recordMode = value;
  }, mode);
  await openContractFixture(page, 'incoming-record', {
    stylesheet: true,
    extraCss: appFonts(),
    heading:
      mode === 'standard'
        ? 'Haustechnik Sonnenberg und Partner GmbH'
        : mode === 'pdf-scan'
          ? 'NL-204518.pdf'
          : 'Handel Nord',
  });
}
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));

test('a scan starts after the original on phones and marks missing fields before writing', async ({
  page,
}) => {
  await mount(page, 'pdf-scan', 375);
  const form = page.getByRole('main').locator('form');
  await expect(form.getByRole('combobox', { name: 'USt.-Satz' })).toHaveText('19 %');
  expect(
    await page
      .getByRole('main')
      .locator('[data-pattern-region="original"],[data-pattern-region="facts"]')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-pattern-region'))),
  ).toEqual(['original', 'facts']);
  await form.getByText('Werte speichern').click();
  await expect(form.getByText('Trage den Bruttobetrag ein.')).toBeVisible();
  expect(await writes(page)).toEqual([]);
});

test('a correction keeps the draft, original version and key through a lost answer and shows a concurrent edit', async ({
  page,
}) => {
  await mount(page, 'mismatch');
  await page.getByRole('button', { name: 'Werte korrigieren' }).click();
  const number = page.getByLabel('Rechnungsnummer');
  await expect(number).toHaveValue('NL-204518');
  await number.fill('E-2');
  await page.evaluate(() => {
    window.recordMode = 'clean';
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  });
  await expect(
    page.getByRole('main').getByText('Beträge passen zusammen, keine doppelte Rechnung gefunden.'),
  ).toBeVisible();
  await expect(number).toHaveValue('E-2');
  const save = page.getByRole('button', { name: 'Werte speichern' });
  await save.click();
  await expectHeldWrite(page, 'review');
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'save_failed');
  await save.click();
  await expectHeldWrite(page, 'review', 'review');
  const [original, retry] = await writes(page);
  expect(original).toMatchObject({
    version: 2,
    attemptKey: expect.any(String),
    edits: { invoiceNumber: 'E-2' },
  });
  expect(retry).toEqual(original);
  await answerHeldWrite(page, 'stale_version');
  await expect(page.getByRole('main').getByText('Neu-3')).toBeVisible();
  await expect(number).toHaveValue('E-2');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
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
  expect((await writes(page))[1]).toMatchObject({
    duplicateOf: {
      invoiceIds: ['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002'],
      reason: 'Zweite Lieferung',
    },
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});
