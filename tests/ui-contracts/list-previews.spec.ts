import { expect, test, type Page } from '@playwright/test';

import { CUSTOMER_PREVIEW, INVOICE_PREVIEW } from './list-preview-data';
import { customerRowActionsButton } from '../golden/support/steps/customers';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The customer and the invoice list with the chosen row's preview beside them; each preview read is held
// until the spec answers it (preview-read-boundaries.ts).

const reads = (page: Page) => page.evaluate(() => window.previewReadContract.requests);
const answer = (page: Page, index: number, result: unknown) =>
  page.evaluate(([read, value]) => window.previewReadContract.answer(read, value), [index, result] as const);
/** Whether the preview's code reached the browser; without it nothing can read. */
const previewLoaded = (page: Page) => page.evaluate(() => 'previewReadContract' in window);
const navigations = (page: Page) => page.evaluate(() => window.listNavigationContract.requests);

const CURRENT_ID = '10000000-0000-4000-8000-000000000003';
const OTHER_ID = '10000000-0000-4000-8000-000000000005';
const customerRow = (id: string, name: string, phone: string | null) => ({
  id,
  organizationId: '10000000-0000-4000-8000-000000000001',
  name,
  clientType: 'privat',
  customerNumber: null,
  email: null,
  phone,
  address: null,
  notes: null,
  createdAt: '',
  updatedAt: '',
});

/** The customer list with „Aktueller Stand“ first, which a refresh then puts below another customer. */
async function openCustomers(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1080 });
  await page.route('**/api/customer-page?*', (route) =>
    route.fulfill({
      json: {
        clients: [
          customerRow(OTHER_ID, 'Abel Hausverwaltung', null),
          customerRow(CURRENT_ID, 'Aktueller Stand', '0561 5550199'),
        ],
        total: 62,
      },
    }),
  );
  await openContractFixture(page, 'customer', { stylesheet: true, heading: 'Kunden' });
  await page.getByRole('button', { name: 'Tabelle aktualisieren' }).click();
  await expect(page.getByRole('row', { name: /Abel Hausverwaltung/ })).toBeVisible();
  return page.getByRole('complementary');
}
const customerAnswer = (preview: Partial<typeof CUSTOMER_PREVIEW> = {}) => ({
  success: true,
  preview: { ...CUSTOMER_PREVIEW, ...preview },
});

