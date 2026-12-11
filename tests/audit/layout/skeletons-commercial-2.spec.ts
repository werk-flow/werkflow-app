import { test } from '../support/fixtures';
import { skeletonGeometryRoundCases } from '../support/skeleton-geometry-cases';
import { captureSkeletonGeometry } from '../support/skeleton-geometry';
import { surfaceDestination } from '../support/surface-routes';
import { settleAcceptanceEntries } from '../support/acceptance-captures';

test.afterEach(async ({}, info) => {
  settleAcceptanceEntries(info);
});

for (const capture of skeletonGeometryRoundCases('commercial', 1)) {
  test(`@AUDIT-LAYOUT-SKELETON commercial part 2 ${capture.id}`, async ({
    rolePage,
    world,
    businessDate,
  }, info) => {
    const page = await rolePage(capture.role);
    const destination = await surfaceDestination(capture.route, page, world, businessDate);
    await captureSkeletonGeometry(
      { page, world, businessDate, role: capture.role, route: destination.route },
      info,
      'skeleton-geometry',
      capture,
    );
  });
}
