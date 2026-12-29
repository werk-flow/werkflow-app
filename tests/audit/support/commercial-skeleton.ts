import type { TestInfo } from '@playwright/test';
import type { CaptureSpec } from './acceptance-rounds';
import { prepareAccountingMonths } from './accounting-months-fixture';
import { parseDeliverySeed } from './invoice-delivery-fixtures';
import { issuedInvoiceSeed } from './issued-invoice-fixture';
import { prepareReleaseQueue } from './release-queue-fixture';
import { captureSkeletonGeometry } from './skeleton-geometry';
import { surfaceFixture, type SurfaceContext } from './surface-fixtures';
import { surfaceDestination } from './surface-routes';

/** Every commercial round captures through here: a new or removed page moves the others between rounds. */
export async function captureCommercialSkeleton(
  { page, world, businessDate }: Pick<SurfaceContext, 'page' | 'world' | 'businessDate'>,
  info: TestInfo,
  capture: CaptureSpec,
): Promise<void> {
  // An empty release list is one sentence. Its groups, rows and button need waiting invoices.
  if (capture.route === '/rechnungen/freigabe') await prepareReleaseQueue(world);
  // Without accounts the month list is one sentence too.
  if (capture.route === '/rechnungen/buchhaltung') prepareAccountingMonths(world.orgId, world.users.admin.id);
  const issued = issuedInvoiceSeed(world);
  const { route } =
    capture.route === '/rechnungen/[invoiceId]'
      ? {
          route: `/rechnungen/${parseDeliverySeed(await surfaceFixture(world, issued.name, issued.create)).id}`,
        }
      : await surfaceDestination(capture.route, page, world, businessDate);
  await captureSkeletonGeometry(
    { page, world, businessDate, role: capture.role, route },
    info,
    'skeleton-geometry',
    capture,
  );
}
