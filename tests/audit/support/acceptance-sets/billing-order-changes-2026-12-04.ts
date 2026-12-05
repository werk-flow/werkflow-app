import { expect, type Locator } from '@playwright/test';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedExtraOffer } from '../../../golden/support/db/order-extras';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// werk-flow/werkflow-planning#753: „Abrechnung prüfen“ of a job whose
// Nachtrag's Nachtragsangebot was accepted and released, its change's lines
// listed after the order's. The job is named after a tree no other set or
// opener uses.
const RELEASED = 'Nachtrag Holunderweg freigegeben';

/** The billing review of the job with the released change. */
async function reviewPage(world: TestWorld): Promise<SurfaceDestination> {
  const jobId = await surfaceFixture(world, 'acceptance.billing-order-changes.released', async () => {
    const { jobNumber } = await seedExtraOffer(world, RELEASED, 'freigegeben');
    const { data: job } = await createAdminClient()
      .from('jobs')
      .select('id')
      .eq('organization_id', world.orgId)
      .eq('job_number', jobNumber)
      .single()
      .throwOnError();
    return job.id;
  });
  return { route: `/auftraege/abrechnung/auftrag/${jobId}`, heading: `${RELEASED} ${world.runId}` };
}

/** The released change's section in view, with its first line rendered. */
async function changeSection(scope: Locator): Promise<void> {
  const section = scope.getByRole('region', { name: /^Nachtrag aus / });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('group').first()).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;

/**
 * werk-flow/werkflow-planning#753 of 2026-12-04: the review lists the
 * released change after the order, each line at its own price with what
 * remains, for Admin and Büro. Before the change the page listed no Nachtrag.
 */
function officeCapture(role: 'admin' | 'buero'): SetCapture {
  return {
    id: `${role}-nachtrag-in-abrechnung`,
    role,
    route: '/auftraege/abrechnung/[targetType]/[targetId]',
    view: { kind: 'page' },
    ...both,
    destination: reviewPage,
    act: changeSection,
  };
}

acceptanceSet({
  id: 'billing-order-changes-2026-12-04',
  captures: [officeCapture('admin'), officeCapture('buero')],
  standalone: [],
});
