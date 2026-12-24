import { expect, test, type Locator, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import type { RecordExample } from './invoice-record-boundaries';
import {
  answerHeldWrite,
  expectHeldWrite,
  formFeedback,
  nextStepPanel,
  openContractFixture,
  openHydrationFixture,
  staleContent,
} from './open-fixture';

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
  await expect(visibleText(page, 'Heizkörper tauschen')).toBeVisible();
  await expect(textInDom(page, 'Monteurstunde')).toHaveCount(0);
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

// An issued invoice is a record (docs/features/commercial-and-finance.md). It states every figure and sentence the
// page showed while it repeated the draft's fields: these are what that page rendered for the same invoices.
const LINES = [
  '3,5 Std · 74,00 € · USt. 19 %',
  'Heizkörper im Dachgeschoss getauscht und entlüftet',
  'Aus Leistung L-7 · Monteurstunde',
  'Archiviert',
  '259,00 €',
  '20 Stk · 134,50 € je 100 · USt. 19 %',
  '26,90 €',
  '1 Stk · 50,00 € · USt. 7 %',
  'Summe netto335,90 €',
  'USt. 19 % auf 285,90 €54,32 €',
  'USt. 7 % auf 50,00 €3,50 €',
  'Gesamt brutto393,72 €',
];
// The disabled fields of „Leistung und Zahlung“, and the words that join their values now.
const TERM_WORDS = [
  [['Leistungsdatum02.11.2037', 'Leistung bis06.11.2037'], 'Leistung02.11.2037 bis 06.11.2037'],
  [['Zahlungsziel in Tagen14'], 'Zahlungsziel14 Tage'],
  [['Skonto in %2', 'Skontofrist in Tagen7'], 'Skonto2 % in 7 Tagen'],
  [['Bestellnummer des KundenBE-4711'], 'Bestell-Nr.BE-4711'],
  [['Referenz des KundenKST-900'], 'ReferenzKST-900'],
] as const;
const TERMS = [
  TERM_WORDS.map(([, words]) => words).join(''),
  'EinleitungVielen Dank für den Auftrag. Wir berechnen die folgenden Leistungen:',
  'SchlusstextBitte überweise den Betrag auf das unten genannte Konto.',
];
const FILED = 'Das Original ist abgelegt und wird zehn Jahre aufbewahrt.';
const INSTALMENTS = [
  'Anzahlungsrechnung RE-2037-031vom 15.09.2037netto 3.000,00 € · USt. 19 % 570,00 €',
  'Abschlagsrechnung RE-2037-032vom 15.10.2037netto 2.500,00 € · USt. 19 % 475,00 €',
];
const ISSUED_SAYS = [
  ['plain', ['Ausgestellt am 20.11.2037.', FILED, ...LINES, ...TERMS]],
  [
    'correction',
    [
      'Beleg ausstehend.',
      'Die Rechnung ist am 23.11.2037 ausgestellt, ihr Original ist aber noch nicht abgelegt. Erstelle es jetzt; Nummer und Inhalt bleiben gleich.',
      '21.11.2037Rechnung RE-2037-201',
      '22.11.2037Stornorechnung RE-2037-202',
      '23.11.2037Korrektur RE-2037-203diese Rechnung',
      ...LINES,
      ...TERMS,
    ],
  ],
  [
    'instalment',
    [
      'Ausgestellt für Auftrag AUF-2037-001 · Heizkörper tauschen:',
      'Anzahlungsrechnung RE-2037-031Storniertvom 15.09.2037netto 3.000,00 € · brutto 3.570,00 €',
      'Abschlagsrechnung RE-2037-032Ausgestelltvom 15.10.2037netto 335,90 € · brutto 393,72 €',
      'Die 2 ältesten von 3 Rechnungen sind aufgeführt.',
      ...LINES,
      ...TERMS,
    ],
  ],
  [
    'orphan',
    [
      'Ohne Bezug',
      'Der Auftrag oder das Projekt dieser Rechnung wurde gelöscht. Seine Anzahlungen und Abschläge lassen sich hier nicht mehr zeigen.',
      ...LINES,
      ...TERMS,
    ],
  ],
  [
    'final',
    [
      '1 psch · 10.000,00 € · USt. 19 %',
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
  ],
  [
    'storno',
    [
      '-1 psch · 10.000,00 € · USt. 19 %',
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
  ],
] as const;

const SUBMITTED = 'Zur Freigabe vorgelegt von Max Mustermann am 19.11.2037, 09:05.';
// What the page of an invoice that waits for its release showed while it repeated the draft's fields.
const WAITING_SAYS = [
  [
    'waiting',
    [
      SUBMITTED,
      'Prüfe die Rechnung und gib sie frei, oder gib sie mit einem Hinweis zurück.',
      'Zur Freigabe',
      ...LINES,
      ...TERMS,
    ],
  ],
  [
    'waiting-buero',
    [
      SUBMITTED,
      'Bis ein Admin sie freigibt oder zurückgibt, lässt sie sich nicht ändern.',
      ...LINES,
      ...TERMS,
    ],
  ],
  [
    'waiting-final',
    [
      SUBMITTED,
      '1 psch · 10.000,00 € · USt. 19 %',
      'Gesamt brutto11.900,00 €',
      'Vereinbart: 2 % Skonto bei 30 % Anzahlung.',
      'Angezahlt: 30 % der Gesamtleistung (3.000,00 € von 10.000,00 € netto, aus den abgezogenen Anzahlungsrechnungen).',
      'Erreicht: 2 % Skonto bei 30 % Anzahlung. Abgezogen werden 2 % der Gesamtleistung netto, bevor die Anzahlungen und Abschläge abgezogen werden:',
      '2 % auf 10.000,00 € netto · USt. 19 %-200,00 €',
      'Beim Ausstellen werden alle ausgestellten, nicht stornierten Anzahlungen und Abschläge mit ihrer Umsatzsteuer abgezogen, bezahlt oder nicht. Stand jetzt:',
      ...INSTALMENTS,
      'Nicht abgezogen, weil an einen anderen Kunden oder Rechnungsempfänger gestellt: Abschlagsrechnung RE-2037-033 (Hausverwaltung Lindenhof GmbH). Prüfe, ob du sie stornieren musst, bevor du die Schlussrechnung ausstellst.',
      'Stand der letzten Speicherung',
      'Gesamtleistung brutto nach Skonto11.662,00 €',
      'abzüglich Anzahlungen und Abschläge-6.545,00 €',
      'darin Umsatzsteuer817,00 €',
      'Zu zahlen5.117,00 €',
      '21.11.2037Rechnung RE-2037-201',
      'noch nicht ausgestelltKorrektur ohne Nummerdiese Rechnung',
    ],
  ],
] as const;

test('an issued or waiting invoice keeps every figure and sentence, and has no field', async ({ page }) => {
  for (const [name, says] of [...ISSUED_SAYS, ...WAITING_SAYS]) {
    const heading = name.startsWith('waiting') ? 'Rechnungsentwurf' : 'RE-2037';
    await openContractFixture(page, `invoice-record-${name}`, { heading });
    const main = page.getByRole('main');
    const text = ((await main.textContent()) ?? '').replace(/\s+/g, ' ');
    expect(says.filter((part: string) => !text.includes(part.replace(/\s+/g, ' ')))).toEqual([]);
    await expect(main.getByRole('textbox')).toHaveCount(0);
  }
});

// Release and return are the Admin's. A refused release names what is missing above the step and stays there.
test('a waiting invoice is released or returned by the Admin only, and a refusal says why', async ({
  page,
}) => {
  const open = (name: 'waiting-buero' | 'waiting-final') =>
    openContractFixture(page, `invoice-record-${name}`, { heading: 'Rechnungsentwurf' });
  await open('waiting-buero');
  await expect(nextStepPanel(page)).toContainText(SUBMITTED);
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Vorschau' })).toHaveCount(0);

  await open('waiting-final');
  const steps = nextStepPanel(page);
  const preview = steps.getByRole('link', { name: 'Vorschau' });
  await expect(preview).toHaveAttribute('target', '_blank');
  await expect(preview).toHaveAttribute(
    'href',
    '/api/rechnungen/vorschau?rechnung=96000000-0000-4000-8000-000000000203',
  );
  const release = steps.getByRole('button', { name: 'Freigeben', exact: true });
  await release.click();
  const confirmation = page.getByRole('alertdialog', { name: 'Rechnung freigeben und ausstellen?' });
  await page.keyboard.press('Escape');
  await expect(release).toBeFocused();
  await release.click();
  await confirmation.getByRole('button', { name: 'Freigeben' }).click();
  await expectHeldWrite(page, 'issueInvoice');
  // The server compares what the Admin saw with what it would issue.
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
    expectedVersion: 3,
    deductedInvoiceIds: ['96000000-0000-4000-8000-000000000301', '96000000-0000-4000-8000-000000000302'],
    expectedSkontoBasisPoints: 200,
  });
  await answerHeldWrite(page, 'findings');
  await expect(confirmation).toHaveCount(0);
  const findings = page.getByRole('alert').filter({ hasText: 'Die Rechnung besteht die Prüfung nicht' });
  await expect(findings.getByRole('link', { name: /^Rechnungsempfänger: Name/ })).toBeVisible();
  await expect(release).toBeVisible();

  await steps.getByRole('button', { name: 'Zurückgeben', exact: true }).click();
  const back = page.getByRole('dialog', { name: 'Rechnung zurückgeben?' });
  await back.getByRole('textbox').fill('Leistungszeitraum prüfen');
  await back.getByRole('button', { name: 'Zurückgeben' }).click();
  await expectHeldWrite(page, 'issueInvoice', 'returnInvoiceToDraft');
});

// A draft is one form (docs/features/commercial-and-finance.md, "Invoice drafts"): what stands where, at every
// width, and that neither a refused save nor a failed read takes away what was typed.

/** The draft's first line, also while it loads. */
const firstLine = (page: Page) => page.getByRole('main').getByRole('listitem').filter({ hasText: /^1\./ });

const openDraft = (page: Page, name: RecordExample, width = 1280, heading = 'Rechnungsentwurf') =>
  page.setViewportSize({ width, height: 900 }).then(() =>
    openContractFixture(page, `invoice-record-${name}`, {
      stylesheet: true,
      extraCss: appFonts(),
      heading,
    }),
  );
const saveButton = (page: Page) => page.getByRole('button', { name: 'Speichern', exact: true });

test('a draft keeps its figures, warnings and steps, each at its place', async ({ page }) => {
  await openDraft(page, 'draft-final', 1280, 'Schlussrechnung');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([
    'Kunde',
    'Rechnungsempfänger',
    'Abrechnen für',
    'Positionen',
    'Skonto für Anzahlung',
    'Abzüge',
    'Leistung und Zahlung',
    'Texte',
    'Storno und Korrektur',
  ]);
  const text = ((await main.textContent()) ?? '').replace(/\s+/g, ' ');
  const waiting = WAITING_SAYS.find(([name]) => name === 'waiting-final')?.[1] ?? [];
  // The draft's lines are fields; every other sentence and amount is the waiting invoice's.
  const says = waiting.filter((part) => part !== SUBMITTED && !part.startsWith('1 psch'));
  expect(says.length).toBeGreaterThan(10);
  expect(says.filter((part) => !text.includes(part.replace(/\s+/g, ' ')))).toEqual([]);
  await expect(main.getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Badsanierung komplett');
  await expect(main.locator('[data-pattern-region="actions"]').getByRole('button')).toHaveText([
    'Ausstellen',
    'Speichern',
  ]);
  await main.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Entwurf löschen' }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Entwurf für „Familie Sommer“ löschen?' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('button', { name: 'Weitere Aktionen' })).toBeFocused();

  await openDraft(page, 'draft-instalment', 1280, 'Abschlagsrechnung');
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([
    'Kunde',
    'Rechnungsempfänger',
    'Abrechnen für',
    'Positionen',
    'Leistung und Zahlung',
    'Texte',
    'Anzahlungen und Abschläge',
  ]);
});

test('a returned draft says why, and Büro submits it only once it is saved', async ({ page }) => {
  await openDraft(page, 'draft-returned');
  const main = page.getByRole('main');
  await expect(visibleText(page, 'Leistungszeitraum prüfen')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Ausstellen' })).toHaveCount(0);
  await main.getByRole('textbox', { name: 'Zahlungsziel in Tagen' }).fill('30');
  await main.getByRole('button', { name: 'Zur Freigabe vorlegen' }).click();
  await expect(main.locator('[data-pattern-region="feedback"]')).toHaveText(
    'Speichere zuerst deine Änderungen, damit die Rechnung sie enthält.',
  );
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
});

test('a refused save keeps the text, marks the field and answers above the buttons', async ({ page }) => {
  await openDraft(page, 'draft');
  const days = page.getByRole('textbox', { name: 'Zahlungsziel in Tagen' });
  await days.fill('');
  await saveButton(page).click();
  await expect(days).toBeFocused();
  await expect(days).toHaveAttribute('aria-invalid', 'true');
  await days.fill('30');
  await saveButton(page).click();
  await expectHeldWrite(page, 'saveInvoiceDraft');
  await expect(days).toBeDisabled();
  // No line joins a draft that is being saved: it would look saved and is not.
  const add = page.getByRole('button', { name: 'Position hinzufügen' });
  await expect(add).toBeDisabled();
  await answerHeldWrite(page, 'save_failed');
  await expect(formFeedback(page).getByRole('alert')).toBeVisible();
  await expect(add).toBeEnabled();
  await expect(days).toHaveValue('30');
  await saveButton(page).click();
  await expectHeldWrite(page, 'saveInvoiceDraft', 'saveInvoiceDraft');
  const [first, second] = await page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input));
  // A repeat of the same press answers with the first save.
  expect(second).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(formFeedback(page)).toHaveCount(0);
});

