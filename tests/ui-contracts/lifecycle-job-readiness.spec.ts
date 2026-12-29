import { expect, test, type Locator, type Page } from '@playwright/test';
import { composeReadiness, type MaterialReadinessFacts } from '@/lib/dispatch/readiness';
import { appFonts } from './app-fonts';
import { nextStepPanel, openContractFixture } from './open-fixture';

function assessment(material: MaterialReadinessFacts) {
  return composeReadiness({
    planning: { state: 'assessed', localDate: '2027-01-15', conflicts: [] },
    site: { known: true, name: 'Hof', accessNotes: null },
    travelNotes: [],
    material,
  });
}

async function openReadiness(page: Page, material: MaterialReadinessFacts) {
  await page.addInitScript((snapshot) => {
    window.uiContractJobRecord = 'ready';
    window.uiContractLifecycleSeed = { readiness: snapshot };
  }, assessment(material));
  await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
}

function box(locator: Locator) {
  return locator.evaluate((node) => node.getBoundingClientRect());
}

test('job readiness keeps short values beside their labels and follows the record spacing', async ({
  page,
}) => {
  const region = await openReadiness(page, { state: 'no_demand' });
  await expect(region.getByText('4 von 6 erfüllt', { exact: true })).toBeVisible();
  await expect(region.getByText('Nicht bewertet', { exact: true })).toHaveCount(2);
  const markers = region.locator('[data-slot="marker"]');
  await expect(markers).toHaveCount(6);
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const desktop = width >= 1280;
    const next = await box(nextStepPanel(page));
    const section = await box(region);
    expect(section.top - next.bottom, 'section spacing at ' + width).toBe(desktop ? 30 : 26);
    const site = await box(region.getByText('Einsatzort', { exact: true }));
    const value = await box(region.getByText('Hof', { exact: true }));
    const travel = await box(region.getByText('Fahrzeit', { exact: true }));
    expect(site.x > travel.x, 'three columns at desktop widths').toBe(desktop);
    expect(value.y, 'site and its value at ' + width).toBe(site.y);
    if (desktop) expect(value.left - site.right).toBeCloseTo(7, 0);
    else expect(section.right - value.right).toBeCloseTo(0, 0);
  }
});

test('each stock warning stays visible across the full width below the short checks', async ({ page }) => {
  const lines = ['Ausdehnungsgefäß für Heizungsanlage', 'Anschlussverschraubung mit Dichtung'].map(
    (itemName) => ({ itemName, plannedQuantity: 3, takenQuantity: 1, availableQuantity: 0 }),
  );
  const material = { state: 'demand', lines } as const;
  const region = await openReadiness(page, material);
  const stock = assessment(material).dimensions.find((dimension) => dimension.key === 'material');
  if (!stock) throw Error('Missing material check');
  await expect(region.getByText('3 von 6 erfüllt', { exact: true })).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await box(region);
    const checksBottom = await region
      .locator('[data-slot="marker"]')
      .evaluateAll((markers) => Math.max(...markers.map((marker) => marker.getBoundingClientRect().bottom)));
    for (const text of stock.details) {
      const warning = region.getByText(text, { exact: true });
      await expect(warning).toBeVisible();
      const detail = await box(warning);
      expect(detail.top).toBeGreaterThanOrEqual(checksBottom);
      expect(detail.width).toBeCloseTo(bounds.width, 0);
    }
  }
});

test('retrying a failed material check restores the assessment and its start action', async ({ page }) => {
  const region = await openReadiness(page, { state: 'unknown' });
  const start = nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true });
  const retry = region.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeEnabled();
  await expect(start).toHaveCount(0);
  await page.evaluate(
    (readiness) => {
      const state = window.uiContractLifecycle;
      state.snapshot = { ...state.snapshot, readiness };
    },
    assessment({ state: 'no_demand' }),
  );
  await retry.press('Enter');
  await expect(region.getByText('4 von 6 erfüllt', { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(start).toBeEnabled();
});
