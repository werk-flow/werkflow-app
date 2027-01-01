import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { switchScheme } from '../../lib/testing/scheme';
import { expectNoAxeViolations } from '../audit/support/axe';
import { appFonts } from './app-fonts';
import type { RecordExample } from './invoice-record-boundaries';
import {
  answerHeldWrite,
  expectHeldWrite,
  nextStepPanel,
  openContractFixture,
  openHydrationFixture,
} from './open-fixture';

/** What the held writes of one kind carried, in order. */
const heldInputs = (page: Page, kind: string) =>
  page.evaluate(
    (name) => window.uiContractWrites.calls.filter((call) => call.kind === name).map((call) => call.input),
    kind,
  );

// The invoice page (docs/features/commercial-and-finance.md, "Invoice drafts" and "Issuing"): an
// issued invoice shows what it says, so a catalog line whose price read answers after another
// session issued the invoice adds nothing to it.
test('a catalog line that answers after the invoice was issued adds no line to the issued invoice', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-editor');
  const names = page.getByRole('textbox', { name: 'Bezeichnung' });
  await expect(names).toHaveCount(1);

  await page.getByRole('combobox', { name: 'Leistung übernehmen' }).click();
  await expect.poll(() => page.evaluate(() => window.optionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.optionContract.resolve(0, [
      { value: '97000000-0000-4000-8000-000000000007', label: 'L-7 · Monteurstunde' },
    ]),
  );
  await page.getByRole('option', { name: 'L-7 · Monteurstunde' }).click();
  await expectHeldWrite(page, 'readInvoiceLineSource');

  await page.evaluate(() => window.uiContractInvoiceIssuedElsewhere?.());
  await expect(page.getByRole('combobox', { name: 'Leistung übernehmen' })).toHaveCount(0);
  await answerHeldWrite(page, null);

  await expect(names).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Positionen' }).getByRole('listitem')).toHaveText([
    /Heizkörper tauschen/,
  ]);
  await expect(textInDom(page, 'Monteurstunde')).toHaveCount(0);
});

// The server sends the draft's fields before their script has loaded. Once it takes over, React puts the
// stored values back and drops what was typed until then.
test('a draft takes no text before its script has loaded, and saves what is typed after', async ({
  page,
}) => {
  await openHydrationFixture(page, 'invoice-editor-hydration');
  const order = page.getByLabel('Bestellnummer des Kunden');
  await expect(order).toBeVisible();
  await order.click({ force: true });
  await page.keyboard.type('BE-1');
  await expect(order).toHaveValue('');
  await page.evaluate(() => window.uiContractHydrateEditor?.());
  await order.click();
  await page.keyboard.type('BE-2');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'saveInvoiceDraft');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    terms: { orderReference: 'BE-2' },
  });
});

for (const width of [375, 1280]) {
  test(`at ${width} px the invoice starts with the preset customer and keeps the job when the kind changes`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'invoice-editor', { stylesheet: true });
    const opener = page.getByRole('button', { name: 'Rechnung erstellen' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Rechnung erstellen' });
    const customer = dialog.getByRole('combobox', { name: 'Kunde' });
    await expect(customer).toBeFocused();
    await expect(customer).toContainText('Hausverwaltung Lindenhof');
    await expect
      .poll(() =>
        page.evaluate(() => window.optionContract.requests.find((request) => request.kind === 'jobs')),
      )
      .toMatchObject({
        selectedIds: ['job-1'],
        purpose: 'invoice-work',
        clientId: '94000000-0000-4000-8000-000000000001',
      });
    await page.evaluate(() => {
      const { requests, resolve } = window.optionContract;
      const index = requests.findIndex((request) => request.kind === 'jobs');
      resolve(
        index,
        [],
        [{ value: 'job-1', label: 'Wartung Gastherme', clientId: requests[index]?.clientId ?? null }],
      );
    });
    const kind = dialog.getByRole('combobox', { name: 'Art', exact: true });
    const workKind = dialog.getByRole('combobox', { name: 'Abrechnen für' });
    const job = dialog.getByRole('combobox', { name: 'Auftrag', exact: true });
    await expect(job).toContainText('Wartung Gastherme');
    const [clientBox, kindBox, workBox, jobBox] = await Promise.all(
      [customer, kind, workKind, job].map((control) => control.boundingBox()),
    );
    if (!clientBox || !kindBox || !workBox || !jobBox) throw new Error('All four fields must be visible');
    expect(clientBox.width).toBe(jobBox.width);
    expect(kindBox.y).toBeGreaterThan(clientBox.y + clientBox.height);
    expect(jobBox.y).toBeGreaterThan(workBox.y + workBox.height);
    if (width === 375) expect(workBox.y).toBeGreaterThan(kindBox.y + kindBox.height);
    else {
      expect(workBox.y).toBe(kindBox.y);
      expect(workBox.x - kindBox.x - kindBox.width).toBe(24);
    }
    await kind.click();
    await page.getByRole('option', { name: 'Abschlagsrechnung', exact: true }).click();
    await expect(job).toContainText('Wartung Gastherme');
    await expect(customer).toContainText('Hausverwaltung Lindenhof');
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
  });
}

