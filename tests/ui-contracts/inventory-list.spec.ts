import { expect, test } from '@playwright/test';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import { textInDom } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { expectReadable } from './readable';

const office = { heading: 'Inventar', stylesheet: true, extraCss: appFonts() };

function firstOrder(main: Element, answer?: boolean) {
  // Both responses in one turn keep the import pending through the failed refresh.
  if (answer) {
    window.uiContractAnswerInventoryRead('orders');
    window.uiContractAnswerInventoryRead('orders-and-baskets-failed');
  }
  const retries = [...main.querySelectorAll<HTMLButtonElement>('[role=status] button:enabled')];
  if (answer) retries.at(-1)?.focus({ preventScroll: true });
  const row = main.querySelector(
    window.innerWidth < 768 ? 'ul[aria-label="Bestellungen"] [data-slot=list-row]' : 'tbody tr',
  );
  if (!row) throw new Error('Missing first order row');
  return {
    top: row.getBoundingClientRect().top,
    retryTops: retries.map((button) => button.getBoundingClientRect().top),
    loading: row.hasAttribute('data-skeleton'),
    baskets: main.querySelector<HTMLElement>('ul[aria-label="Empfangene Warenkörbe"]')?.innerText ?? null,
  };
}

test('Geplant shows only the planned IDs and keeps thousandths', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-refresh', office);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('planned'));
  const planned = page.getByRole('region', { name: 'Geplant', exact: true });
  const transfer = planned.getByRole('button', { name: 'Umlagern', exact: true });
  await expect(transfer).toBeVisible();
  await expect(planned).toContainText('4,001');
  await expect(planned).toContainText('0,001');
  await expect(planned).not.toContainText('Bogen 90°');
});

test('Lager keeps its count, reservations and transfer', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-refresh', office);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('locations'));
  const places = page.getByRole('region', { name: 'Lager', exact: true });
  const place = places.getByRole('region', { name: 'Hauptlager', exact: true });
  const count = place.getByRole('button', { name: 'Hauptlager zählen', exact: true });
  await expect(count).toBeVisible();
  await expect(place).toContainText('7 Artikel');
  await expect(place).toContainText('1 Meter reserviert');
  await expect(place).toContainText('3 Meter verfügbar');
  await expect(place.getByRole('button', { name: 'Umlagern', exact: true })).toBeVisible();
});

test('failed orders and baskets keep the first order in place while its code loads', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-refresh', office);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const main = page.getByRole('main');
  const loading = await main.evaluate(firstOrder, true);
  expect(loading.loading).toBe(true);
  expect(loading.retryTops, 'both retries before the import resolves').toHaveLength(2);
  const order = main.getByRole('link', { name: /GM-20413/ });
  await expect(order).toBeVisible();
  await expect(order).toHaveAttribute('href', '/inventar/bestellungen/order');
  const ready = await main.evaluate(firstOrder);
  expect(ready.loading).toBe(false);
  expect(Math.abs(loading.top - ready.top), 'first order displacement').toBeLessThanOrEqual(8);
  expect(loading.baskets).toEqual(ready.baskets);
  expect(ready.retryTops).toEqual(loading.retryTops);
  const orders = main.getByRole('status').filter({ hasText: 'Bestellungen' });
  await expect(orders.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeFocused();
  expect(ready.baskets).toContain('Bestellung unklar');
  const baskets = main.getByRole('status').filter({ hasText: 'Warenkörbe' });
  await expectReadable(baskets.getByRole('paragraph').filter({ hasText: 'Die empfangenen Warenkörbe' }));
  await expect(baskets.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
});

test('a failed history refresh keeps the last movements inert until a successful retry', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', office);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('movements'));
  const job = page.getByRole('link', { name: /AUF-2026-125/ });
  await expect(job).toBeVisible();
  await page.evaluate(() => window.uiContractAnswerInventoryRead('movements-failed'));
  const stale = page.getByRole('main').locator('[data-slot=stale-content]');
  await expect(stale).toHaveAttribute('inert', '');
  await expect(stale).toContainText('Kugelhahn 28 mm');
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await page.evaluate(() => window.uiContractAnswerInventoryRead('movements'));
  await expect(stale).toHaveCount(0);
  await expect(job).toBeVisible();
});

