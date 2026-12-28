import { expect, test, type Page, type Locator } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';

const office = { heading: 'Inventar', stylesheet: true, extraCss: appFonts() };

async function checkLoading(page: Page, row: Locator) {
  await page.evaluate(() => window.uiContractInventoryLoading(true));
  await expect(row).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await startSkeletonGeometry(page);
  const loading = await readSkeletonGeometry(page);
  await page.evaluate(() => window.uiContractInventoryLoading(false));
  await expect(row).toBeVisible();
  const ready = await readSkeletonGeometry(page);
  await stopSkeletonGeometry(page);
  expect(Object.keys(loading.skeletons).length).toBeGreaterThan(0);
  expect(frameBreaches(loading, ready)).toEqual([]);
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the office article list keeps its frame and transfer action at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'inventory-refresh', office);
    const results = page.getByRole('region', { name: 'Alle Artikel', exact: true });
    const transfer = results
      .getByRole(width < 768 ? 'group' : 'row', { name: /Kupferrohr/ })
      .getByRole('button', { name: 'Umlagern', exact: true });
    await expect(transfer).toBeVisible();
    await checkLoading(page, transfer);
    if (width >= 768) {
      const place = results.getByRole('cell').filter({ hasText: 'Hauptlager' });
      const height = await place.evaluate((element) => element.clientHeight);
      expect(height).toBeLessThan(112);
    }
  });

  test(`Geplant shows only the planned IDs and keeps thousandths at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'inventory-refresh', office);
    await page.evaluate(() => window.uiContractAnswerInventoryRead('planned'));
    const planned = page.getByRole('region', { name: 'Geplant', exact: true });
    const transfer = planned.getByRole('button', { name: 'Umlagern', exact: true });
    await expect(transfer).toBeVisible();
    await expect(planned).toContainText('4,001');
    await expect(planned).toContainText('0,001');
    await expect(planned).not.toContainText('Bogen 90°');
    await checkLoading(page, transfer);
  });
  test(`Lager keeps its count, reservations and transfer when loading at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'inventory-refresh', office);
    await page.evaluate(() => window.uiContractAnswerInventoryRead('locations'));
    const places = page.getByRole('region', { name: 'Lager', exact: true });
    const place = places.getByRole('region', { name: 'Hauptlager', exact: true });
    const count = place.getByRole('button', { name: 'Hauptlager zählen', exact: true });
    await expect(count).toBeVisible();
    await expect(places).toContainText('Die Lagerübersicht bleibt gleich.');
    await expect(place).toContainText('7 Artikel');
    await expect(place).toContainText('1 Meter reserviert');
    await expect(place).toContainText('3 Meter verfügbar');
    await expect(place.getByRole('button', { name: 'Umlagern', exact: true })).toBeVisible();
    await checkLoading(page, count);
  });
  test(`Bewegungen keeps the history filters and rows in place at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'inventory-refresh', office);
    if (width >= 1280) await page.addStyleTag({ content: 'body { padding-left: 248px; }' });
    await page.evaluate(() => window.uiContractAnswerInventoryRead('movements'));
    const job = page.getByRole('link', { name: /AUF-2026-125/ });
    await expect(job).toBeVisible();
    await checkLoading(page, job);
    if (width >= 1280) {
      const overflow = await page.getByRole('table').evaluate((table) => {
        const frame = table.parentElement;
        return frame && frame.scrollWidth - frame.clientWidth;
      });
      expect(overflow, 'Grund must fit beside the open sidebar').toBe(0);
    }
  });
}

test('planning guidance covers both jobs and projects when nothing awaits withdrawal', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', office);
  await page.evaluate(() => window.uiContractAnswerInventoryRead('planned-empty'));
  const planned = page.getByRole('region', { name: 'Geplant', exact: true });
  await expect(planned).toContainText('Material planst du im Auftrag oder Projekt unter „Material“.');
  await expect(planned).not.toContainText('Kupferrohr');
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

test('numbered places separate their names from stock and align transfers and status on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-refresh', office);
  const list = page.getByRole('region', { name: 'Alle Artikel', exact: true });
  const valve = list.getByRole('group', { name: /^Rückflussverhinderer/ });
  const name = valve.getByText('Bus 1', { exact: true });
  const stock = valve.getByText(/^4 Stück/);
  await expect(stock).toHaveText('4 Stück · 1 reserviert · 3 verfügbar');
  const top = (element: Element) => element.getBoundingClientRect().top;
  expect(await stock.evaluate(top)).toBeGreaterThan(await name.evaluate(top));
  const buttons = list.getByRole('button', { name: 'Umlagern', exact: true });
  await expect(buttons).toHaveCount(2);
  const edges = await buttons.evaluateAll((elements) =>
    elements.map((el) => el.getBoundingClientRect().right),
  );
  expect(new Set(edges).size).toBe(1);
  const status = await valve.getByText('Auf Lager', { exact: true }).evaluate(top);
  const title = await valve.getByText(/^Rückflussverhinderer/).evaluate(top);
  expect(Math.abs(status - title)).toBeLessThan(4);
});

test('the pending article keeps all three decimals until confirmation on both layouts', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', office);
  await page.getByRole('button', { name: 'Artikel anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel anlegen' });
  await dialog.getByRole('textbox', { name: /^Name/ }).fill('Montagerohr');
  await dialog.locator('#inventory-item-unit').click();
  await page.getByRole('option', { name: 'Meter', exact: true }).click();
  await dialog.locator('#inventory-item-initial-location').click();
  await page.getByRole('option', { name: /Bus 1/ }).click();
  await dialog.locator('#inventory-item-initial-quantity').fill('7,125');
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