// Einstellungen → Rechnungen ("Invoice settings"): a year-based series restarts at 1 each Berlin
// year. A series' form read before New Year's midnight shows the new year's read after a refresh,
// so last year's next number never saves into the new year.
test('a settings read in a new Berlin year replaces the text read in the old one', async ({ page }) => {
  await openContractFixture(page, 'invoice-settings');
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const nextNumber = page.getByRole('textbox', { name: 'Nächste Nummer' });
  await expect(nextNumber).toHaveValue('57');
  await nextNumber.fill('58');

  await page.evaluate(() => window.uiContractInvoiceSettingsNewYear?.());
  await expect(visibleText(page, 'RE-2038-001')).toBeVisible();
  await expect(nextNumber).toHaveValue('1');

  await page.getByRole('button', { name: 'Nummernkreis speichern', exact: true }).click();
  await expect(visibleText(page, 'Es gibt keine Änderungen zu speichern.')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
});

// „Nummernkreis je Rechnungsart“ under Einstellungen → Rechnungen ("Invoice settings"): a kind's series
// chosen but not yet saved stays while the page renders a newer read with another series added.
test('a kind series chosen but not saved stays when another series is added', async ({ page }) => {
  await openContractFixture(page, 'invoice-settings');
  await page.evaluate(() => window.uiContractInvoiceSeriesAdded?.());
  const rechnung = page.getByRole('combobox', { name: 'Rechnung', exact: true });
  await rechnung.click();
  await page.getByRole('option', { name: 'Kundendienst 1' }).click();
  await expect(rechnung).toHaveText('Kundendienst 1');

  await page.evaluate(() => window.uiContractInvoiceSeriesAdded?.());
  await expect(visibleText(page, 'KD2-2037-057')).toBeVisible();
  await expect(rechnung).toHaveText('Kundendienst 1');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
});

// An issued invoice is a record (docs/features/commercial-and-finance.md). It states every figure and sentence
// of the invoice. The phone's list and the desktop's table each name every line: one of them is always hidden.
type Position = {
  name: string;
  quantity: string;
  price: string;
  rate: string;
  net: string;
  details?: string;
};
const POSITIONS: readonly Position[] = [
  {
    name: 'Monteurstunde',
    quantity: '3,5 Std',
    price: '74,00 €',
    rate: '19 %',
    net: '259,00 €',
    details: 'Heizkörper im Dachgeschoss getauscht und entlüftetAus Leistung L-7 · MonteurstundeArchiviert',
  },
  { name: 'Rohrschelle', quantity: '20 Stk', price: '134,50 € je 100', rate: '19 %', net: '26,90 €' },
  {
    name: 'Fachbuch zur Bedienung der Heizungsanlage',
    quantity: '1 Stk',
    price: '50,00 €',
    rate: '7 %',
    net: '50,00 €',
  },
];
const TOTALS = [
  'Summe netto335,90 €',
  'USt. 19 % auf 285,90 €54,32 €',
  'USt. 7 % auf 50,00 €3,50 €',
  'Gesamt brutto393,72 €',
];
const PARTIES = [
  'KundeFamilie Sommer',
  'RechnungsempfängerHausverwaltung Lindenhof GmbHHofweg 1, 10117 Berlin',
];
const WORK = 'Abrechnen fürAuftrag AUF-2037-001 · Heizkörper tauschen';
const DUE = 'Zahlungsziel14 Tage';
const REFERENCES = 'Bestell-Nr.BE-4711ReferenzKST-900';
const TERMS = [
  `Leistung und ZahlungLeistung02.11.2037 bis 06.11.2037${DUE}${REFERENCES}`,
  'EinleitungVielen Dank für den Auftrag. Wir berechnen die folgenden Leistungen:',
  'SchlusstextBitte überweise den Betrag auf das unten genannte Konto.',
];
const FILED = 'Das Original ist abgelegt und wird zehn Jahre aufbewahrt.';
const INSTALMENTS = [
  'Anzahlungsrechnung RE-2037-031vom 15.09.2037netto 3.000,00 € · USt. 19 % 570,00 €',
  'Abschlagsrechnung RE-2037-032vom 15.10.2037netto 2.500,00 € · USt. 19 % 475,00 €',
];
const WHOLE_BATHROOM: Position = {
  name: 'Badsanierung komplett',
  quantity: '1 psch',
  price: '10.000,00 €',
  rate: '19 %',
  net: '10.000,00 €',
};
/** What each page says, and what it must not say. */
const ISSUED: {
  example: RecordExample;
  says: string[];
  positions: readonly Position[];
  without?: string[];
}[] = [
  {
    example: 'plain',
    says: ['Ausgestellt am 20.11.2037.', FILED, ...PARTIES, WORK, ...TOTALS, ...TERMS],
    positions: POSITIONS,
  },
  {
    example: 'correction',
    says: [
      'Beleg ausstehend.',
      'Die Rechnung ist am 23.11.2037 ausgestellt, ihr Original ist aber noch nicht abgelegt. Erstelle es jetzt; Nummer und Inhalt bleiben gleich.',
      '21.11.2037Rechnung RE-2037-201',
      '22.11.2037Stornorechnung RE-2037-202',
      '23.11.2037Korrektur RE-2037-203diese Rechnung',
      ...PARTIES,
      WORK,
      ...TOTALS,
      ...TERMS,
    ],
    positions: POSITIONS,
  },
  {
    example: 'instalment',
    says: [
      'Ausgestellt für Auftrag AUF-2037-001 · Heizkörper tauschen:',
      'Anzahlungsrechnung RE-2037-031Storniertvom 15.09.2037netto 3.000,00 € · brutto 3.570,00 €',
      'Abschlagsrechnung RE-2037-032Ausgestelltvom 15.10.2037netto 335,90 € · brutto 393,72 €',
      'Die 2 ältesten von 3 Rechnungen sind aufgeführt.',
      ...PARTIES,
      WORK,
      ...TOTALS,
      ...TERMS,
    ],
    positions: POSITIONS,
  },
  {
    example: 'orphan',
    says: [
      'Abrechnen fürOhne Bezug',
      'Der Auftrag oder das Projekt dieser Rechnung wurde gelöscht. Seine Anzahlungen und Abschläge lassen sich hier nicht mehr zeigen.',
      ...PARTIES,
      ...TOTALS,
      ...TERMS,
    ],
    positions: POSITIONS,
  },
  {
    example: 'final',
    says: [
      'KundeFamilie Sommer',
      'RechnungsempfängerFamilie Sommer',
      WORK,
      'Leistung und ZahlungLeistung02.11.2037Zahlungsziel14 Tage',
      'Summe netto10.000,00 €',
      'USt. 19 % auf 10.000,00 €1.900,00 €',
      'Gesamt brutto11.900,00 €',
      'Von der Gesamtleistung abgezogen, wie ausgestellt:',
      '2 % auf 10.000,00 € netto · USt. 19 %-200,00 €',
      'Abgezogen mit ihrer Umsatzsteuer, wie ausgestellt:',
      ...INSTALMENTS,
      'Gesamtleistung netto10.000,00 €',
      'abzüglich Skonto für Anzahlung-200,00 €',
      'Gesamtleistung brutto nach Skonto11.662,00 €',
      'abzüglich Anzahlungen und Abschläge-6.545,00 €',
      'darin Umsatzsteuer817,00 €',
      'Zu zahlen5.117,00 €',
      'noch nicht ausgestelltKorrektur ohne Nummer',
    ],
    positions: [WHOLE_BATHROOM],
  },
  // A Storno and a credit ask for no money, as their PDF says, so no term names a day to pay by.
  {
    example: 'storno',
    says: [
      'KundeFamilie Sommer',
      'RechnungsempfängerFamilie Sommer',
      WORK,
      'Leistung und ZahlungLeistung02.11.2037',
      'Summe netto-10.000,00 €',
      'USt. 19 % auf -10.000,00 €-1.900,00 €',
      'Gesamt brutto-11.900,00 €',
      'Die stornierte Schlussrechnung zog dieses Skonto ab; die Stornorechnung hebt es mit der Gesamtleistung auf:',
      '2 % auf 10.000,00 € netto · USt. 19 %-200,00 €',
      'Die stornierte Schlussrechnung zog diese Rechnungen mit ihrer Umsatzsteuer ab; die Stornorechnung hebt die Gesamtleistung und die Abzüge auf:',
      ...INSTALMENTS,
      'Gesamtleistung netto-10.000,00 €',
      'Skonto für Anzahlung200,00 €',
      'Gesamtleistung brutto nach Skonto-11.662,00 €',
      'Anzahlungen und Abschläge6.545,00 €',
      'darin Umsatzsteuer-817,00 €',
      'Betrag der Stornorechnung-5.117,00 €',
      'Grund der Stornierung: Falsche Menge abgerechnet',
    ],
    positions: [{ ...WHOLE_BATHROOM, quantity: '-1 psch', net: '-10.000,00 €' }],
    without: ['Zahlungsziel', 'Einleitung', 'Schlusstext'],
  },
  {
    example: 'credit',
    says: [
      ...PARTIES,
      WORK,
      `Leistung und ZahlungLeistung02.11.2037 bis 06.11.2037${REFERENCES}`,
      'Summe netto-26,90 €',
      'USt. 19 % auf -26,90 €-5,11 €',
      'Gesamt brutto-32,01 €',
      ...TERMS.slice(1),
    ],
    positions: [
      { name: 'Rohrschelle', quantity: '-20 Stk', price: '134,50 € je 100', rate: '19 %', net: '-26,90 €' },
    ],
    without: ['Zahlungsziel', 'Skonto'],
  },
];

for (const { example, says, positions, without = [] } of ISSUED) {
  test(`an issued invoice keeps every figure and sentence, and has no field: ${example}`, async ({
    page,
  }) => {
    await openContractFixture(page, `invoice-record-${example}`, { heading: 'RE-2037' });
    const main = page.getByRole('main');
    const text = ((await main.textContent()) ?? '').replace(/\s+/g, ' ');
    expect(says.filter((part) => !text.includes(part))).toEqual([]);
    expect(without.filter((part) => text.includes(part))).toEqual([]);
    await expect(main.getByRole('textbox')).toHaveCount(0);

    const section = page.getByRole('region', { name: 'Positionen', exact: true });
    await expect(section.locator('li[data-slot="list-row"]:not([data-press-feedback])')).toHaveCount(
      positions.length,
    );
    await expect(section.getByRole('listitem')).toHaveText(
      positions.map(
        (line, index) =>
          `${index + 1}. ${line.name}${line.net}${line.quantity} · ${line.price} · USt. ${line.rate}${line.details ?? ''}`,
      ),
    );
    await expect(section.getByRole('cell')).toHaveText(
      positions.flatMap((line, index) => [
        String(index + 1),
        `${line.name}${line.details ?? ''}`,
        line.quantity,
        line.price,
        line.rate,
        line.net,
      ]),
    );
  });
}

// Who may correct, cancel and send is the server's answer; the page offers no more than that.
test('an issued invoice offers only the steps its caller may take', async ({ page }) => {
  const button = (name: string) => page.getByRole('main').getByRole('button', { name, exact: true });
  await openContractFixture(page, 'invoice-record-plain', { heading: 'RE-2037' });
  await expect(button('Korrigieren')).toBeVisible();
  await button('Weitere Aktionen').click();
  await page.getByRole('menuitem', { name: 'Stornieren', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Rechnung RE-2037-101 stornieren?' });
  await dialog.getByRole('textbox').fill('Falsche Menge abgerechnet');
  await dialog.getByRole('button', { name: 'Stornorechnung ausstellen' }).click();
  await expectHeldWrite(page, 'cancelInvoice');
  // A deleted work leaves the correction nothing to bill.
  await openContractFixture(page, 'invoice-record-orphan', { heading: 'RE-2037' });
  await expect(button('Korrigieren')).toHaveCount(0);
  await expect(button('Weitere Aktionen')).toBeVisible();
  await openContractFixture(page, 'invoice-record-final-unsent', { heading: 'RE-2037' });
  await expect(visibleText(page, 'Die Rechnung wurde storniert, bevor sie rausging.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
});

test('another cancel after a lost answer leads to the first Stornorechnung', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-plain', { heading: 'RE-2037' });
  await page.getByRole('button', { name: 'Korrigieren', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const submit = dialog.getByRole('button', { name: 'Stornieren und Entwurf anlegen' });
  await dialog.getByRole('textbox').fill('Menge falsch');
  await submit.click();
  await expectHeldWrite(page, 'cancelInvoice');
  await answerHeldWrite(page, 'lost');
  await expect(dialog.getByRole('alert')).toContainText('Bitte versuche es erneut.');
  // Closing the dialog and choosing the other action still names the first request.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('main').getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Stornieren', exact: true }).click();
  await dialog.getByRole('textbox').fill('Preis falsch');
  await dialog.getByRole('button', { name: 'Stornorechnung ausstellen' }).click();
  await expectHeldWrite(page, 'cancelInvoice', 'cancelInvoice');
  const [first, second] = await heldInputs(page, 'cancelInvoice');
  expect(first).toMatchObject({ attemptKey: expect.any(String), reason: 'Menge falsch', correct: true });
  if (!first || typeof first !== 'object') throw new Error('Missing first cancellation request');
  expect(second).toEqual({ ...first, reason: 'Preis falsch', correct: false });
  await answerHeldWrite(page, 'attempt_changed');
  await expect(dialog).toHaveCount(0);
  const banner = page.getByRole('alert');
  await expect(banner).toContainText('Die Stornorechnung wurde mit deinen ersten Angaben ausgestellt.');
  await expect(banner).toContainText('Deine Änderungen wurden nicht übernommen.');
  await banner.getByRole('button', { name: 'Stornorechnung öffnen' }).click();
  await expect(page).toHaveURL(/\/rechnungen\/96000000-0000-4000-8000-000000000102$/);
});

// A confirmed delivery makes room for payment.
test('an invoice asks for its first send before payment', async ({ page }) => {
  const steps = nextStepPanel(page).getByRole('button');
  await openContractFixture(page, 'invoice-record-unsent', { heading: 'RE-2037' });
  await expect(steps).toHaveText(['Per E-Mail senden', 'Als manuell versendet markieren']);
  await expect(page.getByRole('heading', { name: 'Versand', exact: true })).toHaveCount(0);
  await nextStepPanel(page).getByRole('button', { name: 'Per E-Mail senden' }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, 'load_failed');
  await expect(
    nextStepPanel(page).getByText('Die Versandvorschläge konnten nicht geladen werden'),
  ).toBeVisible();
});

// A channel the page could not read claims no e-mail.
for (const name of ['unsent-post', 'unsent-unknown'] as const)
  test(`the first send of ${name} claims no e-mail`, async ({ page }) => {
    await openContractFixture(page, `invoice-record-${name}`, { heading: 'RE-2037' });
    await expect(nextStepPanel(page).getByRole('button')).toHaveText([
      'Versand vorbereiten',
      'Als manuell versendet markieren',
    ]);
  });

for (const name of ['plain', 'sends-unread'] as const)
  test(`the send history of ${name} leaves the first send behind`, async ({ page }) => {
    await openContractFixture(page, `invoice-record-${name}`, { heading: 'RE-2037' });
    await expect(page.getByRole('heading', { name: 'Versand', exact: true })).toBeVisible();
    await expect(nextStepPanel(page).getByRole('button')).toHaveCount(name === 'plain' ? 1 : 0);
    await expect(visibleText(page, 'Der Versand konnte nicht geladen werden')).toHaveCount(
      name === 'plain' ? 0 : 1,
    );
  });

// The next step goes with the first send, and with it the button that opened the dialog.
test('after the first send the keyboard stands on the button that sends again', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-unsent', { heading: 'RE-2037' });
  await nextStepPanel(page).getByRole('button', { name: 'Als manuell versendet markieren' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Als manuell versendet markieren' });
  await dialog.getByRole('button', { name: 'Als versendet markieren' }).press('Enter');
  await expectHeldWrite(page, 'markInvoiceSentManually');
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  // The page reads again a while after the dialog closed and the focus went back.
  await page.evaluate(async () => {
    for (let frame = 0; frame < 20; frame += 1) await new Promise(requestAnimationFrame);
  });
  await page.evaluate(() => window.uiContractDeliveryRefresh?.());
  await expect(nextStepPanel(page)).toContainText('Zahlung erfassen');
  await expect(
    page
      .getByRole('region', { name: 'Versand', exact: true })
      .getByRole('button', { name: 'Als manuell versendet markieren' }),
  ).toBeFocused();
});

const refreshDeliveries = (page: Page, read?: 'failed' | 'cancelled') =>
  page.evaluate((answer) => window.uiContractDeliveryRefresh?.(answer), read);

// One attempt key is one send. A dialog that a failed refresh closed would come back with a new key, and
// the press after an unclear answer would send the invoice a second time (Tier 2).
for (const refresh of ['before', 'after'] as const) {
  test(`an email pressed again is the same send, with „Versand“ unread ${refresh} the unclear answer`, async ({
    page,
  }) => {
    await openContractFixture(page, 'invoice-record-plain', { heading: 'RE-2037' });
    await page.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click();
    await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
    await answerHeldWrite(page, null);
    const dialog = page.getByRole('dialog', { name: 'Rechnung per E-Mail senden' });
    const subject = dialog.getByLabel('Betreff');
    await subject.fill('Deine Rechnung');
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'sendInvoiceEmail');
    const unread = async () => {
      await refreshDeliveries(page, 'failed');
      await expect(textInDom(page, 'Der Versand konnte nicht geladen werden')).toHaveCount(1);
      // The warning about the earlier email stays as last read.
      await expect(dialog.getByText(/Zuletzt ging sie am/)).toHaveCount(1);
    };
    if (refresh === 'before') await unread();
    await answerHeldWrite(page, 'lost');
    await expect(dialog.getByText(/konnte nicht versendet werden/)).toBeVisible();
    if (refresh === 'after') await unread();
    await refreshDeliveries(page);
    await expect(textInDom(page, 'Der Versand konnte nicht geladen werden')).toHaveCount(0);
    await expect(subject).toHaveValue('Deine Rechnung');
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'sendInvoiceEmail', 'sendInvoiceEmail');
    const [first, second] = await heldInputs(page, 'sendInvoiceEmail');
    expect(first).toMatchObject({ subject: 'Deine Rechnung', attemptKey: expect.any(String) });
    expect(second).toEqual(first);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  });
}

test('a manual record keeps its note and its key while „Versand“ cannot be read', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-unsent', { heading: 'RE-2037' });
  await nextStepPanel(page).getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Als manuell versendet markieren' });
  await dialog.getByLabel('Notiz').fill('Per Post um 15 Uhr');
  const press = () => dialog.getByRole('button', { name: 'Als versendet markieren' }).click();
  await press();
  await expectHeldWrite(page, 'markInvoiceSentManually');
  await answerHeldWrite(page, 'unexpected_error');
  await refreshDeliveries(page, 'failed');
  await expect(textInDom(page, 'Der Versand konnte nicht geladen werden')).toHaveCount(1);
  await refreshDeliveries(page);
  await expect(textInDom(page, 'Der Versand konnte nicht geladen werden')).toHaveCount(0);
  await expect(dialog.getByLabel('Notiz')).toHaveValue('Per Post um 15 Uhr');
  await press();
  await expectHeldWrite(page, 'markInvoiceSentManually', 'markInvoiceSentManually');
  const [first, second] = await heldInputs(page, 'markInvoiceSentManually');
  expect(first).toMatchObject({ note: 'Per Post um 15 Uhr', attemptKey: expect.any(String) });
  expect(second).toEqual(first);
});

test('the open correction closes as soon as its mode disappears and stays closed', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-plain', { heading: 'RE-2037' });
  const correct = page.getByRole('button', { name: 'Korrigieren', exact: true });
  await correct.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Falsche Menge');
  await refreshDeliveries(page, 'failed');
  await expect(textInDom(page, 'Der Versand konnte nicht geladen werden')).toHaveCount(1);
  await expect(dialog.getByRole('textbox')).toHaveValue('Falsche Menge');
  await refreshDeliveries(page, 'cancelled');
  await expect(dialog).toHaveCount(0);
  await refreshDeliveries(page);
  await expect(correct).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('the customer and work links show the registry outline on keyboard focus', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-plain', { stylesheet: true, heading: 'RE-2037' });
  const customer = page.getByRole('link', { name: 'Familie Sommer' });
  const work = page.getByRole('link', { name: /Heizkörper tauschen/ });
  await work.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(customer).toBeFocused();
  await expect(customer).toHaveCSS('outline-style', 'solid');
  await expect(customer).toHaveCSS('outline-offset', '2px');
  await page.keyboard.press('Tab');
  await expect(work).toBeFocused();
  await expect(work).toHaveCSS('outline-style', 'solid');
  await expect(work).toHaveCSS('outline-offset', '2px');
});

test('an invoice another session cancelled closes the open send dialog', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-unsent', { heading: 'RE-2037' });
  await nextStepPanel(page).getByRole('button', { name: 'Als manuell versendet markieren' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await refreshDeliveries(page, 'cancelled');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('an invoice without its original asks for it, and a refusal stays beside the button', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-record-correction', { heading: 'RE-2037' });
  await page.getByRole('button', { name: 'Beleg erstellen', exact: true }).click();
  await expectHeldWrite(page, 'fileInvoiceOriginal');
  await answerHeldWrite(page, 'original_failed');
  await expect(nextStepPanel(page).getByRole('alert')).toBeVisible();
});

for (const width of [375, 1280]) {
  test(`at ${width} px the number series take the same room while they load`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'invoice-settings', { stylesheet: true });
    const card = page
      .getByRole('main')
      .locator('[data-slot="form-group"]')
      .filter({ hasText: 'Jeder Nummernkreis vergibt seine Nummern lückenlos' });
    const height = () => card.evaluate((element) => element.getBoundingClientRect().height);
    await expect(card.getByRole('button', { name: 'Nummernkreis hinzufügen' })).toBeVisible();
    const ready = await height();
    await page.evaluate(() => window.uiContractInvoiceSettingsLoading?.());
    await expect(card.getByRole('button')).toHaveCount(0);
    expect(await height()).toBe(ready);
  });
}

// „Versand“ on the invoice page ("Sending invoices"): a cancelled invoice keeps the history of how
// it went out, read-only, since the database refuses every further send of it.
test('a cancelled invoice lists its earlier sends and offers no send, retry or manual record', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-deliveries-cancelled');
  await expect(page.getByRole('heading', { name: 'Versand' })).toBeVisible();
  await expect(visibleText(page, 'E-Mail an erika.musterfrau@lindenhof.example')).toBeVisible();
  await expect(visibleText(page, 'E-Mail an buchhaltung@lindenhof.example')).toBeVisible();
  await expect(visibleText(page, 'Die E-Mail ist nicht rausgegangen.')).toBeVisible();
  // An unanswered first attempt may have reached the customer, though the retry failed.
  await expect(
    visibleText(page, 'Ein früherer Versuch blieb ohne klare Antwort. Letzter Versuch: Die E-Mail'),
  ).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('an issued invoice offers sending, a manual record and the retry of a failed send', async ({ page }) => {
  await openContractFixture(page, 'invoice-deliveries-issued');
  await expect(visibleText(page, 'E-Mail an erika.musterfrau@lindenhof.example')).toBeVisible();
  for (const name of ['Per E-Mail senden', 'Als manuell versendet markieren', 'Erneut senden']) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }
});

// An unanswered first attempt may have reached the customer, though the retry failed: the row
// keeps saying so, so the office asks before it sends a duplicate.
test('an issued invoice keeps a send unclear when an unanswered attempt was followed by a failed retry', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-deliveries-issued');
  await expect(
    visibleText(
      page,
      'Ob die E-Mail rausging, ist unklar: Ein früherer Versuch blieb ohne klare Antwort. Letzter Versuch: Die E-Mail ist nicht rausgegangen.',
    ),
  ).toBeVisible();
});

// A retry of such a send fails for another reason: its outcome replaces the stored one at once and
// keeps the send unclear, and once the refreshed row shows the new attempt, the row alone says it.
test('a failed retry of a send that may have gone out stays unclear and gives way to the refreshed row', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-deliveries-retry');
  const unclear = 'Ob die E-Mail rausging, ist unklar';
  const refused = 'Letzter Versuch: Der Mailanbieter hat die E-Mail abgelehnt. Frag beim Kunden nach';
  await expect(textInDom(page, 'Letzter Versuch: Die E-Mail ist nicht rausgegangen.')).toHaveCount(1);
  await page.getByRole('button', { name: 'Erneut senden' }).click();
  await expectHeldWrite(page, 'retryInvoiceDelivery');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, refused)).toBeVisible();
  await expect(textInDom(page, 'Die E-Mail ist nicht rausgegangen.')).toHaveCount(0);
  await expect(textInDom(page, unclear)).toHaveCount(1);
  await page.evaluate(() => window.uiContractDeliveryRefresh?.());
  await expect(visibleText(page, '3 Versuche')).toBeVisible();
  await expect(textInDom(page, refused)).toHaveCount(1);
  await expect(textInDom(page, unclear)).toHaveCount(1);
});