test('a wide list shows the chosen customer beside it and drops the late answer of the one before', async ({
  page,
}) => {
  const pane = await openCustomers(page, 1920);
  const row = page.getByRole('row', { name: /Abel Hausverwaltung/ });
  const opener = row.getByRole('button', { name: 'Vorschau: Abel Hausverwaltung, —' });
  // The first customer stays beside the list when a refresh puts another one above, with its new number.
  await expect(pane.getByRole('heading', { name: 'Aktueller Stand' })).toBeVisible();
  await expect(pane.getByText('Ohne Nummer')).toBeVisible();
  await expect(pane.getByText('0561 5550199')).toBeVisible();
  await expect.poll(() => reads(page)).toEqual([CURRENT_ID]);

  // A row shows its customer at once, before the read answers; its name still opens the page.
  await row.getByRole('cell', { name: 'Privat', exact: true }).click();
  await expect(pane.getByRole('heading', { name: 'Abel Hausverwaltung' })).toBeVisible();
  await expect(opener).toHaveAttribute('aria-pressed', 'true');
  const path = `/kunden/${OTHER_ID}`;
  await expect(row.getByRole('link')).toHaveAttribute('href', path);
  await expect(pane.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute('href', path);
  await expect.poll(() => reads(page)).toEqual([CURRENT_ID, OTHER_ID]);
  await answer(page, 1, customerAnswer({ nextFollowUp: null, doNotContact: null, work: [], workTotal: 0 }));
  await expect(pane.getByText('Keine offenen Aufträge')).toBeVisible();
  await answer(page, 0, customerAnswer());
  await expect(pane.getByText('Angebot besprechen')).toHaveCount(0);

  // Closing gives the focus back to the row, and the row opens it again.
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.press('Enter');
  await expect(pane.getByRole('heading', { name: 'Abel Hausverwaltung' })).toBeVisible();
  expect(await navigations(page)).toEqual([]);
});

test('the customer preview names what is due and calls only through the contact check', async ({ page }) => {
  const pane = await openCustomers(page, 1920);
  await expect.poll(() => reads(page)).toHaveLength(1);
  await answer(page, 0, { success: false, error: 'load_failed' });
  await expect(pane.getByRole('alert')).toContainText(
    'Ansprechpartner, offene Aufträge und Projekte sowie Nachfassaktionen konnten nicht geladen werden',
  );
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect.poll(() => reads(page)).toHaveLength(2);
  await answer(page, 1, customerAnswer());

  await expect(pane.getByText('Erst im Büro fragen')).toBeVisible();
  await expect(pane.getByText('Nächster Schritt: Angebot besprechen')).toBeVisible();
  await expect(pane.getByRole('link', { name: 'Nachfassaktion öffnen' })).toHaveAttribute(
    'href',
    `/kunden/${CURRENT_ID}?followUp=contract-follow-up#nachfassaktionen`,
  );
  await expect(pane.getByRole('listitem').filter({ hasText: 'Pumpe tauschen' })).toContainText(
    'Nächster Einsatz',
  );
  const parked = pane.getByRole('listitem').filter({ hasText: 'Speicher entkalken' });
  await expect(parked).toContainText('Geparkt');
  await expect(parked).not.toContainText('Nicht begonnen');
  await expect(pane.getByRole('link', { name: 'Alle 7 Aufträge & Projekte anzeigen' })).toHaveAttribute(
    'href',
    `/kunden/${CURRENT_ID}#arbeit`,
  );
  const check = page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' });
  // The customer's own number and a contact's go the same way.
  for (const number of ['0561 5550199', '0561 5550142']) {
    await pane.getByRole('link', { name: number }).click();
    await expect(check).toBeVisible();
    await check.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(check).toBeHidden();
  }
  expect(await page.evaluate(() => window.uiContractOpenedLinks ?? [])).toEqual([]);
});

test('a removed customer leaves the preview, and an outdated list takes its number away', async ({
  page,
}) => {
  const pane = await openCustomers(page, 1920);
  const row = page.getByRole('row', { name: /Abel Hausverwaltung/ });
  await row.getByRole('cell', { name: 'Privat', exact: true }).click();
  await expect(pane.getByRole('heading', { name: 'Abel Hausverwaltung' })).toBeVisible();
  await page.route('**/api/customer-page?*', (route) => route.fulfill({ status: 500, json: {} }));
  await customerRowActionsButton(page, 'Abel Hausverwaltung').click();
  await page.getByRole('menuitem', { name: 'Archivieren' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archivieren' }).click();
  await expectHeldWrite(page, 'archiveClient');
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Die Kundenliste konnte nicht aktualisiert werden.')).toBeVisible();
  await expect(pane.getByRole('heading', { name: 'Aktueller Stand' })).toBeVisible();
  const number = pane.getByText('0561 5550199');
  await expect(number).toBeVisible();
  expect(await number.evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
});

test('a contact check that answers after another customer was chosen calls nobody', async ({ page }) => {
  const pane = await openCustomers(page, 1920);
  await page.evaluate(() => (window.uiContractGuidance = 'held'));
  await pane.getByRole('link', { name: '0561 5550199' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(window.uiContractClearHeldGuidance))).toBe(true);
  await page
    .getByRole('row', { name: /Abel Hausverwaltung/ })
    .getByRole('cell', { name: 'Privat', exact: true })
    .click();
  await expect.poll(() => reads(page)).toEqual([CURRENT_ID, OTHER_ID]);
  await answer(page, 1, customerAnswer());
  await page.evaluate(() => {
    window.uiContractClearHeldGuidance?.();
    window.uiContractGuidance = 'clear';
  });
  await pane.getByRole('link', { name: '0561 5550142' }).click();
  await expect
    .poll(() => page.evaluate(() => window.uiContractOpenedLinks ?? []))
    .toEqual(['tel:05615550142']);
});

test('an exception saved after its customer left the screen calls nobody', async ({ page }) => {
  const pane = await openCustomers(page, 1920);
  await pane.getByRole('link', { name: '0561 5550199' }).click();
  const check = page.getByRole('dialog', { name: 'Kontaktvorgabe prüfen' });
  await check.getByRole('textbox', { name: 'Begründung für die Ausnahme' }).fill('Notdienst');
  await check.getByRole('button', { name: 'Begründet fortfahren' }).click();
  await expectHeldWrite(page, 'record-communication-exception');
  await page.setViewportSize({ width: 1280, height: 1080 });
  await expect(check).toHaveCount(0);
  await answerHeldWrite(page, null);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await pane.getByRole('link', { name: '0561 5550199' }).click();
  await expect(check).toBeVisible();
  expect(await page.evaluate(() => window.uiContractOpenedLinks ?? [])).toEqual([]);
});

test('a customer list without room for the preview loads none and its row opens the customer', async ({
  page,
}) => {
  const pane = await openCustomers(page, 1280);
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Vorschau/ })).toHaveCount(0);
  await page
    .getByRole('row', { name: /Abel Hausverwaltung/ })
    .getByRole('cell', { name: 'Privat', exact: true })
    .click();
  await expect.poll(() => navigations(page)).toEqual([`/kunden/${OTHER_ID}`]);
  expect(await previewLoaded(page)).toBe(false);
});

const ISSUED_ID = '96000000-0000-4000-8000-000000000011';
const DRAFT_ID = '96000000-0000-4000-8000-000000000013';
async function openInvoices(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1080 });
  await openContractFixture(page, 'invoice-list', { stylesheet: true });
  await page.getByRole('button', { name: 'Lange Nummern zeigen' }).click();
  return page.getByRole('complementary');
}

