import { test } from '../support/fixtures';
import { skeletonGeometryRoundCases } from '../support/skeleton-geometry-cases';
import { captureSkeletonGeometry } from '../support/skeleton-geometry';
import { parseDeliverySeed } from '../support/invoice-delivery-fixtures';
import { issuedInvoiceSeed } from '../support/issued-invoice-fixture';
import { surfaceFixture } from '../support/surface-fixtures';
import { surfaceDestination } from '../support/surface-routes';
import { prepareAccountingMonths } from '../support/accounting-months-fixture';
import { prepareReleaseQueue } from '../support/release-queue-fixture';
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
    // An empty release list is one sentence. Its groups, rows and button need waiting invoices.
    if (capture.route === '/rechnungen/freigabe') await prepareReleaseQueue(world);
    // Without accounts the month list is one sentence too.
    if (capture.route === '/rechnungen/buchhaltung')
      prepareAccountingMonths(world.orgId, world.users.admin.id);
    const page = await rolePage(capture.role);
    const issued = issuedInvoiceSeed(world);
    const destination =
      capture.route === '/rechnungen/[invoiceId]'
        ? {
            route: `/rechnungen/${parseDeliverySeed(await surfaceFixture(world, issued.name, issued.create)).id}`,
          }
        : await surfaceDestination(capture.route, page, world, businessDate);
    await captureSkeletonGeometry(
      { page, world, businessDate, role: capture.role, route: destination.route },
      info,
      'skeleton-geometry',
      capture,
    );
  });
}
