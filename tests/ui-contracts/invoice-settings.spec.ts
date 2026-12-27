import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Einstellungen → Rechnungen ("Invoice settings"): what each form sends, and what stays after a refusal. The
// server refuses the same (lib/testing/fixtures/invoice-number-series-boundaries.ts).
const ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
const STANDARD_ID = '00000000-0000-4000-8000-0000000000a1';
const OTHER_ID = '00000000-0000-4000-8000-0000000000b1';
const LONG_NAME = 'Kundendienst und Wartung für Hausverwaltungen im Landkreis';

const series = (change: object) => ({
  id: OTHER_ID,
  name: LONG_NAME,
  numberPrefix: 'KD-',
  numberWithYear: true,
  numberMinDigits: 3,
  nextNumber: 1,
  nextInvoiceNumber: 'KD-2037-001',
  numbersFixed: false,
  active: true,
  version: 4,
  ...change,
});
const STANDARD = series({
  id: STANDARD_ID,
  name: 'Standard',
  numberPrefix: 'RE-',
  nextNumber: 57,
  nextInvoiceNumber: 'RE-2037-057',
  version: 1,
});
const REASSIGNED = {
  rechnung: OTHER_ID,
  anzahlungsrechnung: STANDARD_ID,
  abschlagsrechnung: STANDARD_ID,
  schlussrechnung: STANDARD_ID,
};
const showSeries = (page: Page, ...shown: ReturnType<typeof series>[]) =>
  page.evaluate((next) => window.uiContractInvoiceNumbering?.({ series: next }), shown);
const inputs = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));

test('a taken name is refused at its field, keeps the draft, and the next save sends the shown version', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-settings');
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const editor = page.getByRole('form', { name: 'Standard' });
  const name = editor.getByRole('textbox', { name: 'Name' });
  await name.fill(' Notdienst ');
  await editor.getByRole('checkbox', { name: 'Aktiv' }).click();
  await name.press('Enter');
  await name.press('Enter');
  await expectHeldWrite(page, 'saveInvoiceNumberSeries');
  const edit = page.getByRole('button', { name: 'Bearbeiten' });
  await expect(edit).toBeDisabled();
  await answerHeldWrite(page, 'invoice_series_name_taken');
  await expect(edit).toBeEnabled();
  await expect(name).toHaveAccessibleDescription('Es gibt schon einen Nummernkreis mit diesem Namen.');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(' Notdienst ');

  await editor.getByRole('button', { name: 'Nummernkreis speichern' }).click();
  await expectHeldWrite(page, 'saveInvoiceNumberSeries', 'saveInvoiceNumberSeries');
  expect((await inputs(page))[1]).toEqual({
    organizationId: ORGANIZATION_ID,
    series: { id: STANDARD_ID, expectedVersion: 1 },
    values: {
      name: 'Notdienst',
      numberPrefix: 'RE-',
      numberWithYear: true,
      numberMinDigits: 3,
      nextNumber: 57,
      numberYear: 2037,
      active: false,
    },
  });
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Nummernkreis gespeichert.')).toBeVisible();
  await expect(editor).toHaveCount(0);
});

