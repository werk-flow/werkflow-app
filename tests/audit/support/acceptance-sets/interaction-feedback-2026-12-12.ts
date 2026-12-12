import { expect } from '@playwright/test';
import { getEmployeeRecordStateByUser } from '../../../golden/support/db/personnel';
import {
  getJobSiteContactState,
  seedJob,
  seedJobAssignment,
  seedJobDispatch,
} from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';
import { jobDispatchSection } from '../../../golden/support/steps/dispatch';
import { prepareLayoutDetails } from '../layout-fixtures';
import { surfaceFixture } from '../surface-fixtures';

/** Both states show the same issued dispatch, without changing another capture's job. */
async function dispatchedJob(world: TestWorld) {
  const title = `Wartung am Heizkreisverteiler ${world.runId}`;
  const jobNumber = await surfaceFixture(world, 'acceptance.interaction-dispatch', async () => {
    const details = await prepareLayoutDetails(world);
    const { siteId } = await getJobSiteContactState(world.orgId, details.jobNumber);
    if (!siteId) throw new Error('The dispatch capture requires the layout site.');
    const number = `AUF-${world.runId}-INTERACTION`;
    const actorId = world.users.admin.id;
    const jobId = await seedJob({
      orgId: world.orgId,
      actorId,
      jobNumber: number,
      title,
      clientId: details.clientId,
      siteId,
    });
    await seedJobAssignment({ orgId: world.orgId, actorId, jobId, userId: world.users.employee.id });
    const record = await getEmployeeRecordStateByUser(world.orgId, world.users.admin.id);
    await seedJobDispatch({ orgId: world.orgId, actorId, jobId, recipientEmployeeRecordIds: [record.id] });
    return number;
  });
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: title };
}

acceptanceSet({
  id: 'interaction-feedback-2026-12-12',
  captures: [
    {
      id: 'admin-job-client-loading',
      role: 'admin',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page', clientLoading: true },
      destination: dispatchedJob,
      state: 'loading',
      act: async (scope) => {
        const region = jobDispatchSection(scope.page());
        await expect(region).toHaveAttribute('aria-busy', 'true');
        await expect(region.getByRole('heading', { name: 'Mein Einsatz', exact: true })).toBeVisible();
        await expect(region.locator('[data-slot="skeleton"]').first()).toBeVisible();
      },
      reveal: 'Material & Inventar',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      id: 'admin-job-ready',
      role: 'admin',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      destination: dispatchedJob,
      act: async (scope) => {
        await expect(
          jobDispatchSection(scope.page()).getByRole('button', { name: 'Einsatz bestätigen', exact: true }),
        ).toBeVisible();
      },
      reveal: 'Material & Inventar',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});
