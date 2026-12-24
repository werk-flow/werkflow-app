import { expect, test, type Page } from '@playwright/test';
import { billingQuerySchema } from '@/lib/maintenance/billing-types';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A visit renders as a stacked row and as a table row; the stylesheet shows the one its width fits.
const shownRow = (page: Page) =>
  page.getByRole('main', { includeHidden: true }).locator('[data-row-id]').filter({ visible: true });

async function openBillingFixture(
  page: Page,
  fixture: Window['uiContractFixture'],
  answered: Promise<void> = Promise.resolve(),
) {
  await page.route('http://localhost/api/background-read?**', async (route) => {
    await answered;
    const encoded = new URL(route.request().url()).searchParams.get('input');
    const input: unknown = JSON.parse(encoded ?? 'null');
    const query = billingQuerySchema.parse(input);
    const result = await page.evaluate(
      (includeRows) => window.maintenanceBillingAccess.read(includeRows),
      query.includeRows,
    );
    await route.fulfill({
      status: result.success ? 200 : result.error === 'load_failed' ? 500 : 403,
      json: result,
    });
  });
  await openContractFixture(page, fixture, { stylesheet: true });
}

test('a billing decision removes the visit in its first frame and a refusal restores it with its values', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await expect(page.getByRole('button', { name: 'Offen 1', exact: true })).toBeVisible();
  const row = shownRow(page);
  await row.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Im Vertrag enthalten');
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await expect(row).toHaveCount(0);
  await answerHeldWrite(page, 'maintenance_billing_stale');
  await expect(row).toHaveCount(1);
  await expect(
    dialog.getByText('Der Besuch wurde inzwischen anders abgerechnet.', { exact: false }),
  ).toBeVisible();
  await expect(dialog.getByLabel('Begründung')).toHaveValue('Im Vertrag enthalten');
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Offen 0', exact: true })).toBeVisible();
});

test('reversing an office decision keeps an invoice-settled visit in place while pending, after refusal and after confirmation', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-invoiced');
  const row = shownRow(page);
  await row.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Falscher Besuch');
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Rechnung RE-2037-42', { exact: true })).toBeVisible();
  await expect(row.getByRole('status', { name: 'Wird gespeichert', includeHidden: true })).toBeVisible();
  await answerHeldWrite(page, 'unexpected_error');
  await expect(row.getByText('Nicht abzurechnen · Im Vertrag enthalten', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Rechnung RE-2037-42', { exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Zurücknehmen', exact: true })).toHaveCount(0);
});

test('a billing decision runs once at a time, keeps the focus in its form and repeats a lost answer under its key', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await shownRow(page).getByRole('button', { name: 'In Sykasoft abgerechnet', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const number = dialog.getByLabel('Rechnungsnummer in Sykasoft (optional)');
  const save = dialog.getByRole('button', { name: 'In Sykasoft abgerechnet', exact: true });
  const keys = () =>
    page.evaluate(() =>
      window.uiContractWrites.calls.map(({ input }) =>
        input && typeof input === 'object' && 'idempotencyKey' in input ? input.idempotencyKey : null,
      ),
    );
  await number.fill('SR-2037-7');
  await save.click();
  await expectHeldWrite(page, 'billing-decision');
  await expect(number, 'the pressed button took the focus with it').toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('9');
  await expect(number, 'the form changed while its save was pending').toHaveValue('SR-2037-7');
  await expectHeldWrite(page, 'billing-decision');

  await answerHeldWrite(page, 'untyped_refusal');
  const lost = dialog.getByText('Die Antwort ist ausgeblieben. Versuche es erneut.', { exact: true });
  await expect(lost).toBeVisible();
  await expect(number).toHaveValue('SR-2037-7');
  await expect(number).toBeFocused();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'billing-decision', 'billing-decision');
  await expect(lost, 'the failed save still shows while the next one runs').toBeHidden();
  const [first, repeated] = await keys();
  expect(first).toEqual(expect.any(String));
  expect(repeated, 'the same decision was sent as a new one').toBe(first);

  await answerHeldWrite(page, 'maintenance_billing_stale');
  await number.fill('SR-2037-8');
  await save.click();
  await expectHeldWrite(page, 'billing-decision', 'billing-decision', 'billing-decision');
  expect((await keys())[2], 'a changed decision repeated the earlier one').not.toBe(first);
});

