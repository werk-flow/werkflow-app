import { test } from '../support/fixtures';
import { skeletonGeometryRoundCases } from '../support/skeleton-geometry-cases';
import { captureCommercialSkeleton } from '../support/commercial-skeleton';
import { settleAcceptanceEntries } from '../support/acceptance-captures';

test.afterEach(async ({}, info) => {
  settleAcceptanceEntries(info);
});

for (const capture of skeletonGeometryRoundCases('commercial', 2)) {
  test(`@AUDIT-LAYOUT-SKELETON commercial part 3 ${capture.id}`, async ({
    rolePage,
    world,
    businessDate,
  }, info) => {
    const page = await rolePage(capture.role);
    await captureCommercialSkeleton({ page, world, businessDate }, info, capture);
  });
}
