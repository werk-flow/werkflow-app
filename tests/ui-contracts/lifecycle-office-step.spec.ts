import { expect, test, type Page } from '@playwright/test';
import { composeReadiness, type SiteReadinessFacts } from '@/lib/dispatch/readiness';
import { openBlocker } from '@/lib/testing/fixtures/work-lifecycle';
import { workTransitionActionLabel, type WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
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
    resolvedBlockers?: WorkLifecycleSnapshot['resolvedBlockers'];
  },
) {
  await page.addInitScript((snapshot) => {
    window.uiContractLifecycleSeed = snapshot;
  }, seed);
  await openContractFixture(page, 'lifecycle', { stylesheet: true });
}

test('the office sees both resolutions but can reopen only the ordinary blocker', async ({ page }) => {
  await openOffice(page, {
    resolvedBlockers: [
      { ...openBlocker('parking'), state: 'resolved', reason: 'customer', resolution_note: 'Ready for work' },
      {
        ...openBlocker('blocker'),
        id: 'material',
        state: 'resolved',
        reason: 'material',
        resolution_note: 'Delivered',
      },
    ],
  });
  const disclosure = page.getByRole('button', { name: 'Gelöste Blocker', exact: true });
  await disclosure.click();
  const list = disclosure.locator('+ div');
  const rows = list.locator(':scope > div > div');
  const parking = rows.filter({ hasText: 'Ready for work' });
  const blocker = rows.filter({ hasText: 'Delivered' });
  await expect(parking.getByText('Kunde', { exact: true })).toBeVisible();
  await expect(parking.getByText('Ready for work', { exact: true })).toBeVisible();
  await expect(blocker.getByText('Material', { exact: true })).toBeVisible();
  await expect(blocker.getByText('Delivered', { exact: true })).toBeVisible();
  const reopen = { name: 'Wieder öffnen', exact: true };
  await expect(list.getByRole('button', reopen)).toHaveCount(1);
  await expect(blocker.getByRole('button', reopen)).toBeVisible();
});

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

test('office readiness counts only assessed successes, keeps distinct warnings and leaves history visible', async ({
  page,
}) => {
  const warning = 'Team Nord: Termin überschneidet sich.';
  const other = 'Team Süd: Termin überschneidet sich.';
  await openOffice(page, {
    readiness: {
      dimensions: [
        { key: 'capacity', label: 'Kapazität', state: 'warning', details: [warning, other, warning] },
        { key: 'site', label: 'Einsatzort', state: 'ok', details: ['Werkhalle'] },
        {
          key: 'tools',
          label: 'Werkzeuge',
          state: 'unknown',
          details: ['Werkzeugverfügbarkeit nicht bewertet.'],
        },
      ],
      unplannedReason: null,
      snapshot: [],
    },
  });
  const region = page.getByRole('region', { name: 'Einsatzbereitschaft', exact: true });
  await expect(region.getByText('1 von 3 erfüllt', { exact: true })).toBeVisible();
  for (const word of ['Erfüllt', 'Prüfen']) {
    await expect(region.getByText(word, { exact: true })).toHaveClass(/sr-only/);
  }
  await expect(region.getByText('Nicht bewertet', { exact: true })).toBeVisible();
  await expect(region).not.toContainText('Werkzeugverfügbarkeit nicht bewertet.');
  await expect(page.getByRole('button', { name: 'Abschlussprüfungen', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Zum Verlauf', exact: true })).toHaveCount(0);
  await expect(region.getByText(warning, { exact: true })).toBeVisible();
  await expect(region.getByText(other, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Verlauf', exact: true })).toBeVisible();
  await expect(
    page.getByRole('main').getByText('Noch keine Änderung protokolliert.', { exact: true }),
  ).toBeVisible();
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
