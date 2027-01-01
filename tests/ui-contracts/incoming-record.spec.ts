import { layoutFindings } from '@/lib/testing/drift/layout-measure';
import { arrangementAt, LAYOUTS, readLayout } from '@/lib/testing/drift/layouts';
import { inScope } from '@/lib/testing/drift/patterns';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  startSkeletonGeometry,
  readSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function displayRecord(page: Page, mode: Window['recordMode']) {
  await page.evaluate((value) => {
    window.recordMode = value;
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  }, mode);
}
async function mountRecord(page: Page, width: number, mode: Window['recordMode'] = 'filled') {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
  await page.addInitScript((value) => {
    window.recordMode = value;
  }, mode);
  await openContractFixture(page, 'incoming-record', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: mode !== 'failed' ? 'Handel Nord' : 'Eingangsrechnung',
  });
}
for (const width of [375, 1280, 1920] as const) {
  test('an invoice keeps the facts through a failed refresh at ' + width, async ({ page }) => {
    await mountRecord(page, width);
    await expect(page.getByRole('main').getByText('1.487,50 €', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Zahlung erfassen|Werte/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Freigeben' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ansehen' })).toHaveAttribute('href', /eingang\/.*2$/);
    await expect(page.getByRole('main').getByText(/Skonto bis .* eingetragen/)).toBeVisible();
    await expect(page.getByRole('main').getByText('Kupferrohr')).toBeVisible();
    const layout = readLayout(LAYOUTS['admin-eingangsrechnung']);
    expect(
      await inScope(page, 'main', async () =>
        layoutFindings(page, {
          pattern: layout.pattern,
          arrangement: arrangementAt(layout, width),
          selected: false,
        }),
      ),
    ).toEqual([]);
    await displayRecord(page, 'failed');
    const facts = page.getByRole('main').locator('[data-pattern-region="facts"]');
    await expect(facts).toContainText('1.487,50 €');
    const retry = facts.getByRole('button', { name: 'Erneut versuchen' });
    await expect(retry).toBeVisible();
    await page.evaluate(() => {
      window.recordMode = 'filled';
    });
    await retry.click();
    await expect(retry).toHaveCount(0);
    await displayRecord(page, 'scan');
    await expect(page.getByRole('main').getByRole('button', { name: 'Werte speichern' })).toBeVisible();
    await expect(page.getByRole('main').getByText('Kupferrohr')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Ansehen' })).toHaveAttribute('href', /eingang\/.*2$/);
    await displayRecord(page, 'missing');
    await expect(page.getByRole('main').getByText('Keine Rechnung gefunden')).toBeVisible();
    await expect(facts).toHaveCount(0);
  });
}
test('a failed preview gets a new signature without losing the checks', async ({ page }) => {
  await mountRecord(page, 1280, 'expired');
  const main = page.getByRole('main');
  const original = main.locator('[data-pattern-region="original"]');
  await expect(main.getByText(/keine doppelte Rechnung/)).toBeVisible();
  await page.evaluate(() => {
    window.recordMode = 'waiting';
  });
  const retry = original.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(retry).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('sign-preview')));
  await expect(original.locator('iframe')).toHaveAttribute('src', /contract.pdf/);
  await displayRecord(page, 'unsupported');
  await expect(original.getByRole('button', { name: 'Herunterladen' })).toBeVisible();
  await expect(original.locator('iframe')).toHaveCount(0);
  await displayRecord(page, 'xml');
  await expect(original).toContainText('NL-204518');
  await expect(original.locator('iframe')).toHaveCount(0);
  await expect(main.getByText(/Diese Rechnung gibt es schon/)).toBeVisible();
  await expect(main.getByText(/Ob es die Rechnung schon gibt/)).toHaveCount(0);
  await displayRecord(page, 'xml-failed');
  await expect(original.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await expect(original).toContainText('NL-204518');
});
test('a first failure retries the page', async ({ page }) => {
  await mountRecord(page, 1280, 'failed');
  await expect(
    page.getByRole('main').getByText('Eingangsrechnung konnte nicht geladen werden'),
  ).toBeVisible();
  await page.evaluate(() => {
    window.recordMode = 'filled';
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('main').getByText('Kupferrohr')).toBeVisible();
});

for (const width of [375, 1280])
  test('the incoming loading frame holds an approvable structured PDF at ' + width, async ({ page }) => {
    await mountRecord(page, width);
    // The page of an approvable invoice always asks for its comparison.
    await page.evaluate(() => {
      window.comparisonMode = 'reference';
    });
    await displayRecord(page, 'assigned');
    await expect(page.getByRole('heading', { name: /Haustechnik Sonnenberg/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Freigeben' })).toBeVisible();
    const card = page.getByRole('main').locator('[data-pattern-region="next"]');
    const cardHeight = () => card.evaluate((node) => node.getBoundingClientRect().height);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await startSkeletonGeometry(page);
    const ready = await readSkeletonGeometry(page);
    const height = await cardHeight();
    const historyRow = page
      .getByRole('main')
      .locator('[data-pattern-region="history"] [data-slot="list-row"]');
    const columns = await historyRow.evaluate((row) => getComputedStyle(row).gridTemplateColumns);
    await displayRecord(page, 'loading');
    await expect(page.getByRole('main').locator('[data-slot="skeleton"]')).not.toHaveCount(0);
    const loading = await readSkeletonGeometry(page);
    await stopSkeletonGeometry(page);
    await expect(card).toBeVisible();
    expect(Math.abs(height - (await cardHeight()))).toBeLessThanOrEqual(8);
    expect(await historyRow.evaluate((row) => getComputedStyle(row).gridTemplateColumns)).toBe(columns);
    const timestamp = historyRow.locator(':scope > :first-child');
    await expect(timestamp.locator('[data-slot="skeleton"]')).toHaveCount(2);
    expect(
      frameBreaches(loading, ready),
      JSON.stringify({ loading: loading.parts, ready: ready.parts }),
    ).toEqual([]);
  });

for (const width of [375, 1280])
  test('a supplier proposal and distinct tax categories at the same rate at ' + width, async ({ page }) => {
    await mountRecord(page, width, 'proposal');
    const main = page.getByRole('main');
    await expect(main.getByText('Lieferant vorgeschlagen', { exact: true })).toBeVisible();
    await expect(main.getByText('Lieferant vorgeschlagen nach Zuordnung durch Kim Meyer')).toBeVisible();
    await expect(main.getByText('Handel Nord GmbH')).toBeVisible();
    await expect(main.getByText('123/456/78901')).toBeVisible();
    const facts = main.locator('[data-pattern-region="facts"]');
    const lines = main.locator('[data-pattern-region="side"]');
    await expect(lines.getByText(/Bestellnummer AB-31.*Nullsteuersatz \(0\s%\)/)).toBeVisible();
    for (const label of ['Nullsteuersatz (0 %)', 'steuerfrei (0 %)']) {
      await expect(facts.getByText('Netto · ' + label, { exact: true })).toBeVisible();
      await expect(facts.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(main.getByText('1.000,00 €')).toBeVisible();
    await expect(main.getByRole('button', { name: 'Herunterladen' })).toBeVisible();
    await expect(main.locator('iframe')).toHaveCount(0);
  });

test('a failed image transfer after signing can be retried', async ({ page }) => {
  const url = 'http://localhost/contract.pdf';
  await page.route(url, (route) => route.fulfill({ path: 'public/icons/icon-192.png' }));
  await page.route(url, (route) => route.abort(), { times: 1 });
  await mountRecord(page, 1280, 'photo');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.getByRole('img', { name: 'Beleg.jpg' })).toHaveJSProperty('naturalWidth', 192);
});