test('a wide list shows the chosen invoice beside it and drops the late answer of the one before', async ({
  page,
}) => {
  const pane = await openInvoices(page, 1920);
  await expect(pane.getByText('Storno zu RE-2037-003')).toBeVisible();
  await expect.poll(() => reads(page)).toEqual([ISSUED_ID]);

  const draft = page.getByRole('row').filter({ hasText: 'Ohne Nummer' });
  const opener = draft.getByRole('button', { name: 'Vorschau: Familie Sommer, Ohne Nummer' });
  await draft.getByText('Entwurf').click();
  await expect(opener).toHaveAttribute('aria-pressed', 'true');
  // The row's own facts stand before the read answers.
  await expect(pane.getByText('Korrektur zu SHK-HAMBURG-2026-000001')).toBeVisible();
  const path = `/rechnungen/${DRAFT_ID}`;
  await expect(draft.getByRole('link')).toHaveAttribute('href', path);
  await expect(pane.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute('href', path);
  await expect.poll(() => reads(page)).toEqual([ISSUED_ID, DRAFT_ID]);
  // A colleague emptied the draft after the list was read: its amount comes with its positions.
  const nothing = { grossCents: 0, positions: [], positionTotal: 0 };
  const empty = { ...INVOICE_PREVIEW, issueDate: null, work: null, ...nothing };
  await expect(pane.getByText('-116,62')).toBeVisible();
  await answer(page, 1, { success: true, preview: empty });
  await expect(pane.getByText('Noch keine Positionen')).toBeVisible();
  await expect(pane.getByText('-116,62')).toHaveCount(0);
  await expect(pane.getByText('Ohne Bezug')).toBeVisible();
  await answer(page, 0, { success: true, preview: INVOICE_PREVIEW });
  await expect(pane.getByText('Monteurstunde')).toHaveCount(0);

  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await navigations(page)).toEqual([]);
});

