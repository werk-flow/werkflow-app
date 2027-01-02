import { expect, test, type Locator, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { expectNoAxeViolations } from '../audit/support/axe';
import { appFonts } from './app-fonts';
import type { DraftExample } from './invoice-draft-boundaries';
import { answerHeldWrite, expectHeldWrite, formFeedback, openContractFixture } from './open-fixture';

// An invoice before its issue is one form (docs/features/commercial-and-finance.md, "Invoice drafts" and
// "Release"): what stands where, at every width, and that neither a refused save nor a failed read takes
// away what was typed.

async function openDraft(
  page: Page,
  example: DraftExample,
  { width = 1280, heading = 'Rechnungsentwurf' }: { width?: number; heading?: string } = {},
): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((name) => {
    window.uiContractInvoiceDraft = name;
  }, example);
  await openContractFixture(page, 'invoice-draft', { stylesheet: true, extraCss: appFonts(), heading });
}

const main = (page: Page) => page.getByRole('main');
const saveButton = (page: Page) => page.getByRole('button', { name: 'Speichern', exact: true });
/** The first line, also while it loads. */
const firstLine = (page: Page) => main(page).getByRole('listitem').filter({ hasText: /^1\./ });
const readAgain = (page: Page, read: 'newer' | 'same' | 'failed') =>
  page.evaluate((state) => window.uiContractDraftRead?.(state), read);
const writes = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);
const mainText = async (page: Page) => ((await main(page).textContent()) ?? '').replace(/\s+/g, ' ');

async function box(target: Locator) {
  const found = await target.boundingBox();
  if (!found) throw new Error('No box to measure.');
  return found;
}

/** Every figure and sentence a Schlussrechnung states beside its fields. */
const FINAL_SAYS = [
  'Summe netto10.000,00 €',
  'USt. 19 % auf 10.000,00 €1.900,00 €',
  'Gesamt brutto11.900,00 €',
  'Vereinbart: 2 % Skonto bei 30 % Anzahlung.',
  'Angezahlt: 30 % der Gesamtleistung (3.000,00 € von 10.000,00 € netto, aus den abgezogenen Anzahlungsrechnungen).',
  '2 % auf 10.000,00 € netto · USt. 19 %-200,00 €',
  'Anzahlungsrechnung RE-2037-031vom 15.09.2037netto 3.000,00 € · USt. 19 % 570,00 €',
  'Abschlagsrechnung RE-2037-032vom 15.10.2037netto 2.500,00 € · USt. 19 % 475,00 €',
  'Nicht abgezogen, weil an einen anderen Kunden oder Rechnungsempfänger gestellt: Abschlagsrechnung RE-2037-033 (Hausverwaltung Lindenhof GmbH).',
  'Stand der letzten Speicherung',
  'Gesamtleistung brutto nach Skonto11.662,00 €',
  'abzüglich Anzahlungen und Abschläge-6.545,00 €',
  'Zu zahlen5.117,00 €',
  '21.11.2037Rechnung RE-2037-201',
];

test('a Schlussrechnung draft states every figure and offers its steps, each at its place', async ({
  page,
}) => {
  await openDraft(page, 'final', { heading: 'Schlussrechnung' });
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
    'Positionen',
    'Skonto für Anzahlung',
    'Abzüge',
    'Leistung und Zahlung',
    'Texte',
    'Storno und Korrektur',
  ]);
  const text = await mainText(page);
  expect(FINAL_SAYS.filter((part) => !text.includes(part))).toEqual([]);
  await expect(main(page).getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Badsanierung komplett');
  const actions = main(page).locator('[data-pattern-region="actions"]');
  await expect(actions.getByRole('link')).toHaveText(['Abbrechen', 'Vorschau']);
  await expect(actions.getByRole('link', { name: 'Abbrechen' })).toHaveAttribute('href', '/rechnungen');
  await expect(actions.getByRole('button')).toHaveText(['Ausstellen', 'Speichern']);
});

test('an instalment draft ends with the instalments of its work', async ({ page }) => {
  await openDraft(page, 'instalment', { heading: 'Abschlagsrechnung' });
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
    'Positionen',
    'Leistung und Zahlung',
    'Texte',
    'Anzahlungen und Abschläge',
  ]);
});