// A retry past its window is refused. While the send is unclear, the refusal asks the office to
// check with the customer before a new email, and it names the 23 hours the window lasts.
test('a retry refused past its window asks about an unclear send before a new email', async ({ page }) => {
  await openContractFixture(page, 'invoice-deliveries-retry');
  await page.getByRole('button', { name: 'Erneut senden' }).click();
  await expectHeldWrite(page, 'retryInvoiceDelivery');
  await answerHeldWrite(page, 'delivery_retry_expired');
  await expect(
    visibleText(page, 'Der Versand ist älter als 23 Stunden und lässt sich nicht mehr wiederholen.'),
  ).toBeVisible();
  await expect(visibleText(page, 'Frag beim Kunden nach, ob sie ankam')).toBeVisible();
  await expect(textInDom(page, 'Sende die Rechnung bei Bedarf neu per E-Mail.')).toHaveCount(0);
});

// A page that predates another session's unanswered attempt shows a known failure. The server's
// answer to its retry says the outcome is unknown, and the message keeps that, not the row's view.
test('a retry from a page older than an unanswered attempt keeps the send unclear', async ({ page }) => {
  await openContractFixture(page, 'invoice-deliveries-stale-retry');
  const unclear = 'Ob die E-Mail rausging, ist unklar';
  await expect(textInDom(page, unclear)).toHaveCount(0);
  await page.getByRole('button', { name: 'Erneut senden' }).click();
  await expectHeldWrite(page, 'retryInvoiceDelivery');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, `${unclear}: Ein früherer Versuch blieb ohne klare Antwort.`)).toBeVisible();
});

