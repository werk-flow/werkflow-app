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
    await expect(results.getByRole('link')).toHaveCount(0);
    await page.getByRole('button', { name: width === 375 ? 'Filter 1' : 'Status: Zu prüfen' }).click();
    await page.getByRole('radio', { name: 'Strittig' }).click();
    await expect
      .poll(() => page.evaluate(() => window.listNavigationContract.requests.at(-1)))
      .toContain('status=disputed');
  });
  test('no invoices, all checked, disputed, failed and no match at ' + width, async ({ page }) => {
    await open(page, width);
    await show(page, 'empty', 'Erste Rechnung hochladen');
    await show(page, 'done', 'Alles geprüft');
    await expect(page.getByRole('main').getByText('Strittige anzeigen')).toHaveCount(0);
    await show(page, 'disputed', '1 Rechnung ist strittig.');
    await expect(page.getByRole('main').getByText('Strittige anzeigen')).toBeVisible();
    await show(page, 'failed', 'Du kannst weiterhin Rechnungen hochladen.');
    await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
    await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?q=fehlt'));
    await show(page, 'filled', 'Keine Eingangsrechnungen gefunden');
    await page.evaluate(() => {
      window.incomingMode = 'loading';
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await expect(page.getByRole('status', { name: 'Eingangsrechnungen werden geladen' })).toBeVisible();
  });
  test(
    'two unfinished duplicates stay first, retry skips both and the reason reuses the PUT at ' + width,
    async ({ page }) => {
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
      const calls: string[] = [];
      const id = '40000000-0000-4000-8000-000000000001';
      await page.route('**/api/eingangsrechnungen', (route) => {
        const body = route.request().postData() ?? '';
        calls.push(body);
        if (calls.length === 1) return route.fulfill({ status: 503, json: { error: 'unavailable' } });
        if (calls.length === 3 || calls.length === 4)
          return route.fulfill({
            status: 409,
            json: {
              error: 'supplier_invoice_duplicate',
              knownInvoices: [
                {
                  id,
                  invoiceNumber: calls.length === 3 ? 'G-240' : 'F-110',
                  supplierName: null,
                  grossCents: 119500,
                  state: 'approved',
                  registeredAt: '2026-12-03T10:00:00Z',
                },
              ],
            },
          });
        return route.fulfill({ json: { supplierInvoiceId: id } });
      });
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Rechnung hochladen', exact: true }).click();
      await (
        await chooser
      ).setFiles(
        ['Beleg.pdf', 'Scan.pdf', 'G-240.pdf', 'F-110.pdf'].map((name) => ({
          name,
          mimeType: 'application/pdf',
          buffer: Buffer.from(name),
        })),
      );
      const dialog = page.getByRole('dialog', { name: 'Rechnungen hochladen' });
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
      expect(calls[4]).toEqual(calls[0]);
      await listed
        .filter({ hasText: 'G-240.pdf' })
        .getByRole('button', { name: 'Trotzdem aufnehmen' })
        .click();
      const reason = page.getByRole('dialog', { name: 'Rechnung trotzdem aufnehmen?' });
      const submit = reason.getByRole('button', { name: 'Trotzdem aufnehmen' });
      await submit.click();
      await expect(reason.getByText('Gib einen Grund an.')).toBeVisible();
      await reason.getByRole('textbox').fill('Zweite Lieferung');
      await submit.click();
      await expect(dialog).toContainText('3 von 4 abgeschlossen');
      expect(calls).toHaveLength(6);
      expect(calls[5]).toBe(
        calls[2]?.slice(0, -1) + ',"duplicateOf":{"invoiceIds":["' + id + '"],"reason":"Zweite Lieferung"}}',
      );
      expect(puts).toBe(4);
      expect(await page.evaluate(() => window.uiContractDocumentUpload.registered)).toEqual([]);
    },
  );
}
async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
  await openContractFixture(page, 'incoming-invoices', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Rechnungen',
  });
}
