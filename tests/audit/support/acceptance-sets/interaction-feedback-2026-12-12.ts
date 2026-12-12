import { getEmployeeRecordStateByUser } from '../../../golden/support/db/personnel';
import {
  getJobSiteContactState,
  seedJob,
  seedJobAssignment,
  seedJobDispatch,
} from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet } from '../acceptance-sets';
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
    const record = await getEmployeeRecordStateByUser(world.orgId, world.users.employee.id);
    await seedJobDispatch({ orgId: world.orgId, actorId, jobId, recipientEmployeeRecordIds: [record.id] });
    return number;
  });
  return { route: `/auftraege/${encodeURIComponent(jobNumber)}`, heading: title };
}

acceptanceSet({
  id: 'interaction-feedback-2026-12-12',
  captures: [
    {
      id: 'employee-job-client-loading',
      role: 'employee',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page', clientLoading: true },
      destination: dispatchedJob,
      state: 'loading',
      reveal: 'Material & Inventar',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
    {
      id: 'employee-job-ready',
      role: 'employee',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      destination: dispatchedJob,
      reveal: 'Material & Inventar',
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    },
  ],
  standalone: [],
});