// The server renders „Versand“ by its clock, the browser hydrates it by its own. An attempt that
// turns unanswered in between must not make the two renders differ.
test("an issued invoice's send row renders without a clock on the server and turns unanswered after hydration", async ({
  page,
}) => {
  await openHydrationFixture(page, 'invoice-deliveries-hydration');
  await expect(visibleText(page, 'Der Mailanbieter hat nicht geantwortet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Erneut senden' })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractHydrationErrors)).toEqual([]);
});

// Tier 2: the current recipient's post preference proposes a manual record,
// never silently emails it, and the office can still choose email.
test('a post preference opens the manual record and still allows email', async ({ page }) => {
  await openContractFixture(page, 'invoice-deliveries-issued');
  await page.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
  await expect(page.getByRole('button', { name: 'Per E-Mail senden', exact: true })).toBeDisabled();
  await answerHeldWrite(page, 'post');
  const manual = page.getByRole('dialog', { name: 'Als manuell versendet markieren' });
  await expect(manual.getByRole('heading', { name: 'Als manuell versendet markieren' })).toBeVisible();
  await manual.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click();
  await expect(manual).toBeHidden();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, 'post');
  await expect(page.getByRole('heading', { name: 'Rechnung per E-Mail senden' })).toBeVisible();
  const recipient = page.getByLabel('Empfänger');
  await expect(recipient).toHaveValue('rechnung@lindenhof.example');
  await recipient.fill('falsch');
  await page.getByRole('button', { name: 'Senden', exact: true }).click();
  await expect(recipient).toBeFocused();
  await expect(recipient).toHaveValue('falsch');
  await expect(recipient).toHaveAttribute('aria-invalid', 'true');
});