test('„Entwurf löschen“ asks first and gives the focus back to its menu', async ({ page }) => {
  await openDraft(page, 'draft');
  const menu = main(page).getByRole('button', { name: 'Weitere Aktionen' });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Entwurf löschen' }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Entwurf für „Familie Sommer“ löschen?' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test('a returned draft says why, and Büro submits it only once it is saved', async ({ page }) => {
  await openDraft(page, 'returned');
  await expect(visibleText(page, 'Leistungszeitraum prüfen')).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Ausstellen' })).toHaveCount(0);
  const submit = main(page).getByRole('button', { name: 'Zur Freigabe vorlegen' });
  await main(page).getByRole('textbox', { name: 'Zahlungsziel in Tagen' }).fill('30');
  await submit.click();
  await expect(formFeedback(page)).toHaveText(
    'Speichere zuerst deine Änderungen, damit die Rechnung sie enthält.',
  );
  expect(await writes(page)).toEqual([]);
  await saveButton(page).click();
  await expectHeldWrite(page, 'saveInvoiceDraft');
  await answerHeldWrite(page, null);
  await expect(formFeedback(page)).toHaveCount(0);
  await submit.click();
  await expectHeldWrite(page, 'saveInvoiceDraft', 'submitInvoiceForRelease');
  // It submits the version it just saved, with what was typed.
  const [save, sent] = await writes(page);
  expect(save?.input).toMatchObject({ expectedVersion: 3, terms: { paymentDueDays: 30 } });
  expect(sent?.input).toMatchObject({ expectedVersion: 4 });
  await expect(main(page).getByRole('textbox', { name: 'Zahlungsziel in Tagen' })).toHaveValue('30');
  await answerHeldWrite(page, 'submit_failed');
  await expect(formFeedback(page).getByRole('alert')).toBeVisible();
});

test('a refused save keeps the text, marks the field and answers above the buttons', async ({ page }) => {
  await openDraft(page, 'draft');
  const days = page.getByRole('textbox', { name: 'Zahlungsziel in Tagen' });
  await days.fill('');
  await saveButton(page).click();
  await expect(days).toBeFocused();
  await expect(days).toHaveAttribute('aria-invalid', 'true');
  expect(await writes(page)).toEqual([]);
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
  const [first, second] = await writes(page);
  // A repeat of the same press answers with the first save.
  expect(second?.input).toEqual(first?.input);
  await answerHeldWrite(page, null);
  await expect(formFeedback(page)).toHaveCount(0);
});

test('a service period needs a start until the end is removed', async ({ page }) => {
  await openDraft(page, 'draft', { width: 375 });
  const start = page.getByRole('group', { name: 'Leistungsdatum', exact: true });
  const end = page.getByRole('group', { name: 'Leistung bis', exact: true });
  const remove = page.getByRole('button', { name: 'Datum entfernen' });
  await expect(start).toHaveAccessibleDescription(/Pflichtfeld/);
  await start.getByRole('button').click();
  await expect(page.getByRole('grid')).toBeVisible();
  await expect(remove).toHaveCount(0);
  await page.keyboard.press('Escape');
  await end.getByRole('button').click();
  await remove.click();
  await expect(start).not.toHaveAccessibleDescription(/Pflichtfeld/);
  await start.getByRole('button').click();
  await remove.click();
  await saveButton(page).click();
  await expectHeldWrite(page, 'saveInvoiceDraft');
  expect((await writes(page))[0]?.input).toMatchObject({ terms: { serviceStart: null, serviceEnd: null } });
});

// Amounts are money (Tier 1): the page sends each line, term and source as it was read, plus what was typed.
test('a save sends every untouched line and term as it was read', async ({ page }) => {
  await openDraft(page, 'draft');
  await main(page).getByRole('textbox', { name: 'Bestellnummer des Kunden' }).fill('BE-9');
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'saveInvoiceDraft');
  const [save] = await writes(page);
  expect(save?.input).toMatchObject({
    expectedVersion: 3,
    terms: {
      serviceStart: '2037-11-02',
      serviceEnd: '2037-11-06',
      paymentDueDays: 14,
      discountDays: 7,
      discountBasisPoints: 200,
      orderReference: 'BE-9',
      buyerReference: 'KST-900',
      openingText: 'Vielen Dank für den Auftrag. Wir berechnen die folgenden Leistungen:',
      closingText: 'Bitte überweise den Betrag auf das unten genannte Konto.',
    },
    lines: [
      {
        name: 'Monteurstunde',
        quantity: '3.5',
        unitPriceCents: 7400,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        source: { kind: 'leistung', id: 'l-7' },
      },
      { name: 'Rohrschelle', quantity: '20', unitPriceCents: 13_450, priceQuantity: 100, source: null },
      { quantity: '1', unitPriceCents: 5000, priceQuantity: 1, taxRateBasisPoints: 700, source: null },
    ],
  });
});

test('Enter in a field of a Schlussrechnung saves the draft and never removes its Skonto', async ({
  page,
}) => {
  await openDraft(page, 'final', { heading: 'Schlussrechnung' });
  await expect(main(page).getByRole('button', { name: 'Skonto entfernen' })).toHaveAttribute(
    'type',
    'button',
  );
  await main(page).getByRole('textbox', { name: 'Bezeichnung' }).press('Enter');
  await expectHeldWrite(page, 'saveInvoiceDraft');
});

test('„Ausstellen“ sends what the page showed, and the findings stand above the actions', async ({
  page,
}) => {
  await openDraft(page, 'final', { heading: 'Schlussrechnung' });
  await main(page).getByRole('button', { name: 'Ausstellen' }).click();
  await page
    .getByRole('alertdialog', { name: 'Rechnung ausstellen?' })
    .getByRole('button', { name: 'Jetzt ausstellen' })
    .click();
  await expectHeldWrite(page, 'issueInvoice');
  const [issue] = await writes(page);
  expect(issue?.input).toMatchObject({
    expectedVersion: 3,
    deductedInvoiceIds: ['96000000-0000-4000-8000-000000000301', '96000000-0000-4000-8000-000000000302'],
    expectedSkontoBasisPoints: 200,
  });
  await answerHeldWrite(page, 'findings');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  const findings = page.getByRole('alert').filter({ hasText: 'Die Rechnung besteht die Prüfung nicht' });
  await expect(findings.getByRole('link', { name: /^Rechnungsempfänger: Name/ })).toBeVisible();
  await expect(formFeedback(page).getByRole('alert')).toBeInViewport({ ratio: 1 });
});

test('typed text survives a failed refresh, and a newer version waits for the reload', async ({ page }) => {
  await openDraft(page, 'draft');
  const name = firstLine(page).getByRole('textbox', { name: 'Bezeichnung' });
  await name.fill('Kundendienst');
  await readAgain(page, 'failed');
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await expect(textInDom(page, 'Keine Rechnung')).toHaveCount(0);
  await expect(name).toHaveValue('Kundendienst');
  // Nothing saves on top of data that may be out of date.
  const locked = name.locator('xpath=ancestor::*[@inert]');
  await expect(locked).toHaveCount(1);
  await readAgain(page, 'same');
  await expect(retry).toHaveCount(0);
  await expect(locked).toHaveCount(0);
  await expect(name).toHaveValue('Kundendienst');
  await readAgain(page, 'newer');
  await expect(visibleText(page, 'Jemand hat die Rechnung inzwischen geändert.')).toBeVisible();
  await expect(name).toHaveValue('Kundendienst');
  await page.getByRole('button', { name: 'Neu laden' }).click();
  await expect(name).toHaveValue('Meisterstunde');
});

for (const [example, heading] of [
  ['draft', 'Rechnungsentwurf'],
  ['waiting', 'Rechnungsentwurf'],
  ['issued', 'Rechnung RE-2037-101'],
] as const) {
  test(`after a failed refresh the page of an invoice says so and holds its steps: ${example}`, async ({
    page,
  }) => {
    await openDraft(page, example, { heading });
    await readAgain(page, 'failed');
    const notice = main(page)
      .getByRole('status')
      .filter({ has: page.getByRole('button', { name: 'Erneut versuchen' }) });
    await expect(notice).toBeVisible();
    // The record is inert and the header's own steps are disabled.
    const usable = main(page).locator('button:enabled:not([inert] *)');
    await expect(usable).toHaveText(['Erneut versuchen']);
    // The path stands outside the inert part, so the way back stays.
    await expect(
      main(page).locator('a[href="/rechnungen"]:not([inert] *)').filter({ visible: true }),
    ).toHaveCount(1);
    await notice.getByRole('button').click();
    await expect(notice).toHaveCount(0);
    await expect(usable).not.toHaveCount(0);
  });
}

for (const { example, heading, label } of [
  { example: 'draft', heading: 'Rechnungsentwurf', label: 'Entwurf löschen' },
  { example: 'issued', heading: 'Rechnung RE-2037-101', label: 'Stornieren' },
] as const) {
  test(`a menu with „${label}“ already open when a refresh fails closes, so nothing starts on old data`, async ({
    page,
  }) => {
    await openDraft(page, example, { heading });
    const menu = main(page).getByRole('button', { name: 'Weitere Aktionen' });
    await menu.click();
    const item = page.getByRole('menuitem', { name: label });
    await expect(item).toBeVisible();
    await readAgain(page, 'failed');
    await expect(item).toHaveCount(0);
    await readAgain(page, 'same');
    await menu.click();
    await expect(item).toBeEnabled();
  });
}

for (const width of [375, 1280]) {
  test(`at ${width} px the notice of a record stands between its path and its title, in its margins`, async ({
    page,
  }) => {
    await openDraft(page, 'issued', { width, heading: 'Rechnung RE-2037-101' });
    const bar = await box(main(page).locator('[data-page-header]'));
    const current = await box(page.getByRole('heading', { level: 1 }));
    await readAgain(page, 'failed');
    const notice = await box(main(page).getByRole('status').filter({ hasText: 'nicht aktualisiert' }));
    const title = await box(page.getByRole('heading', { level: 1, includeHidden: true }));
    // On a phone the shell's search and report stand at the right end of the path's line.
    const path = await box(main(page).getByRole('navigation', { name: 'Pfad' }));
    expect(notice.y).toBeGreaterThanOrEqual(path.y + path.height);
    expect(notice.y + notice.height).toBeLessThanOrEqual(title.y);
    expect(Math.abs(notice.x - title.x)).toBeLessThanOrEqual(1);
    expect(notice.x + notice.width).toBeLessThanOrEqual(width - notice.x + 1);
    // It takes the title's place, so it is as far from the bar; the title returns there with the next good read.
    expect(current.y - (bar.y + bar.height)).toBeGreaterThanOrEqual(8);
    expect(notice.y).toBe(current.y);
    await readAgain(page, 'same');
    await expect(main(page).getByRole('status').filter({ hasText: 'nicht aktualisiert' })).toHaveCount(0);
    expect(await box(page.getByRole('heading', { level: 1 }))).toEqual(current);
  });
}

for (const { example, open, title, confirm, sends } of [
  {
    example: 'draft',
    open: ['Ausstellen'],
    title: 'Rechnung ausstellen?',
    confirm: 'Jetzt ausstellen',
    sends: 'issueInvoice',
  },
  {
    example: 'draft',
    open: ['Weitere Aktionen', 'Entwurf löschen'],
    title: 'Entwurf für „Familie Sommer“ löschen?',
    confirm: 'Endgültig löschen',
    sends: 'deleteInvoiceDraft',
  },
  {
    example: 'waiting',
    open: ['Freigeben'],
    title: 'Rechnung freigeben und ausstellen?',
    confirm: 'Freigeben',
    sends: 'issueInvoice',
  },
] as const) {
  test(`„${title}“ waits while the page's last read failed and goes on after the retry`, async ({ page }) => {
    await openDraft(page, example);
    const [control, item] = open;
    await main(page).getByRole('button', { name: control }).click();
    if (item) await page.getByRole('menuitem', { name: item }).click();
    const dialog = page.getByRole('alertdialog', { name: title });
    const press = dialog.getByRole('button', { name: confirm });
    await expect(press).toBeEnabled();
    await readAgain(page, 'failed');
    await expect(press).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeEnabled();
    const reason = dialog.getByRole('alert');
    await expect(reason).toContainText('Die Angaben konnten nicht aktualisiert werden');
    await expect(reason).toContainText('Du kannst fortfahren, sobald die aktuellen Angaben geladen sind.');
    await reason.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(reason).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
    await press.click();
    await expectHeldWrite(page, sends);
  });
}

test('„Rechnung zurückgeben?“ keeps its note while the last read failed and goes on after the retry', async ({
  page,
}) => {
  await openDraft(page, 'waiting');
  await main(page).getByRole('button', { name: 'Zurückgeben' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rechnung zurückgeben?' });
  const note = dialog.getByRole('textbox', { name: 'Hinweis fürs Büro' });
  await note.fill('Leistungszeitraum prüfen');
  await readAgain(page, 'failed');
  const retry = dialog.getByRole('alert').getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  const press = dialog.getByRole('button', { name: 'Zurückgeben' });
  await press.click();
  await expect(retry).toBeFocused();
  expect(await writes(page)).toEqual([]);
  await retry.press('Enter');
  await expect(retry).toHaveCount(0);
  await expect(note).toHaveValue('Leistungszeitraum prüfen');
  await press.click();
  await expectHeldWrite(page, 'returnInvoiceToDraft');
});

for (const [step, role] of [
  ['Freigeben', 'alertdialog'],
  ['Zurückgeben', 'dialog'],
] as const) {
  test(`Escape from „${step}“ over old data goes to the page's retry, as its step waits`, async ({
    page,
  }) => {
    await openDraft(page, 'waiting');
    await nextStep(page).getByRole('button', { name: step }).click();
    await expect(page.getByRole(role)).toBeVisible();
    await readAgain(page, 'failed');
    await page.keyboard.press('Escape');
    await expect(page.getByRole(role)).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();
  });
}

// The refusal of a version the office did not see (stale_version), in the open dialog.
const CHANGED_MEANWHILE =
  'Jemand hat die Rechnung inzwischen geändert. Lade die Seite neu und prüfe die Änderungen.';
/** The first line's text on the page below an open dialog, which takes the page's roles away. */
const lineBehindDialog = (page: Page) =>
  page.getByRole('listitem', { includeHidden: true }).filter({ hasText: /^1\./ }).getByLabel('Bezeichnung');

test('„Entwurf löschen“ never deletes a version saved after its confirmation opened', async ({ page }) => {
  await openDraft(page, 'draft');
  await main(page).getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: 'Entwurf löschen' }).click();
  await readAgain(page, 'newer');
  await expect(lineBehindDialog(page)).toHaveValue('Meisterstunde');
  const dialog = page.getByRole('alertdialog', { name: 'Entwurf für „Familie Sommer“ löschen?' });
  await dialog.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expectHeldWrite(page, 'deleteInvoiceDraft');
  expect((await writes(page))[0]?.input).toMatchObject({ expectedVersion: 3 });
  await answerHeldWrite(page, 'stale_version');
  await expect(dialog.getByRole('alert')).toHaveText(CHANGED_MEANWHILE);
});

test('„Zurückgeben“ never returns a version saved after its dialog opened, and keeps the note', async ({
  page,
}) => {
  await openDraft(page, 'waiting');
  await main(page).getByRole('button', { name: 'Zurückgeben' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rechnung zurückgeben?' });
  const note = dialog.getByRole('textbox', { name: 'Hinweis fürs Büro' });
  await note.fill('Leistungszeitraum prüfen');
  await readAgain(page, 'newer');
  await expect(textInDom(page, 'Meisterstunde')).not.toHaveCount(0);
  await dialog.getByRole('button', { name: 'Zurückgeben' }).click();
  await expectHeldWrite(page, 'returnInvoiceToDraft');
  expect((await writes(page))[0]?.input).toMatchObject({ expectedVersion: 3 });
  await answerHeldWrite(page, 'stale_version');
  await expect(dialog.getByRole('alert')).toHaveText(CHANGED_MEANWHILE);
  await expect(note).toHaveValue('Leistungszeitraum prüfen');
});

test('a newer version replaces an untouched draft at once', async ({ page }) => {
  await openDraft(page, 'draft');
  await readAgain(page, 'newer');
  await expect(firstLine(page).getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('Meisterstunde');
});

test('an empty draft says how it starts', async ({ page }) => {
  await openDraft(page, 'empty');
  await expect(visibleText(page, 'Noch keine Positionen')).toBeVisible();
  await page.getByRole('button', { name: 'Position hinzufügen' }).click();
  await expect(main(page).getByRole('textbox', { name: 'Bezeichnung' })).toHaveCount(1);
});

const SUBMITTED = 'Zur Freigabe vorgelegt von Max Mustermann am 19.11.2037, 09:05.';
const nextStep = (page: Page) => main(page).locator('[data-pattern-region="next"]');

test('a waiting invoice is a record: every figure and sentence to read, no field', async ({ page }) => {
  await openDraft(page, 'waiting');
  const text = await mainText(page);
  expect(
    [
      SUBMITTED,
      'Prüfe die Rechnung und gib sie frei, oder gib sie mit einem Hinweis zurück.',
      'Zur Freigabe',
      'Familie Sommer',
      'Monteurstunde',
      'Vielen Dank für den Auftrag. Wir berechnen die folgenden Leistungen:',
      'Bitte überweise den Betrag auf das unten genannte Konto.',
      'Leistung02.11.2037 bis 06.11.2037',
      'Zahlungsziel14 Tage',
    ].filter((part) => !text.includes(part)),
  ).toEqual([]);
  await expect(main(page).getByRole('textbox')).toHaveCount(0);

  await openDraft(page, 'waiting-final', { heading: 'Schlussrechnung' });
  const final = await mainText(page);
  expect([SUBMITTED, ...FINAL_SAYS].filter((part) => !final.includes(part))).toEqual([]);
  await expect(main(page).getByRole('textbox')).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: 'Skonto entfernen' })).toHaveCount(0);
});

test('a waiting Schlussrechnung with nothing left to pay names no term of payment, as its PDF will', async ({
  page,
}) => {
  const terms = () =>
    main(page)
      .getByRole('region', { name: 'Leistung und Zahlung' })
      .getByText(/^(Zahlungsziel|Skonto)$/);
  await openDraft(page, 'waiting-settled', { heading: 'Schlussrechnung' });
  await expect(visibleText(page, 'Zu zahlen')).toBeVisible();
  expect(await mainText(page)).toContain('Zu zahlen0,00 €');
  await expect(terms()).toHaveCount(0);
  await openDraft(page, 'waiting-unknown', { heading: 'Schlussrechnung' });
  await expect(terms()).toHaveText(['Zahlungsziel', 'Skonto']);
});

test('the Admin releases a waiting invoice as shown, and a refusal says why above the step', async ({
  page,
}) => {
  await openDraft(page, 'waiting-final', { heading: 'Schlussrechnung' });
  const step = nextStep(page);
  const preview = step.getByRole('link', { name: 'Vorschau' });
  await expect(preview).toHaveAttribute('target', '_blank');
  await expect(preview).toHaveAttribute(
    'href',
    '/api/rechnungen/vorschau?rechnung=96000000-0000-4000-8000-000000000203',
  );
  const release = step.getByRole('button', { name: 'Freigeben' });
  const confirmation = page.getByRole('alertdialog', { name: 'Rechnung freigeben und ausstellen?' });
  await release.click();
  await expect(confirmation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(release).toBeFocused();
  await release.click();
  await confirmation.getByRole('button', { name: 'Freigeben' }).click();
  await expectHeldWrite(page, 'issueInvoice');
  const [issue] = await writes(page);
  expect(issue?.input).toMatchObject({
    expectedVersion: 3,
    deductedInvoiceIds: ['96000000-0000-4000-8000-000000000301', '96000000-0000-4000-8000-000000000302'],
    expectedSkontoBasisPoints: 200,
  });
  await answerHeldWrite(page, 'findings');
  await expect(confirmation).toHaveCount(0);
  const findings = page.getByRole('alert').filter({ hasText: 'Die Rechnung besteht die Prüfung nicht' });
  await expect(findings.getByRole('link', { name: /^Rechnungsempfänger: Name/ })).toBeVisible();
  expect((await box(findings)).y).toBeLessThan((await box(step)).y);
  await expect(release).toBeEnabled();
});

test('the Admin returns a waiting invoice with a note, and a failed return keeps it', async ({ page }) => {
  await openDraft(page, 'waiting');
  const open = nextStep(page).getByRole('button', { name: 'Zurückgeben' });
  const dialog = page.getByRole('dialog', { name: 'Rechnung zurückgeben?' });
  await open.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  const note = dialog.getByRole('textbox', { name: 'Hinweis fürs Büro' });
  await note.fill('Leistungszeitraum prüfen');
  await dialog.getByRole('button', { name: 'Zurückgeben' }).click();
  await expectHeldWrite(page, 'returnInvoiceToDraft');
  const [back] = await writes(page);
  expect(back?.input).toMatchObject({ expectedVersion: 3, note: 'Leistungszeitraum prüfen' });
  await answerHeldWrite(page, 'return_failed');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(note).toHaveValue('Leistungszeitraum prüfen');
});

test('an open release or return closes when its viewer is no Admin any more', async ({ page }) => {
  for (const [step, role] of [
    ['Freigeben', 'alertdialog'],
    ['Zurückgeben', 'dialog'],
  ] as const) {
    await openDraft(page, 'waiting');
    await nextStep(page).getByRole('button', { name: step }).click();
    await expect(page.getByRole(role)).toBeVisible();
    await page.evaluate(() => window.uiContractLoseAdmin?.());
    await expect(page.getByRole(role)).toHaveCount(0);
    await expect(main(page).getByRole('button')).toHaveCount(0);
  }
});

test('Büro reads who submitted a waiting invoice and gets no step', async ({ page }) => {
  await openDraft(page, 'waiting-buero');
  await expect(nextStep(page)).toContainText(SUBMITTED);
  await expect(nextStep(page)).toContainText('Bis ein Admin sie freigibt oder zurückgibt');
  await expect(main(page).getByRole('button')).toHaveCount(0);
  await expect(main(page).getByRole('link', { name: 'Vorschau' })).toHaveCount(0);
});

const showPath = (page: Page, path: string) =>
  page.evaluate((href) => window.uiContractDraftPath?.(href), path);

async function followInvoiceLink(page: Page, name: string | RegExp) {
  const link = page.getByRole('link', { name, exact: true });
  const href = await link.getAttribute('href');
  if (!href) throw new Error('Missing invoice destination');
  // Next runs onNavigate before the destination replaces this view.
  await page.evaluate(() =>
    window.addEventListener('click', (event) => event.preventDefault(), { once: true }),
  );
  await link.click();
  await showPath(page, href);
  return href;
}

for (const [label, title] of [
  ['Alles Offene abrechnen', 'Rechnungsentwurf'],
  ['Abschlagsrechnung erstellen', 'Abschlagsrechnung'],
  ['Rechnung erstellen', 'Rechnungsentwurf'],
] as const) {
  test(`${label} opens with the draft form before its read answers`, async ({ page }) => {
    await openDraft(page, 'openers', { heading: 'RE-2037-101' });
    const service = label === 'Rechnung erstellen';
    await showPath(page, service ? '/service/faelle/1' : '/auftraege/AUF-1');
    await page.getByRole('button', { name: label, exact: true }).click();
    if (service) {
      await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
      await expectHeldWrite(page, 'createInvoice');
    } else if (label === 'Alles Offene abrechnen') {
      await expectHeldWrite(page, 'saveRemainingBillingStep');
      await answerHeldWrite(page, null);
      await expectHeldWrite(page, 'saveRemainingBillingStep', 'createInvoiceDraftFromStep');
    } else await expectHeldWrite(page, 'createInvoiceDraftFromStep');
    await answerHeldWrite(page, null);
    await expect
      .poll(() => page.evaluate(() => window.uiContractServices.navigation.at(-1)))
      .toMatch(/^\/rechnungen\//);
    await page.evaluate(() =>
      window.uiContractDraftPath?.(window.uiContractServices.navigation.at(-1) ?? ''),
    );
    await expect(main(page).getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(main(page).getByText('Zahlungsziel in Tagen')).toBeVisible();
  });
}

async function expectWaitingPreview(page: Page, title: string) {
  await expect(main(page).getByRole('heading', { name: title, exact: true })).toBeVisible();
  // The disabled action is a placeholder. It holds the button's place without showing its label.
  const release = await box(nextStep(page).getByText('Freigeben', { exact: true }));
  expect(release.height).toBeGreaterThan(0);
}

for (const [label, field] of [
  ['Rechnung ohne Nummer', 'Zahlungsziel in Tagen'],
  ['Schlussrechnung ohne Nummer', 'Freigeben'],
  ['Rechnung RE-2037-101', null],
] as const) {
  test(`billing history opens ${label} in its known state`, async ({ page }) => {
    await openDraft(page, 'openers', { heading: 'RE-2037-101' });
    await showPath(page, '/auftraege/AUF-1/abrechnung');
    await followInvoiceLink(page, label);
    if (field === 'Freigeben') await expectWaitingPreview(page, 'Schlussrechnung');
    else if (field) await expect(main(page).getByText(field, { exact: true })).toBeVisible();
    else await expect(main(page).getByRole('heading', { name: 'Versand', exact: true })).toBeVisible();
  });
}

for (const [state, label] of [
  ['a draft with its form', /^Ohne Nummer.*Entwurf/],
  ['a waiting draft with its release', /^Ohne Nummer · Schlussrechnung/],
  ['an issued invoice with its record', /^RE-2037-101/],
] as const) {
  test(`the customer page opens ${state} before its read answers`, async ({ page }) => {
    await openDraft(page, 'openers', { heading: 'RE-2037-101' });
    await showPath(page, '/kunden/95600000-0000-4000-8000-000000000301');
    await followInvoiceLink(page, label);
    if (state === 'a draft with its form')
      await expect(main(page).getByText('Zahlungsziel in Tagen', { exact: true })).toBeVisible();
    else if (state === 'a waiting draft with its release')
      await expectWaitingPreview(page, 'Schlussrechnung');
    else await expect(main(page).getByRole('heading', { name: 'Versand', exact: true })).toBeVisible();
  });
}

test('a correction opens with the draft form before its read answers', async ({ page }) => {
  await openDraft(page, 'openers', { heading: 'RE-2037-101' });
  await page.getByRole('button', { name: 'Korrigieren', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Menge falsch');
  await dialog.getByRole('button', { name: 'Stornieren und Entwurf anlegen' }).click();
  await expectHeldWrite(page, 'cancelInvoice');
  await answerHeldWrite(page, null);
  await expect(page).toHaveURL(/\/rechnungen\/[^/]+$/);
  await showPath(page, new URL(page.url()).pathname);
  await expect(main(page).getByText('Zahlungsziel in Tagen')).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Rechnungsentwurf' })).toBeVisible();
});

test('a failed release opens the waiting draft only while it is still in the queue', async ({ page }) => {
  await openDraft(page, 'openers', { heading: 'RE-2037-101' });
  const href = await followInvoiceLink(page, 'Familie Frühlingsfeld');
  await expectWaitingPreview(page, 'Rechnungsentwurf');
  // After leaving and issuing that invoice, opening the same address has no waiting preview.
  await showPath(page, '/rechnungen');
  await expect(page.getByRole('link', { name: 'Familie Frühlingsfeld' })).toBeVisible();
  await showPath(page, href);
  await expect(main(page).getByRole('heading', { name: 'Versand', exact: true })).toBeVisible();
});

for (const name of ['Familie Winter', 'Familie Herbst']) {
  test(`a release notice outside the queue keeps the default invoice view for ${name}`, async ({ page }) => {
    await openDraft(page, 'openers', { heading: 'RE-2037-101' });
    await followInvoiceLink(page, name);
    await expect(main(page).getByRole('heading', { name: 'Versand', exact: true })).toBeVisible();
  });
}

for (const width of [375, 768, 1280, 1920]) {
  test(`at ${width} px the loading view holds the waiting record's places`, async ({ page }) => {
    const spots = async () => ({
      title: await box(main(page).getByRole('heading', { level: 1 })),
      step: await box(nextStep(page)),
      release: await box(nextStep(page).getByText('Freigeben', { exact: true })),
      preview: await box(nextStep(page).getByText('Vorschau', { exact: true })),
      positions: await box(main(page).getByRole('heading', { name: 'Positionen' })),
    });
    await openDraft(page, 'waiting-loading', { width, heading: 'Rechnung' });
    await page.getByRole('button', { name: 'Entwurf öffnen' }).click();
    await expect(main(page).getByRole('heading', { level: 1, name: 'Rechnungsentwurf' })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    const loading = await spots();
    await openDraft(page, 'waiting', { width });
    const ready = await spots();
    for (const [name, place] of Object.entries(ready)) {
      const held = Object.entries(loading).find(([key]) => key === name)?.[1];
      expect(Math.abs(place.y - (held?.y ?? Infinity)), `${name} moves down or up`).toBeLessThanOrEqual(8);
      expect(Math.abs(place.x - (held?.x ?? Infinity)), `${name} moves sideways`).toBeLessThanOrEqual(8);
    }
  });
}

/** Where the parts of a draft stand, as its loading view holds them. */
async function places(page: Page) {
  // The form marks a required field, the loading view does not.
  const field = (scope: Locator, label: string) => box(scope.getByText(new RegExp(`^${label}\\s*\\*?$`)));
  const line = firstLine(page);
  return {
    title: await box(main(page).getByRole('heading', { level: 1 })),
    customer: await field(main(page), 'Kunde'),
    line: await box(line),
    quantity: await field(line, 'Menge'),
    unit: await field(line, 'Einheit'),
    due: await field(main(page), 'Zahlungsziel in Tagen'),
    closing: await field(main(page), 'Schlusstext'),
    save: await box(main(page).getByText('Speichern', { exact: true })),
  };
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`at ${width} px the loading view holds the draft's places, and its amounts end on one line`, async ({
    page,
  }) => {
    await openDraft(page, 'loading', { width, heading: 'Rechnung' });
    await page.getByRole('button', { name: 'Entwurf öffnen' }).click();
    await expect(main(page).getByRole('heading', { level: 1, name: 'Rechnungsentwurf' })).toBeVisible();
    // The fixture's button stands below the page, so its press scrolled there.
    await page.evaluate(() => window.scrollTo(0, 0));
    const loading = await places(page);
    await openDraft(page, 'plain', { width });
    const ready = await places(page);
    for (const [name, place] of Object.entries(ready)) {
      const held = Object.entries(loading).find(([key]) => key === name)?.[1];
      expect(Math.abs(place.y - (held?.y ?? Infinity)), `${name} moves down or up`).toBeLessThanOrEqual(8);
      expect(Math.abs(place.x - (held?.x ?? Infinity)), `${name} moves sideways`).toBeLessThanOrEqual(8);
    }
    const oneRow = width >= 1024;
    expect(ready.unit.y > ready.quantity.y).toBe(!oneRow);
    expect(ready.unit.x > ready.quantity.x).toBe(oneRow);
    const line = firstLine(page);
    const ends = await Promise.all(
      [
        line.getByText('259,00 €'),
        line.getByRole('button', { name: 'Position 1 entfernen' }),
        main(page).getByRole('region', { name: 'Summen' }),
      ].map(async (part) => {
        const { x, width: wide } = await box(part);
        return Math.round(x + wide);
      }),
    );
    expect(new Set(ends).size).toBe(1);
  });
}

for (const width of [320, 375, 768, 1280]) {
  test(`at ${width} px nothing of a draft with long words and amounts leaves the page`, async ({ page }) => {
    await openDraft(page, 'long', { width });
    await expect(firstLine(page)).toBeVisible();
    const wide = await main(page).evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>('*')]
        .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
        .map((element) => element.outerHTML.slice(0, 120)),
    );
    expect(wide).toEqual([]);
  });
}

test('beside the navigation at 1024 px the amounts share one line and the longest net amount fits', async ({
  page,
}) => {
  await openDraft(page, 'long', { width: 1024 });
  // The app's rail takes 248 px of the window.
  await page.addStyleTag({ content: 'main { width: 776px }' });
  const line = firstLine(page);
  const fields = [
    line.getByRole('textbox', { name: 'Menge' }),
    line.getByRole('combobox', { name: 'Einheit' }),
    line.getByRole('textbox', { name: 'Einzelpreis netto' }),
    line.getByRole('combobox', { name: 'USt.' }),
  ];
  const tops = await Promise.all(fields.map(async (field) => (await box(field)).y));
  expect(new Set(tops).size).toBe(1);
  const net = await line.getByText('998.999.990,01 €').evaluate((cell) => {
    const text = document.createRange();
    text.selectNodeContents(cell);
    const { left, right } = text.getBoundingClientRect();
    return { left, right };
  });
  const tax = await box(line.getByRole('combobox', { name: 'USt.' }));
  expect(net.left).toBeGreaterThan(tax.x + tax.width);
  // The fields use the full column under the page's floating menu.
  const menu = await box(main(page).getByRole('button', { name: 'Weitere Aktionen' }));
  const save = await box(saveButton(page));
  expect(Math.round(net.right)).toBe(Math.round(save.x + save.width));
  expect(Math.round(save.x + save.width)).toBe(Math.round(menu.x + menu.width));
});

test('on a phone the save comes last, over the full width', async ({ page }) => {
  await openDraft(page, 'draft', { width: 375 });
  const actions = main(page).locator('[data-pattern-region="actions"]');
  await expect(actions.getByRole('link', { name: 'Abbrechen' })).toBeHidden();
  const [preview, issue, save, row] = await Promise.all([
    box(actions.getByRole('link', { name: 'Vorschau' })),
    box(actions.getByRole('button', { name: 'Ausstellen' })),
    box(saveButton(page)),
    box(actions),
  ]);
  expect(preview.height).toBe(44);
  expect(issue.y).toBeGreaterThan(preview.y);
  expect(save.y).toBeGreaterThan(issue.y);
  expect([preview.width, issue.width, save.width]).toEqual([row.width, row.width, row.width]);
});

for (const example of ['final', 'returned', 'waiting', 'waiting-final'] as const) {
  test(`an invoice before its issue has no accessibility violation: ${example}`, async ({ page }) => {
    await openDraft(page, example, {
      heading: example.endsWith('final') ? 'Schlussrechnung' : 'Rechnungsentwurf',
    });
    await expectNoAxeViolations(page, `invoice-draft ${example}`, { include: 'main' });
  });
}

for (const [draft, action, write, width] of [
  ['submitMissingDate', 'Zur Freigabe vorlegen', 'submitInvoiceForRelease', 375],
  ['missingDate', 'Ausstellen', 'issueInvoice', 1280],
  ['missingDate', 'Ausstellen', 'issueInvoice', 375],
] as const) {
  test(`${action} focuses a missing service date and keeps every finding at the buttons at ${width}`, async ({
    page,
  }) => {
    await openDraft(page, draft, { width });
    const activate = (button: Locator) => (width === 375 ? button.click() : button.press('Enter'));
    await activate(main(page).getByRole('button', { name: action, exact: true }));
    if (write === 'issueInvoice') await activate(page.getByRole('button', { name: 'Jetzt ausstellen' }));
    await expectHeldWrite(page, write);
    await answerHeldWrite(page, 'incomplete');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    const date = page.getByRole('group', { name: 'Leistungsdatum', exact: true });
    await expect(date).toBeFocused();
    await expect(date).toBeInViewport({ ratio: 1 });
    await expect(date).toHaveAccessibleDescription(/Leistungsdatum/);
    const reasons = formFeedback(page).getByRole('listitem');
    await expect(reasons).toHaveText([
      'Leistungsdatum oder Leistungszeitraum',
      /Anschrift des Rechnungsempfängers/,
    ]);
    await expect(reasons.getByRole('link')).toHaveAttribute('href', '/kunden/kunde-1');
    await formFeedback(page).scrollIntoViewIfNeeded();
    await expect(formFeedback(page).getByRole('list')).toBeInViewport({ ratio: 1 });
  });
}

for (const input of ['keyboard', 'pointer'] as const) {
  test(`issuing by ${input} keeps focus inside on failure and returns it on dismissal or success`, async ({
    page,
  }) => {
    await openDraft(page, 'draft');
    const activate = (button: Locator) => (input === 'keyboard' ? button.press('Enter') : button.click());
    const opener = main(page).getByRole('button', { name: 'Ausstellen', exact: true });
    const dialog = page.getByRole('alertdialog');
    const confirm = dialog.getByRole('button', { name: 'Jetzt ausstellen' });
    await activate(opener);
    await activate(dialog.getByRole('button', { name: 'Abbrechen' }));
    await expect(opener).toBeFocused();
    await activate(opener);
    await activate(confirm);
    await expectHeldWrite(page, 'issueInvoice');
    await answerHeldWrite(page, 'issue_failed');
    await expect(dialog.getByRole('alert')).toBeVisible();
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await activate(opener);
    await activate(confirm);
    await expectHeldWrite(page, 'issueInvoice', 'issueInvoice');
    await page.evaluate(() => {
      window.uiContractInvoiceDraft = 'issued';
    });
    await answerHeldWrite(page, 'issued');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toHaveCount(0);
    await expect(main(page).getByRole('link', { name: 'Original öffnen', exact: true })).toBeFocused();
  });
}