test('a series that issued an invoice locks its format and is never removed; its name and state stay open', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-settings');
  await showSeries(page, STANDARD, series({ numbersFixed: true, active: false }));
  const row = page.getByRole('listitem').filter({ hasText: LONG_NAME });
  await expect(row).toContainText('Inaktiv');
  await expect(row).toContainText('Für keine Rechnungsart');
  // Every row has its own name for the same visible word.
  await page.getByRole('button', { name: `Bearbeiten, Nummernkreis ${LONG_NAME}`, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Entfernen' })).toHaveCount(0);
  await expect(row).toContainText('bleiben Präfix, Jahr, Stellen und Nummer fest');
  for (const label of ['Präfix', 'Mindestens Stellen', 'Nächste Nummer'])
    await expect(row.getByRole('textbox', { name: label })).toBeDisabled();
  await expect(row.getByRole('checkbox', { name: 'Jahr in der Nummer' })).toBeDisabled();
  await expect(row.getByRole('textbox', { name: 'Name' })).toBeEditable();
  await expect(row.getByRole('checkbox', { name: 'Aktiv' })).toBeEnabled();
});

test('only an unused series without an invoice can be removed, from its editor, and a refusal stays visible after collapse', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-settings');
  await showSeries(page, STANDARD, series({ nextInvoiceNumber: null }));
  const row = page.getByRole('listitem').filter({ hasText: LONG_NAME });
  await expect(row).toContainText('Ausgeschöpft: Es gibt keine weitere Nummer.');
  const remove = page.getByRole('button', { name: 'Entfernen' });
  await expect(remove).toHaveCount(0);
  for (const edit of await page.getByRole('button', { name: 'Bearbeiten' }).all()) await edit.click();
  await expect(remove).toHaveCount(1);
  await row.getByRole('button', { name: 'Entfernen' }).click();
  await expectHeldWrite(page, 'deleteInvoiceNumberSeries');
  expect(await inputs(page)).toEqual([
    { organizationId: ORGANIZATION_ID, seriesId: OTHER_ID, expectedVersion: 4 },
  ]);
  await row.getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(remove).toHaveCount(0);
  await answerHeldWrite(page, 'invoice_series_in_use');
  await expect(row.getByRole('alert')).toContainText('Eine Rechnungsart nutzt diesen Nummernkreis.');
  const assign = (rechnung: string) =>
    page.evaluate(
      ({ rechnung, standard }) =>
        window.uiContractInvoiceNumbering?.({
          kinds: {
            rechnung,
            anzahlungsrechnung: standard,
            abschlagsrechnung: standard,
            schlussrechnung: standard,
          },
        }),
      { rechnung, standard: STANDARD_ID },
    );
  await assign(OTHER_ID);
  await expect(row).toContainText('Für Rechnung');
  await assign(STANDARD_ID);
  await expect(row).toContainText('Für keine Rechnungsart');
  await expect(row.getByRole('alert')).toHaveCount(0);
});

test('a new series starts with the year and the number 1, and invalid input is marked and sends nothing', async ({
  page,
}) => {
  await openContractFixture(page, 'invoice-settings');
  const add = page.getByRole('button', { name: 'Nummernkreis hinzufügen' });
  await add.click();
  const editor = page.getByRole('form', { name: 'Nummernkreis hinzufügen' });
  await editor.getByRole('textbox', { name: 'Präfix' }).fill('K D');
  await editor.getByRole('button', { name: 'Nummernkreis anlegen' }).click();
  const name = editor.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription('Gib einen Namen mit höchstens 60 Zeichen an.');
  await expect(editor.getByRole('textbox', { name: 'Präfix' })).toHaveAccessibleDescription(
    'Höchstens 20 Zeichen: Buchstaben, Ziffern und . _ / -.',
  );
  expect(await inputs(page)).toEqual([]);

  await name.fill('Kundendienst');
  await editor.getByRole('textbox', { name: 'Präfix' }).fill('KD-');
  await name.press('Enter');
  await expectHeldWrite(page, 'saveInvoiceNumberSeries');
  await expect(add).toBeDisabled();
  expect(await inputs(page)).toEqual([
    {
      organizationId: ORGANIZATION_ID,
      series: null,
      values: {
        name: 'Kundendienst',
        numberPrefix: 'KD-',
        numberWithYear: true,
        numberMinDigits: 3,
        nextNumber: 1,
        numberYear: 2037,
        active: true,
      },
    },
  ]);
  await answerHeldWrite(page, 'invoice_series_name_taken');
  await expect(name).toHaveValue('Kundendienst');
  await expect(name).toHaveAccessibleDescription('Es gibt schon einen Nummernkreis mit diesem Namen.');
  await expect(add).toBeEnabled();
  await name.fill('Montage');
  await name.press('Enter');
  await expectHeldWrite(page, 'saveInvoiceNumberSeries', 'saveInvoiceNumberSeries');
  await answerHeldWrite(page, null);
  await expect(editor).toHaveCount(0);
});

test('a kind chooses among the active series, and a refused save keeps the choice', async ({ page }) => {
  await openContractFixture(page, 'invoice-settings');
  await showSeries(page, STANDARD, series({}), series({ id: 'inactive', name: 'Altbestand', active: false }));
  const form = page.getByRole('form', { name: 'Nummernkreis je Rechnungsart' });
  const progress = form.getByRole('combobox', { name: 'Abschlagsrechnung' });
  await progress.click();
  await expect(page.getByRole('option')).toHaveText(['Standard', LONG_NAME]);
  await page.getByRole('option', { name: LONG_NAME }).click();
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'setInvoiceKindSeries');
  expect(await inputs(page)).toEqual([
    {
      organizationId: ORGANIZATION_ID,
      kinds: {
        rechnung: STANDARD_ID,
        anzahlungsrechnung: STANDARD_ID,
        abschlagsrechnung: OTHER_ID,
        schlussrechnung: STANDARD_ID,
      },
    },
  ]);
  await answerHeldWrite(page, 'invoice_series_inactive');
  await expect(form).toContainText('Ein gewählter Nummernkreis ist nicht mehr aktiv. Lade die Seite neu.');
  await expect(progress).toHaveText(LONG_NAME);
  await page.evaluate(() => window.uiContractInvoiceSettingsAsOffice?.());
  await expect(page.getByRole('combobox', { name: 'Abschlagsrechnung' })).toHaveText('Standard');
});