test('a failed delivery proposal can be retried from its region', async ({ page }) => {
  await openContractFixture(page, 'invoice-deliveries-issued');
  await page.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, 'load_failed');
  await expect(visibleText(page, 'Die Versandvorschläge konnten nicht geladen werden')).toBeVisible();
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('heading', { name: 'Rechnung per E-Mail senden' })).toBeVisible();
});

test('the explicit manual record opens without reading mail defaults', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'invoice-deliveries-issued', { stylesheet: true });
  await page.getByRole('button', { name: 'Als manuell versendet markieren', exact: true }).click();
  const manual = page.getByRole('dialog', { name: 'Als manuell versendet markieren' });
  await expect(manual.getByRole('heading', { name: 'Als manuell versendet markieren' })).toBeVisible();
  await expect(manual.getByText(/WerkFlow verschickt dabei nichts/)).toHaveCSS('position', 'static');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
});

// The Admin's release list (docs/features/commercial-and-finance.md, "Batch release").
/** Renders the list again, as a refresh would, also behind an open dialog, which hides the button from roles. */
const showQueue = (page: Page, view: string) =>
  page.getByRole('button', { name: view, exact: true, includeHidden: true }).dispatchEvent('click');

test('on a phone the amount keeps the ordinary release rows at their loading height', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'invoice-release', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Freigabe',
  });
  const rows = page.getByRole('main').locator('[data-slot="list-row"]');
  const heights = () => rows.evaluateAll((items) => items.slice(0, 2).map((item) => item.clientHeight));
  await expect(rows).toHaveCount(3);
  const loaded = await heights();
  await showQueue(page, 'Lädt');
  await expect(rows).toHaveCount(4);
  expect(await heights()).toEqual(loaded);
});

