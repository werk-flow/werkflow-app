import { test } from '../support/fixtures';
import { skeletonGeometryRoundCases } from '../support/skeleton-geometry-cases';
import { captureSkeletonGeometry } from '../support/skeleton-geometry';
import { addOrdinaryCustomerAddress } from '../support/ordinary-customer-address';
import { surfaceDestination } from '../support/surface-routes';
import { settleAcceptanceEntries } from '../support/acceptance-captures';

test.afterEach(async ({}, info) => {
  settleAcceptanceEntries(info);
});

for (const capture of skeletonGeometryRoundCases('customers', 1)) {
  test(`@AUDIT-LAYOUT-SKELETON customers ${capture.id}`, async ({ rolePage, world, businessDate }, info) => {
    const page = await rolePage(capture.role);
    if (capture.route.startsWith('/kunden/')) await addOrdinaryCustomerAddress(world);
    const destination = await surfaceDestination(capture.route, page, world, businessDate);
    await captureSkeletonGeometry(
      { page, world, businessDate, role: capture.role, route: destination.route },
      info,
      'skeleton-geometry',
      capture,
    );
  });
}
