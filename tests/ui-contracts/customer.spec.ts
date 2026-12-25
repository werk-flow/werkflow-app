import { expect, test, type Page, type Route } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { z } from '@/lib/zod';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import {
  customerEditDialog,
  customerRowActionsButton,
  customerRowEditItem,
} from '../golden/support/steps/customers';
import { CUSTOMER_PREVIEW } from './customer-preview-data';
import { loadContractBundle, openContractFixture } from './open-fixture';

const CURRENT_ROW = {
  id: '10000000-0000-4000-8000-000000000003',
  organizationId: '10000000-0000-4000-8000-000000000001',
  name: 'Aktueller Stand',
  clientType: 'privat',
  customerNumber: null,
  email: null,
  phone: null,
  address: null,
  notes: null,
  createdAt: '',
  updatedAt: '',
};

/** Opens the customer fixture with every customer page read held until the test answers it. */
async function openCustomerList(
  page: Page,
  failed = false,
): Promise<{ requests: Route[]; requestAt: (index: number) => Route }> {
  assertWorkspaceTestLock();
  const requests: Route[] = [];
  const requestAt = (index: number): Route => {
    const route = requests[index];
    if (!route) throw new Error(`expected customer page request ${index + 1}`);
    return route;
  };
  await page.route('**/api/customer-page?*', (route) => {
    requests.push(route);
  });
  await page.clock.install({ time: new Date('2026-09-12T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-12T10:00:01Z'));
  const url = failed ? 'http://localhost/ui-contracts?failed' : 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto(url);
  await page.evaluate(() => {
    window.uiContractFixture = 'customer';
  });
  await loadContractBundle(page);
  if (!failed)
    await expect(
      page
        .getByRole('table', { includeHidden: true })
        .getByText('Ausgangsstand', { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
  return { requests, requestAt };
}

test('the toolbar refresh replaces a stalled customer read and its button settles', async ({ page }) => {
  const { requests, requestAt } = await openCustomerList(page);
  await page.evaluate(() => window.calendarContract.emit('clients'));
  await page.clock.runFor(151);
  await expect.poll(() => requests.length).toBe(1);
  // The event's read never answers. A person's refresh must not wait for it.
  const refresh = page.getByRole('button', { name: 'Tabelle aktualisieren' });
  await refresh.click();
  await expect.poll(() => requests.length).toBe(2);
  await requestAt(1).fulfill({ json: { clients: [{ ...CURRENT_ROW, name: 'Nach dem Ersatz' }], total: 62 } });
  await expect(visibleText(page, '62 Kunden')).toBeVisible();
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Nach dem Ersatz', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(refresh).toBeEnabled();
});

test('the archive tab includes an undispatched search and returns to page one', async ({ page }) => {
  await openCustomerList(page);
  const search = page.getByRole('textbox', { name: 'Kunden durchsuchen' });
  await search.fill('Müller');
  const archive = page.getByRole('tab', { name: 'Archivierte' });
  await archive.click();
  await expect(archive).toHaveAttribute('aria-selected', 'true');
  await expect(search).toHaveValue('Müller');
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?q=M%C3%BCller&page=1&ansicht=archiviert',
  ]);
});

test('a tab pressed with the keyboard keeps the focus when its view commits', async ({ page }) => {
  const { requests, requestAt } = await openCustomerList(page);
  await page.getByRole('tab', { name: 'Aktive Kunden' }).focus();
  await page.keyboard.press('ArrowRight');
  // The strip moves the focus on a timer.
  await page.clock.runFor(1);
  const archive = page.getByRole('tab', { name: 'Archivierte' });
  await expect(archive).toBeFocused();
  await page.evaluate(() => {
    const [request] = window.listNavigationContract.requests;
    if (!request) throw new Error('expected the archive request');
    window.listNavigationContract.commit(request);
  });
  await expect(visibleText(page, 'Seite 1 von')).toBeVisible();
  await expect(archive).toBeFocused();
  // The refresh beside the lasting search reads the rows of the new view.
  await page.getByRole('button', { name: 'Tabelle aktualisieren' }).click();
  await expect.poll(() => requests.length).toBe(1);
  expect(new URL(requestAt(0).request().url()).searchParams.get('view')).toBe('archiviert');
});

test('a failed first read keeps search, archive and retry without offering an empty list', async ({
  page,
}) => {
  await openCustomerList(page, true);
  await expect(page.getByRole('alert')).toContainText('Kunden konnten nicht geladen werden');
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  await expect(page.getByRole('textbox', { name: 'Kunden durchsuchen' })).toHaveValue('Kontakt');
  await expect(page.getByRole('tab', { name: 'Archivierte' })).toBeEnabled();
  await expect(textInDom(page, 'Keine Kunden gefunden')).toHaveCount(0);
  await expect(page.getByRole('table', { includeHidden: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Serverantwort liefern' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('table').getByText('Alter Serverstand')).toBeVisible();
});

test('a failed server refresh keeps the edited customer and retries in place', async ({ page }) => {
  await openContractFixture(page, 'customer', { stylesheet: true, heading: 'Kunden' });
  await customerRowActionsButton(page, 'Ausgangsstand').click();
  await customerRowEditItem(page).click();
  const editor = customerEditDialog(page);
  const name = editor.locator('#edit-client-name');
  await name.fill('Ungespeichert');
  await textInDom(page, 'Serverantwort fehlgeschlagen').dispatchEvent('click');
  const stale = textInDom(page, 'Die Kundenliste konnte nicht aktualisiert werden.');
  await expect(stale).toBeVisible();
  await expect(name).toHaveValue('Ungespeichert');
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await expect(page.getByRole('table', { includeHidden: true })).toContainText('Ausgangsstand');
  await page.route('**/api/customer-page?*', (route) =>
    route.fulfill({ json: { clients: [CURRENT_ROW], total: 62 } }),
  );
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('table')).toContainText('Aktueller Stand');
  await expect(stale).toHaveCount(0);
});

test('a later server snapshot keeps stale rows inert until the live read commits', async ({ page }) => {
  const { requests, requestAt } = await openCustomerList(page);
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await page.getByRole('button', { name: 'Serverantwort fehlgeschlagen' }).click();
  await expect(retry).toBeEnabled();
  await page.getByRole('button', { name: 'Serverantwort liefern' }).click();
  await expect.poll(() => requests.length).toBe(1);
  const table = page.getByRole('table', { includeHidden: true });
  await expect(table).toContainText('Ausgangsstand');
  expect(await table.evaluate((element) => element.closest('[inert]') !== null)).toBe(true);
  await expect(retry).toBeEnabled();
  await requestAt(0).fulfill({ json: { clients: [CURRENT_ROW], total: 62 } });
  await expect(page.getByRole('table')).toContainText('Aktueller Stand');
  await expect(retry).toHaveCount(0);
});

test('long phone numbers stay inside their customer column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'customer', { stylesheet: true, heading: 'Kunden' });
  const phone = page.getByRole('cell', { name: '+49 30 12345678 123' });
  await expect(phone).toBeVisible();
  expect(await phone.evaluate((cell) => cell.scrollWidth <= cell.clientWidth)).toBe(true);
});

/** The customer list at `width` with two customers; each preview read waits for its answer. */
async function openPreviewedList(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1080 });
  const other = { ...CURRENT_ROW, id: '10000000-0000-4000-8000-000000000005', name: 'Abel Hausverwaltung' };
  const reads: { clientId: string; answer: (response: Parameters<Route['fulfill']>[0]) => Promise<void> }[] =
    [];
  await page.route('**/api/background-read?**', (route) => {
    const input = new URL(route.request().url()).searchParams.get('input') ?? '{}';
    const { clientId } = z.object({ clientId: z.string() }).parse(JSON.parse(input));
    // An answer nobody waits for any more is refused by the browser.
    reads.push({ clientId, answer: (response) => route.fulfill(response).catch(() => undefined) });
  });
  await page.route('**/api/customer-page?*', (route) =>
    route.fulfill({ json: { clients: [other, { ...CURRENT_ROW, phone: '0561 5550199' }], total: 62 } }),
  );
  await openContractFixture(page, 'customer', { stylesheet: true, heading: 'Kunden' });
  await page.getByRole('button', { name: 'Tabelle aktualisieren' }).click();
  await expect(page.getByRole('row', { name: /Abel Hausverwaltung/ })).toBeVisible();
  return { reads, other };
}
const previewAnswer = (preview: Partial<typeof CUSTOMER_PREVIEW> = {}) => ({
  json: { success: true, preview: { ...CUSTOMER_PREVIEW, ...preview } },
});

test('a wide list shows the chosen customer beside it and drops the late answer of the one before', async ({
  page,
}) => {
  const { reads, other } = await openPreviewedList(page, 1920);
  const pane = page.getByRole('complementary');
  const row = page.getByRole('row', { name: /Abel Hausverwaltung/ });
  const preview = row.getByRole('button', { name: 'Vorschau: Abel Hausverwaltung' });
  // The customer first in the list stays beside it when a refresh puts another one above.
  await expect(pane.getByRole('heading', { name: 'Aktueller Stand' })).toBeVisible();
  await expect.poll(() => reads.map((read) => read.clientId)).toEqual([CURRENT_ROW.id]);

  // A row shows its customer at once, before the read answers; its name still opens the page.
  await row.getByRole('cell', { name: 'Privat', exact: true }).click();
  await expect(pane.getByRole('heading', { name: 'Abel Hausverwaltung' })).toBeVisible();
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('link')).toHaveAttribute('href', `/kunden/${other.id}`);
  await expect(pane.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute(
    'href',
    `/kunden/${other.id}`,
  );
  await expect.poll(() => reads.map((read) => read.clientId)).toEqual([CURRENT_ROW.id, other.id]);
  await reads[1]?.answer(previewAnswer({ nextFollowUp: null, doNotContact: null, work: [], workTotal: 0 }));
  await expect(pane.getByText('Keine offenen Aufträge.')).toBeVisible();
  await reads[0]?.answer(previewAnswer());
  await expect(pane.getByText('Angebot besprechen')).toHaveCount(0);

  // Closing gives the focus back to the row, and the row opens it again.
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(pane).toHaveCount(0);
  await expect(preview).toBeFocused();
  await preview.press('Enter');
  // The second look shows the last answer while it reads again.
  await expect(pane.getByText('Petra Pohl')).toBeVisible();
});

test('the preview names what is due and calls only through the contact check', async ({ page }) => {
  const { reads } = await openPreviewedList(page, 1920);
  const pane = page.getByRole('complementary');
  await expect.poll(() => reads.length).toBe(1);
  await expect(pane.getByRole('heading', { name: 'Aufträge & Projekte' })).toBeVisible();
  await reads[0]?.answer({ status: 500, json: { success: false, error: 'load_failed' } });
  await expect(pane.getByRole('alert')).toContainText('Die Vorschau konnte nicht geladen werden');
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect.poll(() => reads.length).toBe(2);
  await reads[1]?.answer(previewAnswer());

  await expect(pane.getByText('Erst im Büro fragen')).toBeVisible();
  await expect(pane.getByText('Nächster Schritt: Angebot besprechen')).toBeVisible();
  await expect(pane.getByRole('link', { name: 'Nachfassaktion öffnen' })).toHaveAttribute(
    'href',
    `/kunden/${CURRENT_ROW.id}?followUp=contract-follow-up#nachfassaktionen`,
  );
  await expect(pane.getByRole('link', { name: /Pumpe tauschen/ })).toContainText(
    'Nächster Einsatz Do., 10.12.',
  );
  // Parked work says only that.
  const parked = pane.getByRole('link', { name: /Speicher entkalken/ });
  await expect(parked).toContainText('Geparkt');
  await expect(parked).not.toContainText('Nicht begonnen');
  await expect(pane.getByRole('link', { name: 'Alle 7 Aufträge & Projekte anzeigen' })).toBeVisible();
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

test('a list without room for the preview reads none and opens the customer from its row', async ({
  page,
}) => {
  const { reads, other } = await openPreviewedList(page, 1280);
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Vorschau/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: other.name })).toHaveAttribute('href', `/kunden/${other.id}`);
  expect(reads).toEqual([]);
});