test('a decision without its reason saves nothing and leads to the field until it is filled', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await shownRow(page).getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const reason = dialog.getByLabel('Begründung');
  const missing = dialog.getByText('Gib eine Begründung mit mindestens 3 Zeichen ein.', { exact: true });
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expect(missing).toBeVisible();
  await expect(reason).toBeFocused();
  await page.keyboard.type('Im Vertrag enthalten');
  await expect(missing).toBeHidden();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('the billing table keeps its headers where they are when the rows arrive, and a row starts on one line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const rows = Promise.withResolvers<void>();
  await openBillingFixture(page, 'maintenance-billing', rows.promise);
  const headers = page.getByRole('columnheader');
  const starts = () => headers.evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().left));
  await expect(headers).toHaveCount(4);
  const loading = await starts();
  rows.resolve();
  const row = shownRow(page);
  await expect(row).toBeVisible();
  expect(await starts()).toEqual(loading);

  const middle = async (text: string) => {
    const box = await row.getByText(text, { exact: true }).boundingBox();
    if (!box) throw new Error(`„${text}“ is not on screen`);
    return box.y + box.height / 2;
  };
  const number = await middle('AUF-2037-42');
  for (const text of ['ANL-2037-1', 'Erledigt', 'In Sykasoft abgerechnet', 'Nicht abrechnen'])
    expect(Math.abs((await middle(text)) - number), `„${text}“ left the row's first line`).toBeLessThan(2);
});

test('a route 403 for an organization change discards billing details while a transient read failure retains the stale page', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  const invoice = main.getByText('Rechnung RE-2037-42', { exact: true });
  await expect(invoice.filter({ visible: true })).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('load_failed'));
  await page.getByRole('button', { name: 'Abrechnung aktualisieren', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'eventuell nicht mehr aktuell' })).toBeVisible();
  await expect(invoice.filter({ visible: true })).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('organization_changed'));
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(invoice).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung', { exact: true })).toBeVisible();
});

test('losing the office role unmounts the billing reader and its open decision dialog', async ({ page }) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.setRole('employee'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toHaveCount(0);
  await expect(main.getByText('Im Vertrag enthalten', { exact: false })).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Wartung', { exact: true })).toBeVisible();
});

test('a definitive organization_changed write refusal closes the dialog and discards retained rows', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Falscher Besuch');
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('organization_changed'));
  await answerHeldWrite(page, 'organization_changed');
  await expect(dialog).toHaveCount(0);
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Die Entscheidung wurde abgelehnt.' }),
  ).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead(null));
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(visibleText(main, 'Rechnung RE-2037-42', true)).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test('an untyped action rejection keeps the failed save visible until the next denied refresh clears the rows', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  const invoice = main.getByText('Rechnung RE-2037-42', { exact: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Falscher Besuch');
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await answerHeldWrite(page, 'untyped_refusal');
  await expect(
    dialog.getByText('Die Antwort ist ausgeblieben. Versuche es erneut.', { exact: true }),
  ).toBeVisible();
  await expect(invoice.filter({ visible: true })).toBeVisible();
  await expect(dialog.getByLabel('Begründung')).toHaveValue('Falscher Besuch');
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('organization_changed'));
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page.getByRole('button', { name: 'Abrechnung aktualisieren', exact: true }).click();
  await expect(invoice).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung', { exact: true })).toBeVisible();
});

test('a failed initial workspace keeps tab navigation and the healthy billing reader available', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-workspace-error');
  const main = page.getByRole('main');
  await expect(
    main.getByText('Die Wartungsübersicht konnte nicht geladen werden', { exact: true }),
  ).toBeVisible();
  await main.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  await page.getByRole('tab', { name: 'Abrechnung', exact: false }).click();
  await expect(visibleText(main, 'Rechnung RE-2037-42', true)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zurücknehmen', exact: true })).toBeVisible();
});