test('a numbered place shows its reserved and available amounts and each place its transfer on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-refresh', office);
  const list = page.getByRole('region', { name: 'Alle Artikel', exact: true });
  const valve = list.getByRole('group', { name: /^Rückflussverhinderer/ });
  const stock = valve.getByText(/^4 Stück/);
  await expect(stock).toHaveText('4 Stück · 1 reserviert · 3 verfügbar');
  const buttons = list.getByRole('button', { name: 'Umlagern', exact: true });
  await expect(buttons).toHaveCount(2);
});

test('the article shows all three decimals from the form through confirmation on both layouts', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-refresh', office);
  await page.getByRole('button', { name: 'Artikel anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel anlegen' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill('Montagerohr');
  await dialog.locator('#inventory-item-unit').click();
  await page.getByRole('option', { name: 'Meter', exact: true }).click();
  await dialog.locator('#inventory-item-initial-location').click();
  await page.getByRole('option', { name: /Bus 1/ }).click();
  await dialog.locator('#inventory-item-initial-quantity').fill('7,125');
  await expect(dialog).toContainText('Beim Speichern werden 7,125 Meter in das gewählte Lager gebucht.');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  for (const pending of [true, false]) {
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const row = pending
        ? page
            .getByRole('status', { name: 'Artikel wird angelegt', exact: true })
            .filter({ hasText: 'Montagerohr' })
        : page.getByRole(width === 375 ? 'group' : 'row', { name: /Montagerohr/ });
      await expect(row).toContainText('7,125 Meter');
      await expect(row).not.toContainText('7,13 Meter');
      if (width === 1280) {
        const place = row.getByText('Bus 1', { exact: true });
        await expect(place).toBeVisible();
        const lines = await place.evaluate((el) => el.parentElement?.innerText);
        expect(lines).toMatch(/Bus 1\n+7,125 Meter/);
      }
    }
    if (pending)
      await page.evaluate(() => {
        window.uiContractWrites.answer?.(null);
        window.uiContractAnswerInventoryRead('created');
      });
  }
});

test('a new article keeps one attempt key from its opening through a lost answer', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', office);
  const open = page.getByRole('button', { name: 'Artikel anlegen', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Artikel anlegen' });
  const name = dialog.getByRole('textbox', { name: /^Name/ });
  const submit = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await open.click();
  await name.fill('Montagerohr');
  await submit.click();
  await answerHeldWrite(page, 'answer_lost');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Die Antwort ist ausgeblieben. Versuche es erneut. Bleib dafür in diesem Fenster.',
  );
  await expect(name).toHaveValue('Montagerohr');
  await name.fill('Montageschiene');
  await submit.click();
  await answerHeldWrite(page, 'attempt_changed');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Ein früherer Versuch hat andere Werte gespeichert. Lade die Seite neu und prüfe, was gespeichert ist.',
  );

  // While the save waits, the office edits another article. The lost answer
  // brings back the new article's values with their own key.
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await open.click();
  await name.fill('Rohrschelle');
  await submit.click();
  await expectHeldWrite(page, 'create-article', 'create-article', 'create-article');
  await page
    .getByRole('row', { name: /Kupferrohr/ })
    .getByRole('button', { name: 'Aktionen', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Bearbeiten', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Artikel bearbeiten' })).toBeVisible();
  await answerHeldWrite(page, 'answer_lost');
  await expect(name).toHaveValue('Rohrschelle');
  await submit.click();
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);

  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  const create = z.object({ name: z.string(), attemptKey: uuidSchema });
  const sent = calls.map(({ input }) => create.parse(input));
  const first = sent[0]?.attemptKey;
  const next = sent[2]?.attemptKey;
  expect(sent).toEqual([
    { name: 'Montagerohr', attemptKey: first },
    { name: 'Montageschiene', attemptKey: first },
    { name: 'Rohrschelle', attemptKey: next },
    { name: 'Rohrschelle', attemptKey: next },
  ]);
  expect(next).not.toBe(first);
});