for (const width of [375, 1280]) {
  test(`the customer link and menu are separate keyboard targets at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'customer', { stylesheet: true, heading: 'Kunden' });
    await expect(page.getByRole('textbox', { name: 'Kunden durchsuchen' })).toHaveCSS(
      'text-overflow',
      'ellipsis',
    );
    const name = 'Ausgangsstand';
    const link = page.getByRole('link', { name, exact: true });
    const menu = customerRowActionsButton(page, name);
    await link.focus();
    await page.keyboard.press('Tab');
    await expect(menu).toBeFocused();
    await expect(menu).toHaveCSS('width', width === 375 ? '44px' : '36px');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Details anzeigen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  });
}

test('customer live refresh preserves page scope, retained rows and failure recovery without route refresh', async ({
  page,
}) => {
  const { requests, requestAt } = await openCustomerList(page);
  expect(requests).toHaveLength(0);
  await page.evaluate(() => window.calendarContract.emit('clients'));
  await page.clock.runFor(151);
  await expect.poll(() => requests.length).toBe(1);
  const query = new URL(requestAt(0).request().url()).searchParams;
  expect(query.get('page')).toBe('2');
  expect(query.get('search')).toBe('Kontakt');
  await requestAt(0).fulfill({ status: 500, json: { error: 'read_failed' } });
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Die Kundenliste konnte nicht aktualisiert werden. Bitte versuche es erneut.' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Ausgangsstand', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Tabelle aktualisieren' }).click();
  await expect.poll(() => requests.length).toBe(2);
  const row = CURRENT_ROW;
  await requestAt(1).fulfill({ json: { clients: [row], total: 62 } });
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Aktueller Stand', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Die Kundenliste konnte nicht aktualisiert werden. Bitte versuche es erneut.' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Serverantwort liefern' }).click();
  await expect.poll(() => requests.length).toBe(3);
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Alter Serverstand', { exact: true }),
  ).toHaveCount(0);
  await requestAt(2).fulfill({ json: { clients: [{ ...row, name: 'Bestätigter neuer Stand' }], total: 62 } });
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Bestätigter neuer Stand', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Entwurf einfügen', exact: true }).click();
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Außerhalb der Seite', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Speichern bestätigen' }).click();
  await expect.poll(() => requests.length).toBe(4);
  await requestAt(3).fulfill({ status: 500, json: { error: 'read_failed' } });
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Die Kundenliste konnte nicht aktualisiert werden. Bitte versuche es erneut.' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Außerhalb der Seite', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Weiteren Entwurf einfügen' }).click();
  await page.getByRole('button', { name: 'Tabelle aktualisieren' }).click();
  await expect.poll(() => requests.length).toBe(5);
  await requestAt(4).fulfill({ json: { clients: [row], total: 62 } });
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Außerhalb der Seite', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('table', { includeHidden: true })
      .getByText('Noch nicht gespeichert', { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Speichern bestätigen' }).click();
  await expect.poll(() => requests.length).toBe(6);
  await page.getByRole('button', { name: 'Weiteren Entwurf einfügen' }).click();
  await page.getByRole('button', { name: 'Fehlgeschlagenen Entwurf entfernen' }).click();
  // The revert says why the row left (realtime-and-caching.md, "Feedback and stability").
  await expect(
    visibleText(page, 'Kunde „Noch nicht gespeichert“ konnte nicht angelegt werden.', true),
  ).toBeVisible();
  await expect.poll(() => requests.length).toBe(7);
  await requestAt(6).fulfill({ json: { clients: [row], total: 62 } });
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Außerhalb der Seite', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Noch nicht gespeichert', { exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([]);
  await page.getByRole('button', { name: 'Alte Organisationsantwort liefern' }).click();
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Fremder Kunde', { exact: true }),
  ).toHaveCount(0);
  expect(requests).toHaveLength(7);
  await page.evaluate(() => window.calendarContract.emit('clients'));
  await page.clock.runFor(151);
  await expect.poll(() => requests.length).toBe(8);
  await page.evaluate(() => {
    window.calendarContract.emit('clients');
    window.calendarContract.emit('client_contacts');
  });
  await page.clock.runFor(500);
  expect(requests).toHaveLength(8);
  await requestAt(7).fulfill({ json: { clients: [{ ...row, name: 'Erste Antwort' }], total: 62 } });
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Erste Antwort', { exact: true }),
  ).toBeVisible();
  await page.clock.runFor(151);
  await expect.poll(() => requests.length).toBe(9);
  await requestAt(8).fulfill({ json: { clients: [{ ...row, name: 'Nach allen Ereignissen' }], total: 62 } });
  await expect(
    page.getByRole('table', { includeHidden: true }).getByText('Nach allen Ereignissen', { exact: true }),
  ).toBeVisible();
  await page.clock.runFor(1_100);
  expect(requests).toHaveLength(9);
});