for (const width of [375, 1280]) {
  test(`at ${width} px one press keeps the batch it showed and names the invoice it could not release`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'invoice-release', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Freigabe',
    });
    // The header's and the phone's button open the same confirmation, and one shows at a time.
    const opener = page.getByRole('button', { name: 'Alle unauffälligen freigeben (2)' });
    await opener.click();
    const dialog = page.getByRole('alertdialog', { name: '2 Rechnungen freigeben?' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    await opener.click();
    // More invoices arrive behind the open confirmation: it still names and releases only its own two.
    await showQueue(page, 'Viele');
    await expect(
      page.getByRole('button', { name: 'Die ältesten 20 freigeben', includeHidden: true }),
    ).not.toHaveCount(0);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Freigeben' }).click();
    await expectHeldWrite(page, 'releaseUnremarkableInvoices');
    await answerHeldWrite(page, 'batch_release_failed');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await showQueue(page, 'Fehler');
    const confirm = dialog.getByRole('button', { name: 'Freigeben' });
    await expect(confirm).toBeDisabled();
    await expect(dialog.getByText('Die Freigabe konnte nicht geladen werden')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
    await confirm.dispatchEvent('click');
    expect(await heldInputs(page, 'releaseUnremarkableInvoices')).toHaveLength(1);
    // The repeated press names the same invoices under the same keys, also when the list behind it empties.
    await showQueue(page, 'Leer');
    await expect(page.getByRole('button', { name: /freigeben/, includeHidden: true })).toHaveCount(0);
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expectHeldWrite(page, 'releaseUnremarkableInvoices', 'releaseUnremarkableInvoices');
    const [first, second] = await page.evaluate(() =>
      window.uiContractWrites.calls.map(({ input }) => input),
    );
    expect(first).toMatchObject({
      invoices: [
        { invoiceId: '96000000-0000-4000-8000-000000000001', expectedVersion: 3 },
        { invoiceId: '96000000-0000-4000-8000-000000000002', expectedVersion: 3 },
      ],
    });
    expect(second).toEqual(first);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);

    const refused = page.getByRole('alert').filter({ hasText: 'keine Freigabe bestätigt' });
    await expect(refused.getByRole('link', { name: 'Familie Sommer 2' })).toBeVisible();
    await expect(refused).toContainText('Die Liste hat sich geändert. Prüfe sie, bevor du erneut freigibst.');
    // Beside a refusal the empty list does not say that everything is released.
    await expect(visibleText(page, 'Keine Rechnung wartet auf Freigabe')).toBeVisible();
    await expect(visibleText(page, 'Legt das Büro eine neue Rechnung vor, steht sie hier.')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('Alles Vorgelegte ist freigegeben');
    // Both notices outlive the refresh, also when the next read fails.
    await showQueue(page, 'Fehler');
    await expect(visibleText(page, 'Die Freigabe konnte nicht geladen werden')).toBeVisible();
    await expect(page.getByRole('button', { name: /freigeben/ })).toHaveCount(0);
    await expect(refused).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Beleg ausstehend.');
  });

  test(`at ${width} px the release list offers its button only for ordinary invoices and names the oldest 20`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'invoice-release', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Freigabe',
    });
    const show = (view: string) => showQueue(page, view);
    const release = page.getByRole('main').getByRole('button', { name: /freigeben/ });
    const unusual = page.getByRole('region', { name: 'Auffällig', exact: true });
    // Long names and reasons wrap or shorten inside the page, each reason on a line of its own.
    const row = unusual.getByRole('link', { name: /^Rechnung öffnen: Wohnungseigentümergemeinschaft/ });
    await row.scrollIntoViewIfNeeded();
    await expect(unusual.getByRole('listitem').filter({ visible: true })).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await show('Auffällige');
    await expect(visibleText(page, 'Keine unauffällige Rechnung wartet.')).toBeVisible();
    await expect(release).toHaveCount(0);
    await show('Viele');
    await expect(release).toHaveAccessibleName('Die ältesten 20 freigeben');
    await release.click();
    await expect(page.getByRole('alertdialog', { name: '20 Rechnungen freigeben?' })).toContainText(
      'Die übrigen 3 gibst du danach frei.',
    );
    await page.keyboard.press('Escape');
    await show('Leer');
    await expect(visibleText(page, 'Keine Rechnung wartet auf Freigabe')).toBeVisible();
    await expect(release).toHaveCount(0);
  });
}

// The invoice list: a number series' prefix is free text, so a number can be wider than its place.
test('at 375 px a long invoice number wraps before the amount and ordinary details stay whole', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'invoice-list', { stylesheet: true, extraCss: appFonts() });
  await page.getByRole('button', { name: 'Lange Nummern zeigen' }).click();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  /** The lines a text takes and how far its glyphs reach, whatever box holds them. */
  const extent = (text: string) =>
    visibleText(page, text).evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { left, right } = range.getBoundingClientRect();
      return { left, right, lines: new Set([...range.getClientRects()].map((line) => line.top)).size };
    });

  const number = await extent('WERKFLOW-HAMBURG-RE-2026-0000000001');
  expect(number.right).toBeLessThanOrEqual((await extent('12.345,67')).left);
  expect(number.lines).toBe(2);
  for (const detail of ['RE-2037-004', 'Storno zu RE-2037-003', 'Korrektur zu SHK-HAMBURG-2026-000001'])
    expect((await extent(detail)).lines, detail).toBe(1);
});

for (const width of [1280, 1920]) {
  test(`at ${width} px long invoice numbers wrap in their column and move no other column`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'invoice-list', { stylesheet: true, extraCss: appFonts() });
    const columns = () =>
      page
        .getByRole('columnheader')
        .evaluateAll((headers) => headers.map((header) => header.getBoundingClientRect().left));
    const before = await columns();
    expect(before).toHaveLength(5);
    await page.getByRole('button', { name: 'Lange Nummern zeigen' }).click();
    await expect(visibleText(page, 'Korrektur zu SHK-HAMBURG-2026-000001')).toBeVisible();
    expect(await columns()).toEqual(before);
  });
}

