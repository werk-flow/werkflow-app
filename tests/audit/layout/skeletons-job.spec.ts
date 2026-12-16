import { expect } from '@playwright/test';
import { test } from '../support/fixtures';
import { placeholdersBeforeChildSegment } from '../support/held-segment';
import { skeletonGeometryRoundCases } from '../support/skeleton-geometry-cases';
import { captureSkeletonGeometry } from '../support/skeleton-geometry';
import { surfaceDestination } from '../support/surface-routes';
import { settleAcceptanceEntries } from '../support/acceptance-captures';

test.afterEach(async ({}, info) => {
  settleAcceptanceEntries(info);
});

for (const capture of skeletonGeometryRoundCases('job')) {
  test(`@AUDIT-LAYOUT-SKELETON job ${capture.id}`, async ({ rolePage, world, businessDate }, info) => {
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

test("@AUDIT-LAYOUT-SKELETON job a navigation never shows a parent route's skeleton first", async ({
  rolePage,
  world,
  businessDate,
}) => {
  const page = await rolePage('buero');
  const job = await surfaceDestination('/auftraege/[jobNumber]', page, world, businessDate);
  const handover = await surfaceDestination('/auftraege/[jobNumber]/uebergabe', page, world, businessDate);
  for (const { parent, child } of [
    { parent: job.route, child: handover.route },
    { parent: '/auftraege', child: job.route },
  ]) {
    const placeholders = await placeholdersBeforeChildSegment(page, { parent, child });
    expect(Math.max(...placeholders), `placeholders of ${parent} before ${child} arrives`).toBe(0);
    await expect(page, 'the released navigation opens the child').toHaveURL(
      (url) => decodeURIComponent(url.pathname) === child,
    );
  }
});