test('a changed invoice drops what was read of its earlier state', async ({ page }) => {
  const pane = await openInvoices(page, 1920);
  await expect.poll(() => reads(page)).toEqual([ISSUED_ID]);
  await page.getByRole('button', { name: 'Rechnung ändern' }).click();
  await expect.poll(() => reads(page)).toEqual([ISSUED_ID, ISSUED_ID]);
  await answer(page, 0, { success: true, preview: { ...INVOICE_PREVIEW, positions: [], positionTotal: 0 } });
  await expect(pane.getByText('Noch keine Positionen')).toHaveCount(0);
  await answer(page, 1, { success: true, preview: INVOICE_PREVIEW });
  await expect(pane.getByText('Monteurstunde')).toBeVisible();

  // Its new amount stands alone until the next read answers, also when that read fails.
  await page.getByRole('button', { name: 'Rechnung ändern' }).click();
  await expect.poll(() => reads(page)).toHaveLength(3);
  await expect(pane.getByText('Monteurstunde')).toHaveCount(0);
  await expect(pane.getByText('Rechnung an')).toBeVisible();
  await answer(page, 2, { success: false, error: 'load_failed' });
  await expect(pane.getByRole('alert')).toBeVisible();
  await expect(pane.getByText('Monteurstunde')).toHaveCount(0);
  // The row knows only the recipient's name of today, not the one the invoice was issued to.
  await expect(pane.getByText('Umbenannte Hausverwaltung')).toHaveCount(0);
});

test('a failed invoice preview keeps the row facts, repeats alone and then shows what the invoice bills', async ({
  page,
}) => {
  const pane = await openInvoices(page, 1920);
  await expect.poll(() => reads(page)).toHaveLength(1);
  await answer(page, 0, { success: false, error: 'load_failed' });
  await expect(pane.getByRole('alert')).toContainText(
    'Rechnungsdaten und Positionen konnten nicht geladen werden',
  );
  await expect(pane.getByText('-116,62')).toBeVisible();
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect.poll(() => reads(page)).toHaveLength(2);
  await answer(page, 1, { success: true, preview: INVOICE_PREVIEW });
  await expect(pane.getByText('20.11.2037')).toBeVisible();
  await expect(pane.getByRole('alert')).toHaveCount(0);
  await expect(pane.getByText('16.11.2037 bis 18.11.2037')).toBeVisible();
  // The name the invoice was issued to comes with the read.
  await expect(pane.getByText('Hausverwaltung Lindenhof GmbH')).toBeVisible();
  await expect(pane.getByRole('link', { name: 'Auftrag AUF-2037-041 · Heizkreis spülen' })).toHaveAttribute(
    'href',
    '/auftraege/AUF-2037-041',
  );
  await expect(pane.getByRole('listitem').filter({ hasText: 'Monteurstunde' })).toContainText('259,00');
  await expect(pane.getByRole('link', { name: 'Alle 9 Positionen anzeigen' })).toHaveAttribute(
    'href',
    `/rechnungen/${ISSUED_ID}`,
  );
});

test('an invoice list without room for the preview loads none and its row opens the invoice', async ({
  page,
}) => {
  const pane = await openInvoices(page, 1280);
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Vorschau/ })).toHaveCount(0);
  await page.getByRole('row').filter({ hasText: 'RE-2037-004' }).getByText('Ausgestellt').click();
  await expect.poll(() => navigations(page)).toEqual([`/rechnungen/${ISSUED_ID}`]);
  expect(await previewLoaded(page)).toBe(false);
});

const PREVIEW_LISTS = [
  ['customer', 'Kunden'],
  ['invoice-list', undefined],
  ['leistungen', 'Leistungen'],
] as const;
for (const [fixture, heading] of PREVIEW_LISTS)
  test(`nothing in a row cuts off the focus ring of its preview button: ${fixture}`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openContractFixture(page, fixture, { stylesheet: true, ...(heading && { heading }) });
    const openers = page.getByRole('button', { name: /^Vorschau: / });
    await expect(openers).not.toHaveCount(0);
    const clipping = await openers.evaluateAll((buttons) => {
      const clips: string[] = [];
      for (const button of buttons)
        for (let box = button.parentElement; box && box.tagName !== 'TR'; box = box.parentElement)
          if (getComputedStyle(box).overflow !== 'visible') clips.push(box.className);
      return clips;
    });
    expect(clipping).toEqual([]);
  });
