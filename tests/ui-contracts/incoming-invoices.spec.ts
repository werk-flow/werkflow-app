import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
async function show(page: Page, mode: Window['incomingMode'], text: string) {
  await page.evaluate((value) => {
    window.incomingMode = value;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, mode);
  await expect(page.getByRole('main').getByText(text, { exact: true })).toBeVisible();
}

for (const width of [375, 1280]) {
  test('deadlines include today and overdue wins over missing Skonto at ' + width, async ({ page }) => {
    await open(page, width);
    const results = page.getByRole('main').locator('[data-pattern-region="results"]');
    await expect(results.getByText('Werte fehlen').filter({ visible: true })).toBeVisible();
    await expect(results.getByText('Überfällig').filter({ visible: true })).toHaveCount(1);
    await expect(results.getByText('Skontofrist fehlt').filter({ visible: true })).toHaveCount(1);
    await expect(
      results.getByText(width === 375 ? 'Skonto bis 26.12.2026' : 'Skontofrist, fällig 15.01.2027'),
    ).toBeVisible();
    await expect(
      results.getByText(width === 375 ? 'fällig 08.01.2027' : 'fällig, Skontofrist vorbei'),
    ).toBeVisible();
    await expect(results.getByText('Vielleicht doppelt: G-240').filter({ visible: true })).toBeVisible();
    await expect(results.getByRole('link')).toHaveCount(7);
    await expect(results.getByRole('link', { name: /Haustechnik Morgenrot/ })).toHaveAttribute(
      'href',
      /^\/rechnungen\/eingang\/[a-f0-9-]{36}$/,
    );
    await page.getByRole('button', { name: width === 375 ? 'Filter 1' : 'Status: Zu prüfen' }).click();
    const credited = page.getByRole('radio', { name: 'Gutschrift erwartet (2)' });
    await credited.click();
    await expect
      .poll(() => page.evaluate(() => window.listNavigationContract.requests.at(-1)))
      .toContain('status=credit_expected');
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?status=credit_expected'));
    await expect(credited).toBeChecked();
    await page.getByRole('radio', { name: 'Strittig' }).click();
    await expect
      .poll(() => page.evaluate(() => window.listNavigationContract.requests.at(-1)))
      .toContain('status=disputed');
  });
  test('deadline warnings only appear on unchecked and disputed invoices at ' + width, async ({ page }) => {
    await open(page, width);
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?status=all'));
    const results = page.getByRole('main').locator('[data-pattern-region="results"]');
    const rows = width === 375 ? results.locator('[data-slot="list-row"]') : results.getByRole('row');
    const overdue = rows.filter({ hasText: '24.12.2026' });
    await expect(overdue).toHaveCount(4);
    await expect(overdue.filter({ hasText: 'Überfällig' })).toContainText(['Zu prüfen', 'Strittig']);
    await expect(overdue.filter({ hasText: 'Überfällig' })).toHaveCount(2);
    await expect(rows.filter({ hasText: '16.01.2027' })).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Skontofrist fehlt' })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'A-1' })).toContainText('30.12.2026');
    await expect(rows.filter({ hasText: 'R-1' })).toContainText('15.01.2027');
    await expect(rows.filter({ hasText: 'R-1' })).not.toContainText(/Skonto|30.12.2026/);
  });
  test('a failed refresh keeps only the same query until retry at ' + width, async ({ page }) => {
    await open(page, width);
    const results = page.getByRole('main').locator('[data-pattern-region="results"]');
    const upload = page.getByRole('button', { name: 'Rechnung hochladen', exact: true });
    const retry = results.getByRole('button', { name: 'Erneut versuchen' });
    await expect(results).toContainText('M-144');
    await page.evaluate(() => {
      window.incomingMode = 'failed';
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await expect(results.getByRole('status')).toContainText('nicht aktualisiert');
    await expect(results.locator('[inert]')).toContainText('M-144');
    await expect(upload).toBeEnabled();
    await page.evaluate(() => {
      window.incomingMode = 'filled';
    });
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect(results).toContainText('M-144');
    await page.evaluate(() => {
      window.incomingMode = 'failed';
      window.listNavigationContract.commit('/ui-contracts?status=approved');
    });
    await expect(results.getByRole('alert')).toContainText('Du kannst weiterhin Rechnungen hochladen.');
    await expect(results).not.toContainText('M-144');
    await expect(retry).toBeVisible();
    await expect(upload).toBeEnabled();
  });
  test('no invoices, all checked, disputed, failed and no match at ' + width, async ({ page }) => {
    await open(page, width);
    await show(page, 'empty', 'Erste Rechnung hochladen');
    await show(page, 'done', 'Alles geprüft');
    const nav = page.getByRole('navigation', { name: 'Rechnungsbereiche' });
    const ready = await nav.boundingBox();
    await expect(page.getByRole('main').getByText('0 zu prüfen', { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByText('Strittige anzeigen')).toHaveCount(0);
    await show(page, 'disputed', '1 Rechnung ist strittig.');
    await expect(page.getByRole('main').getByText('0 zu prüfen, 1 strittig', { exact: true })).toBeVisible();
    expect(await nav.boundingBox()).toEqual(ready);
    await expect(page.getByRole('main').getByText('Strittige anzeigen')).toBeVisible();
    await show(page, 'failed', 'Erneut versuchen');
    await expect(page.getByRole('main').locator('[inert]')).toContainText('Alles geprüft');
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?q=fehlt'));
    await show(page, 'filled', 'Keine Eingangsrechnungen gefunden');
    await page.evaluate(() => {
      window.incomingMode = 'loading';
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await expect(page.getByRole('status', { name: 'Eingangsrechnungen werden geladen' })).toBeVisible();
    expect(await nav.boundingBox()).toEqual(ready);
  });
  test(
    'two unfinished duplicates stay first, retry skips both and the reason reuses the PUT at ' + width,
    async ({ page }) => {
      const putCount = await prepareUpload(page, width);
      const calls: string[] = [];
      const id = '40000000-0000-4000-8000-000000000001';
      const second = '40000000-0000-4000-8000-000000000002';
      await page.route('**/api/eingangsrechnungen', (route) => {
        const body = route.request().postData() ?? '';
        calls.push(body);
        if (calls.length === 1) return route.fulfill({ status: 503, json: { error: 'unavailable' } });
        if (calls.length === 3 || calls.length === 4)
          return route.fulfill({
            status: 409,
            json: {
              error: 'supplier_invoice_duplicate',
              knownInvoices: (calls.length === 3 ? [id, second] : [id]).map((id, i) => ({
                id,
                invoiceNumber: calls.length === 3 ? 'G-240' : 'F-110',
                supplierName: i ? 'Handel Süd' : 'Handel Nord',
                grossCents: 119500,
                state: 'approved',
                registeredAt: i ? '2026-12-04T10:00:00Z' : '2026-12-03T10:00:00Z',
              })),
            },
          });
        return route.fulfill({ json: { supplierInvoiceId: id } });
      });
      const dialog = await pickFiles(page, ['Beleg.pdf', 'Scan.pdf', 'G-240.pdf', 'F-110.pdf']);
      await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
      await expect(dialog).toContainText(
        '2 Rechnungen sind aufgenommen. Bei 2 Dateien musst du entscheiden.',
      );
      await expect(dialog).toContainText('2 von 4 abgeschlossen');
      const listed = dialog.getByRole('listitem');
      await expect(listed).toContainText([
        'Diese Rechnung gibt es schon: G-240, 1.195,00 €, freigegeben',
        'Diese Rechnung gibt es schon: F-110',
        'Beleg.pdf',
        'Scan.pdf',
      ]);
      const match = listed.filter({ hasText: 'G-240.pdf' });
      await expect(match).toContainText('Handel Nord, 03.12.2026');
      await expect(match).toContainText('Handel Süd, 04.12.2026');
      expect(
        await match
          .getByRole('link', { name: 'Ansehen' })
          .evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
      ).toEqual([id, second].map((key) => '/rechnungen/eingang/' + key));
      expect(calls[4]).toEqual(calls[0]);
      await match.getByRole('button', { name: 'Trotzdem aufnehmen' }).click();
      const reason = page.getByRole('dialog', { name: 'Rechnung trotzdem aufnehmen?' });
      const submit = reason.getByRole('button', { name: 'Trotzdem aufnehmen' });
      const field = reason.getByRole('textbox');
      await field.focus();
      await expect(reason.getByText('Gib einen Grund an.')).toHaveCount(0);
      await field.press('Tab');
      await expect(reason.getByText('Gib einen Grund an.')).toBeVisible();
      await submit.click();
      await expect(field).toBeFocused();
      await field.fill('Zweite Lieferung');
      await expect(reason.getByText('Gib einen Grund an.')).toHaveCount(0);
      await submit.click();
      await expect(dialog).toContainText('3 von 4 abgeschlossen');
      expect(calls).toHaveLength(6);
      expect(calls[5]).toBe(
        calls[2]?.slice(0, -1) +
          `,"duplicateOf":{"invoiceIds":["${id}","${second}"],"reason":"Zweite Lieferung"}}`,
      );
      expect(putCount()).toBe(4);
      expect(await page.evaluate(() => window.uiContractDocumentUpload.registered)).toEqual([]);
    },
  );
  test('a change of organization between files refuses the next upload at ' + width, async ({ page }) => {
    const putCount = await prepareUpload(page, width);
    await page.route('**/api/eingangsrechnungen', async (route) => {
      await page.evaluate(() => {
        window.uiContractDocumentUpload.activeOrganizationId = 'another-organization';
      });
      await route.fulfill({ json: { supplierInvoiceId: crypto.randomUUID() } });
    });
    const dialog = await pickFiles(page, ['Beleg.pdf', 'Kopie.pdf']);
    await expect(dialog).toContainText('Die Organisation hat gewechselt.');
    expect(putCount()).toBe(1);
    expect(await page.evaluate(() => window.uiContractDocumentUpload.tickets)).toEqual(['Beleg.pdf']);
  });
  test('closing asks before losing an open decision at ' + width, async ({ page }) => {
    const putCount = await prepareUpload(page, width);
    let calls = 0;
    await page.route('**/api/eingangsrechnungen', (route) =>
      route.fulfill(duplicateResponse(++calls === 1 ? 1 : 101)),
    );
    const dialog = await pickFiles(page, ['Scan.pdf', 'Zu viele.pdf']);
    await expect(dialog).toContainText('Zu viele Rechnungen stimmen überein.');
    await expect(dialog.getByRole('button', { name: 'Trotzdem aufnehmen' })).toHaveCount(1);
    const leaving = () =>
      page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    expect(await leaving()).toBe(true);
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Zurück zu den Dateien' }).click();
    await expect(dialog).toContainText('1 von 2 abgeschlossen');
    await dialog.locator('[data-slot="dialog-footer"]').getByRole('button', { name: 'Schließen' }).click();
    await dialog.getByRole('button', { name: 'Trotzdem schließen' }).click();
    await expect(dialog).toBeHidden();
    expect(await leaving()).toBe(false);
    expect(putCount()).toBe(2);
    expect(calls).toBe(2);
  });
  test('a new decision invalidates a running cancellation at ' + width, async ({ page }) => {
    await prepareUpload(page, width);
    const first = Promise.withResolvers<void>();
    await page.route('**/api/eingangsrechnungen', async (route) => {
      await first.promise;
      await route.fulfill(duplicateResponse(1));
    });
    await page.route('**/storage/**/Weiter.pdf', () => new Promise<void>(() => undefined));
    const dialog = await pickFiles(page, ['Scan.pdf', 'Weiter.pdf']);
    const cancel = dialog.getByRole('button', { name: 'Abbrechen', exact: true });
    await cancel.click();
    await expect(dialog).toContainText('Dateien, die noch nicht hochgeladen sind, gehen verloren.');
    first.resolve();
    await expect(dialog.getByRole('button', { name: 'Trotzdem aufnehmen' })).toBeDisabled();
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect(dialog).toContainText('Dateien, die noch nicht hochgeladen sind, gehen verloren.');
    await expect(dialog).toContainText(
      'Rechnungen, über die du noch nicht entschieden hast, musst du erneut hochladen.',
    );
    await dialog.getByRole('button', { name: 'Trotzdem abbrechen' }).click();
    await expect(dialog).toBeHidden();
  });
}
function duplicateResponse(count: number) {
  return {
    status: 409,
    json: {
      error: 'supplier_invoice_duplicate',
      knownInvoices: Array.from({ length: count }, () => ({
        id: crypto.randomUUID(),
        invoiceNumber: null,
        supplierName: null,
        grossCents: null,
        state: 'to_check',
        registeredAt: '2026-12-03T10:00:00Z',
      })),
    },
  };
}
async function prepareUpload(page: Page, width: number) {
  await open(page, width);
  await page.evaluate(() => {
    window.uiContractDocumentUpload = {
      tickets: [],
      registered: [],
      versions: [],
      filed: false,
      failFinalize: [],
      loseFinalizeAnswer: [],
      completions: [],
    };
  });
  let puts = 0;
  await page.route('http://localhost/storage/**', (route) => {
    puts++;
    return route.fulfill({ status: 200, body: '' });
  });

  return () => puts;
}
async function pickFiles(page: Page, names: string[]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Rechnung hochladen', exact: true }).click();
  await (
    await chooser
  ).setFiles(
    names.map((name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: Buffer.from(name),
    })),
  );
  return page.getByRole('dialog', { name: 'Rechnungen hochladen' });
}
async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
  await openContractFixture(page, 'incoming-invoices', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Rechnungen',
  });
}
