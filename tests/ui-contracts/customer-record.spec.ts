import { expect, test } from '@playwright/test';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`history stays last when the work list grows at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      window.uiContractDriftLayout = { page: 'record', example: 'grouped-history' };
    });
    await openContractFixture(page, 'drift-layouts', {
      stylesheet: true,
      heading: 'Heizkörper im Dachgeschoss bleiben kalt',
      extraCss: appFonts(),
    });
    await showAppFonts(page);
    const main = page.getByRole('main');
    const sections = main.locator('[id][tabindex="-1"]');
    const order = () =>
      sections.evaluateAll((nodes) => {
        const history = nodes.find((node) => node.id === 'verlauf')?.getBoundingClientRect();
        if (!history) throw new Error('Missing history');
        return nodes
          .filter((node) => {
            const box = node.getBoundingClientRect();
            return (
              node.id !== 'verlauf' &&
              box.width &&
              Math.abs(box.left - history.left) < 1 &&
              box.bottom > history.top
            );
          })
          .map((node) => node.id);
      });
    await expect(main.getByRole('region', { name: 'Verlauf', exact: true })).toBeVisible();
    expect(await order()).toEqual([]);
    await startSkeletonGeometry(page);
    const before = await readSkeletonGeometry(page);
    const visits = main.getByRole('region', { name: 'Termin', exact: true });
    const heights = await visits.evaluate((section) => {
      const initial = section.clientHeight;
      const row = section.querySelector('[data-slot="list-row"]')?.parentElement;
      if (!row) throw new Error('Missing visit');
      row.after(row.cloneNode(true));
      return { initial, expanded: section.clientHeight };
    });
    expect(heights.expanded).toBeGreaterThan(heights.initial);
    const after = await readSkeletonGeometry(page);
    await stopSkeletonGeometry(page);
    expect(frameBreaches(before, after)).toEqual([]);
    expect(await order()).toEqual([]);
  });
}

test('a failed customer read keeps the open follow-up and its draft through recovery', async ({ page }) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Nächsten Schritt bearbeiten' }).click();
  const draft = page.getByRole('dialog').getByLabel('Notiz');
  await draft.fill('Morgen zurückrufen');
  const toggle = page.getByRole('button', { name: 'Kundendaten umschalten', includeHidden: true });
  await toggle.dispatchEvent('click');
  const record = page.getByRole('group', { name: 'Geladene Arbeit', includeHidden: true });
  await expect(record.locator('[data-slot="stale-content"]')).toHaveAttribute('inert', '');
  await expect(draft).toHaveValue('Morgen zurückrufen');
  await toggle.dispatchEvent('click');
  await expect(record.locator('[data-slot="stale-content"]')).toHaveCount(0);
  await expect(draft).toHaveValue('Morgen zurückrufen');
});

test('a failed refresh of an empty request list offers a retry until the next successful read', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const toggle = page.getByRole('button', { name: 'Anfragen umschalten' });
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toHaveCount(0);
  await toggle.click();
  await retry.click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  await toggle.click();
  await expect(retry).toHaveCount(0);
});

test('a visit change still refreshes a job retained after a failed work read', async ({ page }) => {
  await page.clock.install();
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Arbeitsdaten umschalten' }).click();
  await page.evaluate(() =>
    window.calendarContract.emit('planning_occurrences', { id: 'visit', job_id: '1' }),
  );
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
});

test('without an open follow-up work comes first in the main column', async ({ page }) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const main = page.getByRole('group', { name: 'Geladene Arbeit' }).locator('[data-pattern-region="main"]');
  await expect(main.locator('[data-pattern-region="next"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Nächsten Schritt umschalten' }).click();
  await expect(main.locator('[data-pattern-region="next"]')).toHaveCount(0);
  await expect(main.locator(':scope > :first-child')).toHaveAttribute('id', 'arbeit');
});