test('a refresh replaces saved assignments before reconciling an inactive draft series', async ({ page }) => {
  await openContractFixture(page, 'invoice-settings');
  const extra = series({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Montage' });
  await showSeries(page, STANDARD, series({}), extra);
  const form = page.getByRole('form', { name: 'Nummernkreis je Rechnungsart' });
  const invoice = form.getByRole('combobox', { name: 'Rechnung', exact: true });
  const progress = form.getByRole('combobox', { name: 'Abschlagsrechnung' });
  await progress.click();
  await page.getByRole('option', { name: 'Montage' }).click();
  await page.evaluate((read) => window.uiContractInvoiceNumbering?.(read), {
    series: [STANDARD, series({}), { ...extra, active: false }],
    kinds: REASSIGNED,
  });
  await expect(progress).toHaveText('Standard');
  await expect(invoice).toHaveText(LONG_NAME);
  await progress.click();
  await page.getByRole('option', { name: LONG_NAME }).click();
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'setInvoiceKindSeries');
  expect(await inputs(page)).toEqual([
    { organizationId: ORGANIZATION_ID, kinds: { ...REASSIGNED, abschlagsrechnung: OTHER_ID } },
  ]);
  await answerHeldWrite(page, null);
});

for (const refresh of ['saved assignments', 'edit permission'] as const)
  test(`a refused kind save stays visible after the ${refresh} change`, async ({ page }) => {
    await openContractFixture(page, 'invoice-settings');
    await showSeries(page, STANDARD, series({}));
    const form = page.getByRole('form', { name: 'Nummernkreis je Rechnungsart' });
    await form.getByRole('combobox', { name: 'Abschlagsrechnung' }).click();
    await page.getByRole('option', { name: LONG_NAME }).click();
    await form.getByRole('button', { name: 'Speichern' }).click();
    await expectHeldWrite(page, 'setInvoiceKindSeries');
    if (refresh === 'saved assignments') {
      await page.evaluate((kinds) => window.uiContractInvoiceNumbering?.({ kinds }), REASSIGNED);
      await expect(form.getByRole('combobox', { name: 'Rechnung', exact: true })).toHaveText(LONG_NAME);
    } else {
      await page.evaluate(() => window.uiContractInvoiceSettingsAsOffice?.());
      await expect(form).toHaveCount(0);
    }
    await answerHeldWrite(page, 'save_failed');
    const message = 'Die Zuordnung konnte nicht gespeichert werden.';
    if (refresh === 'saved assignments') await expect(form.getByRole('alert')).toContainText(message);
    else await expect(visibleText(page, message)).toBeVisible();
  });

test('a removed series drops out of the draft and the save while other choices stay', async ({ page }) => {
  await openContractFixture(page, 'invoice-settings');
  const extra = series({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Montage' });
  await showSeries(page, STANDARD, series({}), extra);
  const form = page.getByRole('form', { name: 'Nummernkreis je Rechnungsart' });
  const invoice = form.getByRole('combobox', { name: 'Rechnung', exact: true });
  await invoice.click();
  await page.getByRole('option', { name: LONG_NAME }).click();
  const progress = form.getByRole('combobox', { name: 'Abschlagsrechnung' });
  await progress.click();
  await page.getByRole('option', { name: 'Montage' }).click();
  await showSeries(page, STANDARD, extra);
  await expect(invoice).toHaveText('Standard');
  await expect(progress).toHaveText('Montage');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expectHeldWrite(page, 'setInvoiceKindSeries');
  expect(await inputs(page)).toMatchObject([
    { kinds: { rechnung: STANDARD_ID, abschlagsrechnung: extra.id } },
  ]);
  await answerHeldWrite(page, null);
});

test('Büro reads the series and the kinds without a control that changes them', async ({ page }) => {
  await openContractFixture(page, 'invoice-settings');
  await page.evaluate(() => window.uiContractInvoiceSettingsAsOffice?.());
  await expect(visibleText(page, 'RE-2037-057')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Nur Admins ändern die Nummernkreise.');
  const kinds = page.getByRole('combobox');
  await expect(kinds).toHaveCount(4);
  for (const kind of await kinds.all()) await expect(kind).toBeDisabled();
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
});
