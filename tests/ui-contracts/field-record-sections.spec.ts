import { expect, test, type Page } from '@playwright/test';
import { expectNoSidewaysOverflow } from '../audit/support/layout-measure';
import { openContractFixture } from './open-fixture';

// The sections that only some jobs have, as the app draws them, on the page that places them.

async function openSections(page: Page, options: NonNullable<Window['uiContractFieldSections']>) {
  await page.addInitScript((options) => {
    window.uiContractFieldSections = options;
  }, options);
  await openContractFixture(page, 'field-record-sections', { stylesheet: true });
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

for (const width of [375, 1280] as const) {
  test(`service, maintenance, equipment, handover and own times keep long names inside at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openSections(page, { page: 'job' });
    await expect(section(page, 'Meine Zeit')).toContainText('14.12.2026');
    await tab(page, 'Details').click();
    await expect(section(page, 'Serviceeinsatz')).toContainText('Schlüssel bei der Hausverwaltung');
    await expect(section(page, 'Wartung')).toContainText('Filter vor der Messung tauschen.');
    await expect(section(page, 'Anlagen am Einsatzort')).toContainText('Nummer im Altsystem: ALT-77');
    await expectNoSidewaysOverflow(page, 'the details of a job');
    await tab(page, 'Auftrag').click();
    await expect(section(page, 'Übergabestand')).toContainText('Freigabe 2');
    await expect(section(page, 'Übergabestand').getByRole('button')).toHaveText('Übergabedokument');
    await expect(section(page, 'Meine Zeit')).toBeVisible();
    await expectNoSidewaysOverflow(page, 'the order of a job');
  });
}

test('a link to an Anlage opens „Details“ and focuses that Anlage', async ({ page }) => {
  await openSections(page, { page: 'job' });
  await page.evaluate(() => {
    location.hash = 'anlage-1';
  });
  await expect(tab(page, 'Details')).toHaveAttribute('aria-selected', 'true');
  await expect(section(page, 'Anlagen am Einsatzort').locator('#anlage-1')).toBeFocused();
});

test('a link to an Anlage that failed to load focuses the failure', async ({ page }) => {
  await openSections(page, { page: 'job', equipmentFailed: true });
  await page.evaluate(() => {
    location.hash = 'anlage-1';
  });
  await expect(tab(page, 'Details')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert')).toContainText('Anlagendaten nicht verfügbar');
  await expect(page.getByRole('alert')).toBeFocused();
});

test('the project lead reads the Arbeitsnachweise of one job at a time', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openSections(page, { page: 'lead' });
  const job = (number: string) => page.getByTestId('led-job').filter({ hasText: number });
  const heatPump = job('AUF-2026-201');
  const radiator = job('AUF-2026-202');
  const evidence = page.getByTestId('work-artifacts-section');
  await expect(heatPump).toBeVisible();
  await expect(evidence).toHaveCount(0);
  await heatPump.getByRole('button', { name: 'Nachweise ansehen (0)' }).click();
  await expect(heatPump.getByTestId('work-artifacts-section')).toBeVisible();
  await expectNoSidewaysOverflow(page, 'the jobs of a project lead');
  await radiator.getByRole('button', { name: 'Nachweise ansehen (0)' }).click();
  await expect(evidence).toHaveCount(1);
  await expect(radiator.getByTestId('work-artifacts-section')).toBeVisible();
  await expect(heatPump.getByRole('button', { name: 'Nachweise ansehen (0)' })).toBeVisible();
});
