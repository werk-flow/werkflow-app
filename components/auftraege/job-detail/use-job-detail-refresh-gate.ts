import { useRef } from 'react';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { Job } from '@/lib/jobs/types';
import { isEventForRow, type RealtimeChangeEvent } from '@/lib/realtime/events';
import type { RealtimeTable } from '@/lib/realtime/tables';

const JOB_DETAIL_TABLES = [
  'billing_review_signals',
  'work_artifacts',
  'jobs',
  'projects',
  'job_assignments',
  'job_instruction_items',
  // The office sees a worker fulfil evidence without a reload.
  'job_instruction_item_evidence_fulfillments',
  'work_handover_packages',
  'job_material_lines',
  'inventory_stock_levels',
  'inventory_movements',
  'inventory_items',
  'inventory_locations',
] as const satisfies readonly RealtimeTable[];

// The office's waiting baskets: a basket received, taken over or discarded in another session moves the
// organization's inventory signal. The office alone may select customers, sites and contacts.
const OFFICE_JOB_DETAIL_TABLES = [
  ...JOB_DETAIL_TABLES,
  // Both the job lead and the parent project's lead use profile names with a personnel fallback.
  'profile_signals',
  'employee_records',
  'inventory_page_signals',
  'clients',
  'client_sites',
  'client_contacts',
] as const satisfies readonly RealtimeTable[];

/** The rows the page shows beside the job; `clientId` is the project's customer for a job in a project. */
type ShownRelations = Pick<Job, 'clientId' | 'siteId' | 'contactId'>;

/** Whether a change can show on the page: another job's customer, site or contact cannot. */
function isShownOnJob(event: RealtimeChangeEvent, job: ShownRelations): boolean {
  const relations: Partial<Record<RealtimeTable, string | null>> = {
    clients: job.clientId,
    client_sites: job.siteId,
    client_contacts: job.contactId,
  };
  const shownId = relations[event.table];
  return shownId === undefined || (shownId !== null && isEventForRow(event, shownId));
}

/**
 * Realtime route refresh for the page. A component of its own: its running refresh, like every navigation,
 * renders this and not the page.
 */
export function JobDetailRefreshGate({
  job,
  isAdminOrManager,
  isDeletingRef,
  suppressRefreshRef,
}: {
  job: ShownRelations;
  isAdminOrManager: boolean;
} & ReturnType<typeof useJobDetailRefreshHolds>) {
  useRealtimeRouterRefresh({
    tables: isAdminOrManager ? OFFICE_JOB_DETAIL_TABLES : JOB_DETAIL_TABLES,
    eventFilter: (event) => !isDeletingRef.current && !suppressRefreshRef.current && isShownOnJob(event, job),
  });
  return null;
}

/** The two refs that hold the page's refresh back. */
export function useJobDetailRefreshHolds() {
  const isDeletingRef = useRef(false);
  // Suppresses route refreshes while a delete or a URL-changing project move
  // is mid-flight — a refresh landing then would remount a page that is
  // about to navigate away. Dialog suspension itself comes from the shared
  // open-dialog context.
  const suppressRefreshRef = useRef(false);
  return { isDeletingRef, suppressRefreshRef };
}