test('typed text survives a failed refresh, and a newer version waits for the reload', async ({ page }) => {
  await openDraft(page, 'draft');
  const name = firstLine(page).getByRole('textbox', { name: 'Bezeichnung' });
  const read = (next: 'newer' | 'failed' | 'same') =>
    page.evaluate((state) => window.uiContractDraftRead?.(state), next);
  await name.fill('Kundendienst');
  await read('failed');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(name).toHaveValue('Kundendienst');
  // A step on a record that may be out of date waits for the next read.
  await expect(staleContent(page)).toHaveAttribute('inert');
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await expect(page.getByRole('menuitem', { name: 'Entwurf löschen' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await read('same');
  await expect(staleContent(page)).toHaveCount(0);
  await expect(name).toHaveValue('Kundendienst');
  await read('newer');
  await expect(name).toHaveValue('Kundendienst');
  await page.getByRole('button', { name: 'Neu laden' }).click();
  await expect(name).toHaveValue('Meisterstunde');
});

for (const width of [375, 1280, 1920]) {
  test(`at ${width} px a draft's fields share the form's grid and its loading view holds their place`, async ({
    page,
  }) => {
    const box = async (target: Locator) => {
      const found = await target.boundingBox();
      if (!found) throw new Error('No box to measure.');
      return found;
    };
    const places = async () => {
      const main = page.getByRole('main');
      const field = (scope: Locator, label: string) =>
        scope.locator('[data-slot="field"]').filter({ hasText: new RegExp(`^${label}`) });
      return {
        header: await box(main.locator('[data-pattern-region="header"]')),
        lines: await box(firstLine(page)),
        quantity: await box(field(firstLine(page), 'Menge')),
        unit: await box(field(firstLine(page), 'Einheit')),
        due: (await box(field(main, 'Zahlungsziel'))).width,
        discount: (await box(field(main, 'Skonto in %'))).width,
      };
    };
    await openDraft(page, 'draft-loading', width);
    const loading = await places();
    await openDraft(page, 'draft-typed', width);
    const ready = await places();
    expect(ready).toEqual(loading);
    expect(ready.due).toBe(ready.discount);
    const phone = width === 375;
    expect(ready.unit.y > ready.quantity.y).toBe(phone);
    expect(ready.unit.x > ready.quantity.x).toBe(!phone);
    const main = page.getByRole('main');
    const line = firstLine(page);
    const net = await box(line.getByText('259,00 €'));
    const remove = await box(line.getByRole('button', { name: 'Position 1 entfernen' }));
    const total = await box(main.getByRole('region', { name: 'Summen' }));
    // The remove button, the net amount and the totals end on one line.
    const ends = [net, remove, total].map(({ x, width: wide }) => Math.round(x + wide));
    expect(new Set(ends).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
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

// The first send is the page's next step and its one filled button. Once it went out, or while that is unknown, none is.
test('an unsent invoice asks for its first send, and a sent one offers another without a filled button', async ({
  page,
}) => {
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
  await openContractFixture(page, 'invoice-record-unsent-post', { heading: 'RE-2037' });
  await expect(steps).toHaveText(['Versand vorbereiten', 'Als manuell versendet markieren']);
  for (const name of ['plain', 'sends-unread'] as const) {
    await openContractFixture(page, `invoice-record-${name}`, { heading: 'RE-2037' });
    await expect(page.getByRole('heading', { name: 'Versand', exact: true })).toBeVisible();
    await expect(steps).toHaveCount(0);
  }
  await expect(visibleText(page, 'Der Versand konnte nicht geladen werden')).toBeVisible();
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
    await dialog.getByRole('button', { name: 'Freigeben' }).click();
    await expectHeldWrite(page, 'releaseUnremarkableInvoices');
    await answerHeldWrite(page, 'batch_release_failed');
    await expect(dialog.getByRole('alert')).toBeVisible();
    // The repeated press names the same invoices under the same keys.
    await dialog.getByRole('button', { name: 'Freigeben' }).click();
    await expectHeldWrite(page, 'releaseUnremarkableInvoices', 'releaseUnremarkableInvoices');
    const [first, second] = await page.evaluate(() =>
      window.uiContractWrites.calls.map(({ input }) => input),
    );
    expect(second).toEqual(first);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);

    const refused = page.getByRole('alert').filter({ hasText: 'keine Freigabe bestätigt' });
    await expect(refused.getByRole('link', { name: 'Familie Sommer 2' })).toBeVisible();
    await expect(refused).toContainText('Die Liste hat sich geändert. Prüfe sie, bevor du erneut freigibst.');
    // Both notices outlive the refresh, also when the next read fails.
    await page.getByRole('button', { name: 'Fehler' }).dispatchEvent('click');
    await expect(visibleText(page, 'Die Freigabe konnte nicht geladen werden')).toBeVisible();
    await expect(opener).toHaveCount(0);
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
    const show = (view: string) =>
      page.getByRole('button', { name: view, exact: true }).dispatchEvent('click');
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
      'Die übrigen 3 gibst du danach mit einem weiteren Klick frei.',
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