for (const width of [375, 1280]) {
  test(`at ${width} px the keyboard can filter invoices awaiting release without losing a pending search`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
    await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
    await openContractFixture(page, 'invoice-list', { stylesheet: true });
    await page.evaluate(() => window.listNavigationContract.commit('/rechnungen?page=3&q=Alt'));
    const search = page.getByRole('textbox', { name: 'Rechnungen durchsuchen' });
    await expect(search).toHaveValue('Alt');
    await search.fill('Sommer');
    await page.keyboard.press('Tab'); // Clear search
    if (width === 1280) await page.keyboard.press('Tab'); // Refresh
    await page.keyboard.press('Tab');
    const trigger = page.getByRole('button', {
      name: width === 375 ? /^Filter( 1)?$/ : /^Status: (Alle|Zur Freigabe)$/,
    });
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    const waiting = page.getByRole('radio', { name: 'Zur Freigabe (2)', exact: true });
    await expect(waiting).toBeVisible();
    if (width === 375) await page.keyboard.press('Tab'); // Past the sheet's close button
    await expect(page.getByRole('radio', { name: 'Alle' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(waiting).toBeChecked();
    const latest = () =>
      page.evaluate(() =>
        Object.fromEntries(
          new URL(window.listNavigationContract.requests.at(-1) ?? '', location.origin).searchParams,
        ),
      );
    await expect.poll(latest).toEqual({ page: '1', q: 'Sommer', status: 'zur_freigabe' });
    await page.keyboard.press('Escape');
    await page.clock.resume();
    await expect(trigger).toBeFocused();
    await page.getByRole('button', { name: 'Status: Zur Freigabe entfernen' }).click();
    await expect.poll(latest).toEqual({ page: '1', q: 'Sommer' });
  });
}

test('opening a filtered invoice list by keyboard starts the arrow keys at the linked status', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-list', { stylesheet: true });
  await page.evaluate(() => window.listNavigationContract.commit('/rechnungen?status=zur_freigabe'));
  await page.getByRole('button', { name: 'Status: Zur Freigabe', exact: true }).press('Enter');
  const waiting = page.getByRole('radio', { name: 'Zur Freigabe (2)' });
  await expect(waiting).toBeChecked();
  await expect.soft(waiting).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Ausgestellt' })).toBeChecked();
});

test('invoice links and history restore the status and search, and an empty result resets both', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-list', { stylesheet: true });
  const restore = (query: string) =>
    page.evaluate((query) => window.listNavigationContract.commit('/rechnungen?' + query, true), query);
  const search = page.getByRole('textbox', { name: 'Rechnungen durchsuchen' });
  const waiting = page.getByRole('button', { name: 'Status: Zur Freigabe', exact: true });
  await restore('status=zur_freigabe');
  await expect(waiting).toBeVisible();
  await search.fill('Sommer');
  await restore('status=storniert&q=Winter&page=2');
  await expect(search).toHaveValue('Winter');
  await expect(page.getByRole('button', { name: 'Status: Storniert', exact: true })).toBeVisible();
  await restore('status=zur_freigabe');
  await expect(search).toHaveValue('');
  await expect(waiting).toBeVisible();
  await restore('status=storniert&q=Winter&page=2');
  await page.getByRole('button', { name: 'Filter zurücksetzen', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Status: Alle', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.listNavigationContract.requests.at(-1))).toBe('/rechnungen?');
});

const paymentButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Zahlung erfassen', exact: true });
// A post delivery counts, and so does a send outside the newest fifty.
for (const example of [
  'manual',
  'failed',
  'earlier-sent',
  'failed-only',
  'sending',
  'sends-unread',
  'correction',
] as const)
  test(`only a successful delivery promotes payment: ${example}`, async ({ page }) => {
    await openContractFixture(page, `invoice-record-${example}`, { heading: 'RE-2037' });
    const delivered = ['manual', 'failed', 'earlier-sent'].includes(example);
    await expect(paymentButton(page)).toHaveCount(1);
    await expect(nextStepPanel(page).getByRole('button', { name: 'Zahlung erfassen' })).toHaveCount(
      delivered ? 1 : 0,
    );
    if (example === 'sending') await expect(nextStepPanel(page)).toHaveCount(0);
    if (example === 'failed-only') {
      await expect(nextStepPanel(page)).toContainText('Per E-Mail senden');
      await expect(nextStepPanel(page)).toContainText('Frag am besten beim Kunden nach');
    }
  });

test('a paid invoice that was never sent asks for its send, not for a payment', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-paid-unsent', { heading: 'RE-2037' });
  await expect(paymentButton(page)).toHaveCount(0);
  await expect(nextStepPanel(page)).toContainText('Per E-Mail senden');
});

test('a failed refresh keeps payment history and balance stale with one retry and no payment action', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-record-payment-error', { heading: 'RE-2037' });
  const balance = page.getByRole('region', { name: 'Betrag', exact: true });
  const terms = page.getByRole('region', { name: 'Leistung und Zahlung' });
  await expect(visibleText(page, 'Zahlungen konnten nicht geladen werden')).toBeVisible();
  await expect(balance).toHaveCount(0);
  await expect(terms).toContainText('Skonto');
  await expect(paymentButton(page)).toHaveCount(0);
  await page.evaluate(() => window.uiContractPaymentRefresh('partial'));
  await expect(nextStepPanel(page)).toContainText('Noch 293,72 € offen');
  await expect(balance).toContainText('Bezahlt100,00 €Offen293,72 €');
  await expect(balance).toContainText('Skonto2 % bis 27.11.2037');
  const lastBalance = await balance.innerText();
  await page.evaluate(() => window.uiContractPaymentRefresh('payment-error'));
  const stale = page.getByRole('main').locator('[data-stale]');
  await expect(stale.filter({ hasText: 'erfasst von Mara Muster' })).toBeVisible();
  await expect(balance).toHaveText(lastBalance, { useInnerText: true });
  await expect(balance.locator('[data-stale]')).toContainText('Offen293,72 €');
  await expect(terms).not.toContainText('Skonto');
  await expect(paymentButton(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  await stale.getByRole('button', { name: 'Erneut versuchen' }).click();
  await page.evaluate(() => window.uiContractPaymentRefresh('paid'));
  await expect(stale).toHaveCount(0);
  await expect(balance).toContainText('Offen0,00 €');
  await expect(paymentButton(page)).toHaveCount(0);
});

for (const width of [375, 768, 1280]) {
  test(
    'issued payment keeps its opening balance across another session’s receipt at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(new Date('2037-11-27T12:00:00Z'));
      await openContractFixture(page, 'invoice-record-plain', { heading: 'RE-2037', stylesheet: true });
      await expect(
        page.getByRole('link', { name: width === 375 ? 'Anrufen' : '030 12345678' }),
      ).toHaveAttribute('href', 'tel:03012345678');
      await expect(page.getByRole('main')).toContainText('Skonto2 % bis 27.11.2037');
      await paymentButton(page).press('Enter');
      const dialog = page.getByRole('dialog');
      const amount = dialog.getByLabel('Betrag');
      await expect(amount).toHaveValue('393,72');
      await amount.fill('390');
      await page.evaluate(() => window.uiContractPaymentRefresh('partial'));
      await expect(dialog).toContainText('Rest von 3,72 €');
      const save = dialog.getByRole('button', { name: 'Zahlung erfassen' });
      await save.dblclick();
      await expectHeldWrite(page, 'payment');
      expect(await heldInputs(page, 'payment')).toMatchObject([
        { side: 'customer', kind: 'skonto', expectedOpenCents: 39372 },
      ]);
      await answerHeldWrite(page, 'open_amount_changed');
      await expect(dialog.getByRole('alert')).toContainText('Der offene Betrag hat sich geändert.');
      await expect(amount).toHaveValue('390,00');
      // The new amount could not be read. The next press is refused again and reads it again.
      await save.click();
      await expectHeldWrite(page, 'payment', 'payment');
      await page.evaluate(() => {
        window.changedBalance = { openCents: 29372, creditCents: 0, reducibleCents: 39372, skontoCents: 0 };
      });
      await answerHeldWrite(page, 'open_amount_changed');
      await expect(dialog).toContainText('Offen sind 293,72 €.');
      await expect(amount).toHaveValue('390,00');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(paymentButton(page)).toBeFocused();
    },
  );
}
test('a credit on a negative invoice offers a refund without claiming overpayment', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-credit', { heading: 'RE-2037' });
  await expect(nextStepPanel(page)).toContainText('32,01 € Guthaben');
  await expect(nextStepPanel(page)).not.toContainText('mehr gezahlt');
  await page.getByRole('button', { name: 'Erstattung erfassen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Erstattung erfassen' }).click();
  await expectHeldWrite(page, 'payment');
  expect(await heldInputs(page, 'payment')).toMatchObject([
    { kind: 'refund', amountCents: 3201, expectedBalanceCents: -3201 },
  ]);
});
for (const width of [375, 1280]) {
  test('a payment row and the balance hold their loading height at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const heights = async (example: 'partial' | 'loading') => {
      await openContractFixture(page, `invoice-record-${example}`, {
        heading: example === 'loading' ? 'Rechnung' : 'RE-2037',
        stylesheet: true,
        extraCss: appFonts(),
      });
      await page.evaluate(() => document.fonts.ready);
      const height = (name: string) =>
        page.getByRole('region', { name, exact: true }).evaluate((element) => element.clientHeight);
      return Promise.all([height('Betrag'), height('Zahlungen')]);
    };
    const [actual, skeleton] = [await heights('partial'), await heights('loading')];
    expect(
      actual.map((height, index) => Math.abs(height - (skeleton[index] ?? 0))).every((diff) => diff <= 8),
    ).toBe(true);
  });
}

