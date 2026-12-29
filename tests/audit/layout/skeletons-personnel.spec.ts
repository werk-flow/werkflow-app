import { test } from '../support/fixtures';
import { skeletonGeometryRoundCases } from '../support/skeleton-geometry-cases';
import { captureSkeletonGeometry } from '../support/skeleton-geometry';
import { giveEmployeeOrdinaryName } from '../support/ordinary-employee';
import { surfaceDestination } from '../support/surface-routes';
import { settleAcceptanceEntries } from '../support/acceptance-captures';

test.afterEach(async ({}, info) => {
  settleAcceptanceEntries(info);
});

for (const capture of skeletonGeometryRoundCases('personnel')) {
  test(`@AUDIT-LAYOUT-SKELETON personnel ${capture.id}`, async ({ rolePage, world, businessDate }, info) => {
    const page = await rolePage(capture.role);
    await giveEmployeeOrdinaryName(world);
    const destination = await surfaceDestination(capture.route, page, world, businessDate);
    await captureSkeletonGeometry(
      { page, world, businessDate, role: capture.role, route: destination.route },
      info,
      'skeleton-geometry',
      capture,
    );
  });
}
