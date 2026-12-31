import { expect, test } from '@playwright/test';
import { composeReadiness } from '@/lib/dispatch/readiness';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { nextStepPanel, openContractFixture } from './open-fixture';

function routeAssessment(failed: boolean) {
  const { dimensions, unplannedReason } = composeReadiness({
    planning: { state: 'assessed', localDate: '2027-01-15', conflicts: [] },
    site: { known: true, name: 'Werkhalle Nord', accessNotes: null },
    travelNotes: [],
    material: failed
      ? { state: 'unknown' }
      : {
          state: 'demand',
          lines: [
            { itemName: 'Kupferrohr 15 mm', plannedQuantity: 1, takenQuantity: 0, availableQuantity: 3 },
          ],
        },
  });
  return { dimensions, unplannedReason, snapshot: [] };
}

for (const failed of [false, true]) {
  test(
    failed
      ? 'a recovered Material route clears the old readiness retry on the mounted job'
      : 'a failed shared line refresh stops recommending start on the mounted job',
    async ({ page }) => {
      await page.addInitScript((readiness) => {
        window.uiContractJobRecord = 'ready';
        window.uiContractLifecycleSeed = { readiness };
      }, routeAssessment(failed));
      await openContractFixture(page, 'edit-job');
      const visits = page.getByRole('region', { name: 'Einsätze', exact: true });
      const checks = page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
      const retry = checks.getByRole('button', { name: 'Erneut versuchen', exact: true });
      const start = nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true });
      await expect(failed ? retry : start).toBeEnabled();
      await expect(failed ? start : retry).toHaveCount(0);
      const mounted = await visits.elementHandle();
      await page.evaluate(
        ({ event, readiness }) => {
          window.uiContractJobMaterialReadiness = readiness;
          window.dispatchEvent(new Event(event));
        },
        { event: ROUTE_REFRESH_EVENT, readiness: routeAssessment(!failed) },
      );
      await expect.soft(failed ? retry : start).toHaveCount(0);
      await expect.soft(failed ? start : retry).toBeEnabled();
      expect(await mounted.evaluate((node) => node.isConnected)).toBe(true);
      expect(
        await page.evaluate(() =>
          window.uiContractServices.navigation.filter((call) => call === 'read-work-lifecycle'),
        ),
      ).toEqual([]);
    },
  );
}
