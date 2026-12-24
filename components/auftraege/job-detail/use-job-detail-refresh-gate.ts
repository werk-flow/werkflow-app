import { useRef } from 'react';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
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
// organization's inventory signal.
const OFFICE_JOB_DETAIL_TABLES = [
  ...JOB_DETAIL_TABLES,
  'inventory_page_signals',
] as const satisfies readonly RealtimeTable[];

/** Realtime route refresh for the page, with the two refs that hold it back. */
export function useJobDetailRefreshGate(isAdminOrManager: boolean) {
  const isDeletingRef = useRef(false);
  // Suppresses route refreshes while a delete or a URL-changing project move
  // is mid-flight — a refresh landing then would remount a page that is
  // about to navigate away. Dialog suspension itself comes from the shared
  // open-dialog context.
  const suppressRefreshRef = useRef(false);

  useRealtimeRouterRefresh({
    tables: isAdminOrManager ? OFFICE_JOB_DETAIL_TABLES : JOB_DETAIL_TABLES,
    eventFilter: () => !isDeletingRef.current && !suppressRefreshRef.current,
  });

  return { isDeletingRef, suppressRefreshRef };
}
