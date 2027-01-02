import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

/** The way back of a record: its arrow's size (null while hidden) and the place of its label. */
async function wayBack(page: Page, record: string) {
  const path = page
    .getByRole('region', { name: record, exact: true })
    .getByRole('navigation', { name: 'Pfad' });
  const back = path.getByRole('link', { name: 'Kunden', exact: true });
  await expect(back).toBeVisible();
  const arrow = back.locator('svg');
  const label = await back.getByText('Kunden', { exact: true }).boundingBox();
  return {
    arrow: (await arrow.isVisible()) ? ((await arrow.boundingBox())?.width ?? null) : null,
    label: label && { x: label.x, y: label.y },
  };
}

test('the arrow stands before a path of one entry, and a name that comes later never takes it away', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'record-path', { stylesheet: true });
  const loading = { named: await wayBack(page, 'Name folgt'), ends: await wayBack(page, 'Ohne Namen') };
  expect(loading.named.arrow).toBeNull();
  expect(loading.ends.arrow).toBe(16);
  expect((await wayBack(page, 'Nicht geladen')).arrow).toBe(16);

  await page.evaluate((event) => window.dispatchEvent(new Event(event)), ROUTE_REFRESH_EVENT);
  const named = page.getByRole('region', { name: 'Name folgt', exact: true });
  await expect(named.getByRole('navigation', { name: 'Pfad' })).toContainText('Familie Sommer');
  expect(await wayBack(page, 'Name folgt')).toEqual(loading.named);
  expect(await wayBack(page, 'Ohne Namen')).toEqual(loading.ends);

  // The phone shows the arrow alone on every record.
  await page.setViewportSize({ width: 375, height: 900 });
  for (const record of ['Name folgt', 'Ohne Namen', 'Nicht geladen'])
    expect((await wayBack(page, record)).arrow, record).toBe(22);
});