for (const width of [375, 768, 1280]) {
  test('reversal needs a reason and retries only its own entry at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'invoice-record-discounts', {
      heading: 'RE-2037',
      stylesheet: true,
      extraCss: appFonts(),
    });
    const section = page.getByRole('region', { name: 'Zahlungen', exact: true });
    const row = section.getByRole('listitem').filter({ hasText: '100,00' });
    const trigger = row.getByRole('button', { name: 'Aktionen öffnen' });
    const open = async () => {
      await trigger.press('Enter');
      await page.getByRole('menuitem', { name: 'Zurücknehmen' }).press('Enter');
    };
    await open();
    const dialog = page.getByRole('dialog', { name: 'Zahlung zurücknehmen' });
    await expect(dialog).toContainText('Das Skonto über 7,00 € vom 25.11.2037 bleibt bestehen.');
    await expect(dialog).toContainText('Der Nachlass über 1,72 € vom 25.11.2037 bleibt bestehen.');
    const reason = dialog.getByRole('textbox', { name: 'Grund' });
    const save = dialog.getByRole('button', { name: 'Zurücknehmen', exact: true });
    await save.click();
    await expect(reason).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await open();
    await reason.fill('Falsche Rechnung');
    await save.dblclick();
    await expectHeldWrite(page, 'reverse');
    await answerHeldWrite(page, 'answer_lost');
    await expect(dialog.getByRole('alert')).toContainText('Bleib dafür in diesem Fenster.');
    await page.evaluate(() => window.uiContractPaymentRefresh('reversed'));
    await expect(reason).toHaveValue('Falsche Rechnung');
    await save.press('Enter');
    await expectHeldWrite(page, 'reverse', 'reverse');
    const [first, second] = await heldInputs(page, 'reverse');
    expect(first).toMatchObject({
      paymentId: '98000000-0000-4000-8000-000000000101',
      attemptKey: expect.any(String),
      reason: 'Falsche Rechnung',
    });
    expect(second).toEqual(first);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
    await expect(row).toContainText('Zurückgenommen am 26.11.2037 von Nina Muster: Falsche Rechnung');
    await expect(trigger).toHaveCount(0);
    await expect(section.getByRole('button', { name: 'Aktionen öffnen' })).toHaveCount(2);
    const right = (amount: string) =>
      section.getByText(amount, { exact: true }).evaluate((element) => element.getBoundingClientRect().right);
    expect(await right('100,00 €')).toBe(await right('7,00 €'));
  });
  for (const entry of ['payment', 'reversal'] as const)
    test(`the issued ${entry} dialog keeps keyboard focus and axe at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openContractFixture(page, 'invoice-record-partial', {
        heading: 'RE-2037',
        stylesheet: true,
        extraCss: appFonts(),
      });
      const menu = page
        .getByRole('region', { name: 'Zahlungen', exact: true })
        .getByRole('button', { name: 'Aktionen öffnen' });
      const opener = entry === 'payment' ? paymentButton(page) : menu;
      await opener.press('Enter');
      if (entry === 'reversal') await page.getByRole('menuitem', { name: 'Zurücknehmen' }).press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      for (const scheme of ['light', 'dark'] as const) {
        await switchScheme(page, scheme);
        await expectNoAxeViolations(page, 'invoice entry', { include: '[role="dialog"]' });
        await page.keyboard.press('Tab');
        await expect(dialog.locator(':focus')).toHaveCount(1);
      }
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
    });
}

test('after reversal only unused Skonto is proposed, and a larger deduction stays explicit', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2037-11-27T12:00:00Z'));
  await openContractFixture(page, 'invoice-record-reversed', { heading: 'RE-2037' });
  await paymentButton(page).click();
  const dialog = page.getByRole('dialog');
  const amount = dialog.getByLabel('Betrag');
  const skonto = dialog.getByRole('radio', { name: 'Skonto' });
  await amount.fill('384,13');
  await expect(skonto).toBeChecked();
  await amount.fill('384,12');
  await expect(dialog.getByRole('radio', { name: 'Bleibt offen' })).toBeChecked();
  await skonto.check();
  await expect(dialog).toContainText('Vereinbart waren 2 %');
});

test('after provider rejection the office can correct the first send or mark it manually', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-record-unsent', { heading: 'RE-2037' });
  const step = nextStepPanel(page);
  const email = step.getByRole('button', { name: 'Per E-Mail senden' });
  await email.click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, null);
  await page.getByRole('dialog').getByRole('button', { name: 'Senden', exact: true }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults', 'sendInvoiceEmail');
  await answerHeldWrite(page, 'email_provider_422');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(email).toBeEnabled();
  await expect(step.getByRole('button', { name: 'Als manuell versendet markieren' })).toBeEnabled();
});

test('after an unanswered send expires the office can send anew with a warning', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2037-11-22T12:00:00Z'));
  await openContractFixture(page, 'invoice-record-sending', { heading: 'RE-2037' });
  const step = nextStepPanel(page);
  await expect(step).toContainText('Frag am besten beim Kunden nach');
  await expect(step.getByRole('button', { name: 'Per E-Mail senden' })).toBeEnabled();
  await expect(step.getByRole('button', { name: 'Als manuell versendet markieren' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Erneut senden' })).toHaveCount(0);
});

test('a failed phone read offers retry without blocking the invoice', async ({ page }) => {
  await openContractFixture(page, 'invoice-record-phone-error', { heading: 'RE-2037' });
  await expect(paymentButton(page)).toBeEnabled();
  const phone = page.getByRole('region', { name: 'Telefon', exact: true });
  await expect(phone.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
});

test('an unanswered email beyond the newest fifty warns before a new send and in the dialog', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-record-earlier-uncertain', { heading: 'RE-2037' });
  const step = nextStepPanel(page);
  const warning = 'an post@lindenhof.example rausging, ist unklar. Frag am besten beim Kunden nach';
  await expect(step).toContainText(warning);
  await step.getByRole('button', { name: 'Per E-Mail senden' }).click();
  await expectHeldWrite(page, 'getInvoiceDeliveryDefaults');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('dialog')).toContainText(warning);
});
