import { expect, test, type Page } from '@playwright/test';
import { composeReadiness } from '@/lib/dispatch/readiness';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

const DRAWN = { stylesheet: true, extraCss: appFonts() };

const { dimensions, unplannedReason } = composeReadiness({
  planning: { state: 'assessed', localDate: '2027-01-15', conflicts: [] },
  site: { known: true, name: 'Werkhalle Nord', accessNotes: null },
  travelNotes: [],
  material: {
    state: 'demand',
    lines: [{ itemName: 'Kupferrohr', plannedQuantity: 3, takenQuantity: 1, availableQuantity: 0 }],
  },
});
const stock = dimensions.find(({ key }) => key === 'material');

/** Below 1920 px the page's layout record names no side region, so only this holds its place. */
async function expectBelowMain(page: Page, sections: readonly string[]) {
  const content = page.getByRole('main');
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    let above = await content.locator('[data-pattern-region="main"]').boundingBox();
    for (const name of sections) {
      const box = await content.getByRole('region', { name, exact: true }).boundingBox();
      if (!above || !box) throw new Error(`The page shows no section ${name} at ${width}.`);
      expect(box.x, `${name} stands in the main column at ${width}`).toBe(above.x);
      expect(box.y, `${name} follows the section above it at ${width}`).toBeGreaterThanOrEqual(
        above.y + above.height,
      );
      above = box;
    }
  }
}

test('a job’s shortage and material follow the main column on a phone and a narrow desktop', async ({
  page,
}) => {
  if (!stock) throw new Error('The assessment has no material check.');
  await page.addInitScript(
    (readiness) => {
      window.uiContractOfficeJob = { failed: [] };
      window.uiContractLifecycleSeed = { readiness };
    },
    { dimensions, unplannedReason, snapshot: [] },
  );
  await openContractFixture(page, 'office-job-page', DRAWN);
  await expect(page.getByRole('main').getByText('Erster Heizkörper', { exact: true })).toBeVisible();
  await expectBelowMain(page, [stock.label, 'Material']);
});

test('a project’s material follows the main column on a phone and a narrow desktop', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractOfficeProject = { failed: [] };
  });
  await openContractFixture(page, 'office-project-page', DRAWN);
  await expect(page.getByRole('link', { name: /AUF-2026-202/ })).toBeVisible();
  await expectBelowMain(page, ['Material']);
});