test('the preview follows the selected article and gives focus back to its row', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 950 });
  await openContractFixture(page, 'inventory-refresh', office);
  const pane = page.getByRole('complementary');
  await expect(pane).toContainText('Kupferrohr');
  const valve = page.getByRole('button', { name: /Vorschau für Rückfluss/ });
  await valve.click();
  await expect(pane).toContainText('Bus 1');
  await pane.getByRole('button', { name: 'Vorschau schließen', exact: true }).click();
  await expect(pane).toHaveCount(0);
  await expect(valve).toBeFocused();
  await valve.press('Enter');
  await expect(pane).toContainText('Bus 1');
  await page.evaluate(() => window.uiContractAnswerInventoryRead('planned'));
  await expect(pane).toContainText('0,001 Meter');
  await expect(pane).not.toContainText('Bogen 90°');
  await page.evaluate(() => window.uiContractAnswerInventoryRead('planned-empty'));
  await expect(pane).toHaveCount(0);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('long-place'));
  await expect(pane).toContainText('1 Meter reserviert');
  expect(await pane.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
});

test('article preview and row keep confirmed stock and send one operation id per dialog opening', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 950 });
  await openContractFixture(page, 'inventory-refresh', office);
  const pane = page.getByRole('complementary');
  const pipe = page.getByRole('row', { name: /Kupferrohr/ });
  const open = pane.getByRole('button', { name: 'Bestand ändern', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Bestand ändern', exact: true });
  const quantity = dialog.locator('#inventory-stock-quantity');
  await quantity.fill('1,125');
  const submit = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await submit.click();
  await page.evaluate(() => window.uiContractWrites.answer?.('answer_lost'));
  await expect(dialog.getByRole('alert')).toHaveText(
    'Die Antwort ist ausgeblieben. Versuche es erneut. Bleib dafür in diesem Fenster.',
  );
  await expect(quantity).toHaveValue('1,125');
  await expect(submit).toBeEnabled();
  await submit.click();
  await page.evaluate(() => window.uiContractWrites.answer?.(null));
  await expect(dialog).toHaveCount(0);
  for (const region of [pipe, pane]) await expect(region).toContainText('4 Meter');
  await page.evaluate(() => window.uiContractAnswerInventoryRead('booked'));
  for (const region of [pipe, pane]) await expect(region).toContainText('5,125 Meter');
  await page.evaluate(() => window.uiContractAnswerInventoryRead('loaded'));
  for (const region of [pipe, pane]) await expect(region).toContainText('4 Meter');

  await open.click();
  await dialog.getByRole('button', { name: 'Entnehmen', exact: true }).click();
  await quantity.fill('6');
  await submit.click();
  await page.evaluate(() => window.uiContractWrites.answer?.('stock_would_go_negative'));
  await expect(dialog.getByRole('alert')).toContainText('Der Bestand in diesem Lager reicht nicht aus.');
  await quantity.fill('1,125');
  await submit.click();
  await page.evaluate(() => window.uiContractWrites.answer?.('answer_lost'));
  await expect(dialog.getByRole('alert')).toContainText('Die Antwort ist ausgeblieben.');
  await quantity.fill('2');
  await submit.click();
  await page.evaluate(() => window.uiContractWrites.answer?.('material_idempotency_conflict'));
  await expect(dialog.getByRole('alert')).toHaveText(
    'Diese Buchung wurde schon mit anderen Angaben gespeichert. Schließe das Formular und prüfe die Bestände.',
  );

  const calls = await page.evaluate(() => window.uiContractWrites.calls);
  const booking = z.object({ operationId: uuidSchema, quantity: z.number() });
  const sent = calls.map(({ input }) => booking.parse(input));
  const first = sent[0]?.operationId;
  const next = sent[2]?.operationId;
  expect(sent).toEqual([
    { operationId: first, quantity: 1.125 },
    { operationId: first, quantity: 1.125 },
    { operationId: next, quantity: 6 },
    { operationId: next, quantity: 1.125 },
    { operationId: next, quantity: 2 },
  ]);
  expect(next).not.toBe(first);
});

test('the basket retry stays labelled after the last waiting basket disappears', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', office);
  const baskets = page.getByRole('region', { name: 'Empfangene Warenkörbe', exact: true });
  await page.evaluate(() => window.uiContractAnswerInventoryRead('orders'));
  await expect(baskets.getByRole('link')).toBeVisible();
  await page.evaluate(() => window.uiContractAnswerInventoryRead('orders-without-baskets'));
  await expect(baskets).toHaveCount(0);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('basket-failed'));
  await expect(baskets.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible();
  await expect(baskets.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /GM-20413/ })).toBeVisible();
});

