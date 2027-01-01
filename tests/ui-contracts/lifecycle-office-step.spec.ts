import { expect, test, type Page } from '@playwright/test';
import { composeReadiness, type SiteReadinessFacts } from '@/lib/dispatch/readiness';
import { workTransitionActionLabel } from '@/lib/work-lifecycle/types';
import { nextStepPanel, openContractFixture } from './open-fixture';

function assessSite(site: SiteReadinessFacts) {
  const { dimensions, unplannedReason } = composeReadiness({
    site,
    material: { state: 'no_demand' },
    travelNotes: [],
    planning: { state: 'assessed', localDate: '2026-11-11', conflicts: [] },
  });
  return { dimensions, unplannedReason, snapshot: [] };
}

async function openOffice(
  page: Page,
  seed: {
    readinessLoadFailed?: boolean;
    readiness?: ReturnType<typeof assessSite>;
    executionState?: 'in_progress';
  },
) {
  await page.addInitScript((snapshot) => {
    window.uiContractLifecycleSeed = snapshot;
  }, seed);
  await openContractFixture(page, 'lifecycle', { stylesheet: true });
}

test('an unstaffed all-day visit today opens planning because a team edit leaves it untouched', async ({
  page,
}) => {
  const today = '2026-12-28';
  await page.clock.setFixedTime(new Date(`${today}T10:00:00Z`));
  await page.addInitScript((plannedDate) => {
    window.uiContractVisit = { plannedDate, scheduledVisitCount: 1 };
    window.uiContractLifecycleSeed = {
      readiness: { dimensions: [], unplannedReason: 'no_assignees', snapshot: [] },
    };
  }, today);
  await openContractFixture(page, 'edit-job');
  await expect(
    nextStepPanel(page).getByRole('link', { name: 'In der Plantafel planen', exact: true }),
  ).toHaveAttribute('href', `/kalender?date=${today}`);
});

test('an assessment failure offers recovery before recommending a start', async ({ page }) => {
  await openOffice(page, { readinessLoadFailed: true });
  await expect(
    nextStepPanel(page).getByRole('heading', {
      name: 'Nächster Schritt: Einsatzbereitschaft prüfen',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('region', { name: 'Einsatzbereitschaft', exact: true })
      .getByRole('button', { name: 'Erneut versuchen' }),
  ).toBeEnabled();
});

test('a failed site read offers retry while the permitted start remains available', async ({ page }) => {
  await openOffice(page, { readiness: assessSite({ known: false, reason: 'load_failed' }) });
  const region = page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
  const start = { name: workTransitionActionLabel('not_started', 'in_progress'), exact: true };
  await expect(nextStepPanel(page)).toContainText('Einsatzbereitschaft prüfen');
  await expect(nextStepPanel(page).getByRole('button', start)).toHaveCount(0);
  await expect(page.getByRole('button', start)).toBeEnabled();
  await expect(region).toContainText('Einsatzort konnte nicht geladen werden');
  await page.evaluate(
    (readiness) => {
      const state = window.uiContractLifecycle;
      state.snapshot = { ...state.snapshot, readiness };
    },
    assessSite({ known: false, reason: 'missing' }),
  );
  await region.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(region).toContainText('Kein Einsatzort hinterlegt');
  await expect(nextStepPanel(page).getByRole('button', start)).toBeEnabled();
});

test('a live completion gate sends the office to the failing check and keeps its exception dialog', async ({
  page,
}) => {
  await openOffice(page, { executionState: 'in_progress' });
  const name = workTransitionActionLabel('in_progress', 'execution_complete');
  const panel = nextStepPanel(page);
  await expect(panel.getByRole('button', { name, exact: true })).toBeEnabled();
  await page.evaluate(() => {
    const state = window.uiContractLifecycle;
    state.snapshot = {
      ...state.snapshot,
      gates: { ...state.snapshot.gates, incompleteRequiredInstructions: 1 },
    };
    window.calendarContract.emit('job_instruction_items');
  });
  const link = panel.getByRole('link', { name: 'Offene Punkte prüfen', exact: true });
  await link.click();
  const checks = page.getByRole('region', { name: 'Vor dem Abschließen offen', exact: true });
  await expect(checks).toBeFocused();
  await expect(checks).toContainText('1 erforderlicher Arbeitsschritt offen');
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('dialog', { name, exact: true }).getByRole('checkbox')).toBeVisible();
});
