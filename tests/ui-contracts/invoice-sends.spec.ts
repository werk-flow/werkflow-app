import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, nextStepPanel, openContractFixture } from './open-fixture';

// The dialogs of an issued invoice (docs/features/commercial-and-finance.md, "Sending invoices"). A send names
// the attempts its dialog opened with, so an invoice a colleague sent meanwhile goes out again only after a
// second, deliberate press. Every dialog waits while the page's last read of the invoice failed.

const inputsOf = (page: Page, kind: string) =>
  page.evaluate(
    (name) => window.uiContractWrites.calls.filter((call) => call.kind === name).map((call) => call.input),
    kind,
  );
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.length);
const colleagueSends = (page: Page) => page.evaluate(() => window.uiContractDeliveryRefresh?.('resent'));

const REFUSED = /^Bei diesem Versuch wurde nichts versendet oder vermerkt\./;

async function openEmail(page: Page) {
  await openContractFixture(page, 'invoice-record-plain', {
    heading: 'RE-2037',
    stylesheet: true,
    extraCss: appFonts(),
  });
  await page.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, null);
  return page.getByRole('dialog', { name: 'Rechnung per E-Mail senden' });
}

for (const { refreshed, width } of [
  { refreshed: 'before the press', width: 1280 },
  { refreshed: 'after the refusal', width: 375 },
])
  test(`an invoice a colleague sent meanwhile goes out again only after a deliberate press, read ${refreshed}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    const dialog = await openEmail(page);
    await dialog.getByLabel('Betreff').fill('Deine Rechnung');
    const first = dialog.getByRole('button', { name: 'Senden', exact: true });
    const again = dialog.getByRole('button', { name: 'Trotzdem senden' });
    const added = dialog.getByRole('region', { name: 'Änderungen beim Versand' });
    if (refreshed === 'before the press') await colleagueSends(page);
    await expect(added, 'the page’s refresh turned the press into a deliberate one').toHaveCount(0);

    await first.dblclick();
    await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'sendInvoiceEmail');
    await answerHeldWrite(page, 'deliveries_changed');
    await expect(dialog.getByText(REFUSED)).toBeVisible();
    if (refreshed === 'after the refusal') await colleagueSends(page);
    await expect(added).toContainText('Manuell versendet: per Post am 26.11.');
    await expect(added, 'the sends the office had seen stand there too').not.toContainText(
      'erika.musterfrau',
    );
    await expect(added).toBeInViewport();
    await expect(again).toBeInViewport({ ratio: 1 });
    await expect(first).toHaveCount(0);
    await expect(dialog.getByLabel('Betreff')).toHaveValue('Deine Rechnung');

    // Neither a held Enter nor the second click of a double click confirms what nobody has read.
    await page.keyboard.press('Enter');
    await again.hover();
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    expect(await writes(page)).toBe(2);

    await again.click();
    await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'sendInvoiceEmail', 'sendInvoiceEmail');
    const [outdated, deliberate] = await inputsOf(page, 'sendInvoiceEmail');
    expect(outdated).toMatchObject({ shownAttempts: 1, subject: 'Deine Rechnung' });
    expect(deliberate).toEqual({ ...Object(outdated), shownAttempts: 2 });
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  });

test('a manual record beside a colleague’s needs a deliberate press too', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-unsent', { heading: 'RE-2037' });
  await nextStepPanel(page).getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Als manuell versendet markieren' });
  await dialog.getByLabel('Notiz').fill('per Bote');
  await colleagueSends(page);
  await dialog.getByRole('button', { name: 'Als versendet markieren' }).click();
  await expectHeldWrite(page, 'markInvoiceSentManually');
  await answerHeldWrite(page, 'deliveries_changed');
  await expect(dialog.getByRole('region', { name: 'Änderungen beim Versand' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Trotzdem vermerken' }).click();
  await expectHeldWrite(page, 'markInvoiceSentManually', 'markInvoiceSentManually');
  expect(await inputsOf(page, 'markInvoiceSentManually')).toMatchObject([
    { note: 'per Bote', shownAttempts: 0 },
    { note: 'per Bote', shownAttempts: 2 },
  ]);
});

test('a refused send whose deliveries cannot be read waits for them and stays an ordinary press', async ({
  page,
}) => {
  const dialog = await openEmail(page);
  const send = dialog.getByRole('button', { name: 'Senden', exact: true });
  await send.click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'sendInvoiceEmail');
  await answerHeldWrite(page, 'deliveries_changed');
  await page.evaluate(() => window.uiContractDeliveryRefresh?.('failed'));
  await expect(dialog.getByText('Die Angaben konnten nicht aktualisiert werden')).toBeVisible();
  await send.click();
  await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();
  expect(await writes(page)).toBe(2);
  await colleagueSends(page);
  await expect(dialog.getByRole('button', { name: 'Trotzdem senden' })).toBeEnabled();
});

/** Each dialog of the page: how it opens, what is typed, and the press that writes. */
const DIALOGS = [
  {
    kind: 'sendInvoiceEmail',
    open: (page: Page) => page.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click(),
    field: 'Betreff',
    text: 'Deine Rechnung',
    press: 'Senden',
  },
  {
    kind: 'markInvoiceSentManually',
    open: (page: Page) => page.getByRole('button', { name: 'Als manuell versendet markieren' }).click(),
    field: 'Notiz',
    text: 'per Bote',
    press: 'Als versendet markieren',
  },
  {
    kind: 'cancelInvoice',
    open: (page: Page) => page.getByRole('button', { name: 'Korrigieren', exact: true }).click(),
    field: 'Grund der Stornierung',
    text: 'Falsche Menge',
    press: 'Stornieren und Entwurf anlegen',
  },
  {
    kind: 'payment',
    open: (page: Page) => nextStepPanel(page).getByRole('button', { name: 'Zahlung erfassen' }).click(),
    field: 'Betrag',
    text: '100,00',
    press: 'Zahlung erfassen',
  },
  {
    kind: 'reverse',
    fixture: 'invoice-record-discounts',
    open: async (page: Page) => {
      const row = page
        .getByRole('region', { name: 'Zahlungen', exact: true })
        .getByRole('listitem')
        .filter({ hasText: '100,00' });
      await row.getByRole('button', { name: 'Aktionen öffnen' }).press('Enter');
      await page.getByRole('menuitem', { name: 'Zurücknehmen' }).press('Enter');
    },
    field: 'Grund',
    text: 'Falsche Rechnung',
    press: 'Zurücknehmen',
  },
];

for (const { kind, fixture = 'invoice-record-plain', open, field, text, press } of DIALOGS)
  test(`${kind} waits while the invoice could not be read again, and keeps what was typed`, async ({
    page,
  }) => {
    await openContractFixture(page, fixture, {
      heading: 'RE-2037',
      stylesheet: true,
      extraCss: appFonts(),
    });
    await open(page);
    const readsDefaults = kind === 'sendInvoiceEmail';
    if (readsDefaults) {
      await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
      await answerHeldWrite(page, null);
    }
    const dialog = page.getByRole('dialog');
    const input = dialog.getByLabel(field);
    await input.fill(text);
    await page.evaluate(() => window.uiContractRecordRead('failed'));
    await expect(dialog.getByText('Deine Eingaben bleiben erhalten.')).toBeVisible();
    const save = dialog.getByRole('button', { name: press, exact: true });
    await save.click();
    await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();
    expect(await writes(page), 'a write left from an outdated page').toBe(readsDefaults ? 1 : 0);
    await page.evaluate(() => window.uiContractRecordRead('same'));
    await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
    await expect(input).toHaveValue(text);
    await save.click();
    if (readsDefaults) await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', kind);
    else await expectHeldWrite(page, kind);
  });