test('both first-read failures offer their retry immediately without retained rows', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', office);
  const main = page.getByRole('main');
  for (const section of ['Warenkörbe', 'Bestellungen']) {
    const failures = await main.evaluate((element) => {
      window.uiContractAnswerInventoryRead('orders-and-baskets-failed');
      return [...element.querySelectorAll('[role=alert]')].map((alert) => ({
        text: alert.textContent,
        retry: !!alert.querySelector('button:enabled'),
      }));
    });
    expect(failures).toEqual([
      { text: expect.stringContaining('Warenkörbe'), retry: true },
      { text: expect.stringContaining('Bestellungen'), retry: true },
    ]);
    await expect(main.locator('[data-slot=stale-content]')).toHaveCount(0);
    const alert = main.getByRole('alert').filter({ hasText: section });
    const retry = alert.getByRole('button', { name: 'Erneut versuchen', exact: true });
    await retry.press('Enter');
    await expect(retry).toBeDisabled();
    await page.evaluate(() => window.uiContractAnswerInventoryRead('orders'));
    await expect(main.getByRole('link', { name: /GM-20413/ })).toBeVisible();
    await page.evaluate(() => window.uiContractAnswerInventoryRead('loaded'));
  }
});

test('a failed order or basket refresh keeps just that region inert', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 950 });
  await openContractFixture(page, 'inventory-refresh', office);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('orders'));
  const pane = page.getByRole('complementary');
  await page.getByRole('button', { name: /Vorschau für .*GM-20500/ }).click();
  const open = pane.getByRole('link', { name: 'Öffnen', exact: true });
  await expect(open).toHaveAttribute('href', '/inventar/bestellungen/second');
  const stale = page.getByRole('main').locator('[data-slot=stale-content]');
  for (const answer of ['orders-failed', 'basket-failed'] as const) {
    await page.evaluate((key) => window.uiContractAnswerInventoryRead(key), answer);
    await expect(stale).toHaveAttribute('inert', '');
    await expect(stale).toContainText(answer === 'orders-failed' ? 'GM-20500' : 'Warenkorb von');
    await expect(pane.locator('[inert]')).toHaveCount(answer === 'orders-failed' ? 1 : 0);
    await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await page.evaluate(() => window.uiContractAnswerInventoryRead('orders'));
    await expect(stale).toHaveCount(0);
    await expect(open).toHaveAttribute('href', '/inventar/bestellungen/second');
  }
});

test('a refused article edit keeps the draft and sends only the same changed fields and opened values twice', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-refresh', office);
  await page
    .getByRole('row', { name: /Kupferrohr/ })
    .getByRole('button', { name: 'Aktionen' })
    .click();
  await page.getByRole('menuitem', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  const sku = dialog.locator('#inventory-item-internal-sku');
  const minimum = dialog.locator('#inventory-item-minimum-stock');
  const submit = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await sku.fill('ROHR-15');
  await minimum.fill('7,125');
  const input = {
    id: 'listed',
    internalSku: 'ROHR-15',
    globalMinimumStock: 7.125,
    expected: { internalSku: null, globalMinimumStock: 0 },
  };
  for (const count of [1, 2]) {
    await submit.click();
    await expect(submit).toBeDisabled();
    const calls = await page.evaluate(() => window.uiContractWrites.calls);
    expect(calls).toEqual(Array.from({ length: count }, () => ({ kind: 'update-article', input })));
    await answerHeldWrite(page, 'item_changed');
    await expect(dialog.getByRole('alert')).toHaveText(CHANGED_MEANWHILE);
    await expect(textInDom(page, CHANGED_MEANWHILE)).toHaveCount(1);
    await expect(sku).toHaveValue('ROHR-15');
    await expect(minimum).toHaveValue('7,125');
    await page.evaluate(() => window.uiContractAnswerInventoryRead('booked'));
  }
  await sku.fill('');
  // The opened 0, only written differently.
  await minimum.fill('0,0');
  await submit.click();
  expect(await page.evaluate(() => window.uiContractWrites.calls.at(-1)?.input)).toEqual({
    id: 'listed',
    expected: {},
  });
  await answerHeldWrite(page, 'no_changes');
  await expect(dialog).toHaveCount(0);
});
