import type { TestInfo } from '@playwright/test';
import type { CaptureSpec } from './acceptance-rounds';
import { prepareAccountingMonths, prepareOpenAccountingMonth } from './accounting-months-fixture';
import { parseDeliverySeed } from './invoice-delivery-fixtures';
import { incomingRecordHref } from '../../../lib/incoming-invoices/list';
import { assignedIncomingRecord } from './assigned-incoming-record';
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
  let route: string;
  if (capture.route === '/rechnungen/[invoiceId]') {
    const issued = issuedInvoiceSeed(world);
    route = `/rechnungen/${parseDeliverySeed(await surfaceFixture(world, issued.name, issued.create)).id}`;
  } else if (capture.route === '/rechnungen/eingang/[supplierInvoiceId]') {
    const record = await assignedIncomingRecord(world, world.orgId, world.users.admin.id);
    route = incomingRecordHref(record.supplier_invoice_id);
  } else if (capture.route === '/rechnungen/buchhaltung/[monat]') {
    route = await surfaceFixture(world, 'accounting.openMonth', async () =>
      prepareOpenAccountingMonth(world.orgId, world.users.admin.id),
    );
  } else {
    route = (await surfaceDestination(capture.route, page, world, businessDate)).route;
  }
  await captureSkeletonGeometry(
    { page, world, businessDate, role: capture.role, route },
    info,
    'skeleton-geometry',
    capture,
  );
}
