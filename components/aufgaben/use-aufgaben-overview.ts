'use client';

import { useBanner } from '@/components/ui/banner';
import { useAttentionCountsFromOverview } from '@/components/realtime/attention-count-provider';
import { markAllAttentionNotificationsRead, markAttentionNotificationRead } from '@/lib/attention/actions';
import type { ActionResult } from '@/lib/action-result';
import type { AttentionNotification, AttentionOverview } from '@/lib/attention/types';
import { readInBackground } from '@/lib/data/background-read-client';
import { useBusinessDayRefresh, useDeadlineRefresh } from '@/hooks/use-business-day-refresh';
import { taskDeadlines } from '@/lib/attention/task-sections';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { useRefusedPhoneSettlement } from './use-refused-phone-settlement';

const MARK_READ_ERROR = 'Die Benachrichtigung konnte nicht als gelesen markiert werden.';
const MARK_ALL_READ_ERROR = 'Die Benachrichtigungen konnten nicht als gelesen markiert werden.';
// Busy id for „Alle als gelesen markieren“; source ids are UUIDs, so no clash.
export const ALL_NOTIFICATIONS_ID = '__all__';

function notificationKey(notification: AttentionNotification): string {
  return `${notification.sourceType}:${notification.sourceId}`;
}

// Every table whose change can move an attention item or its read state.
const AUFGABEN_OVERVIEW_TABLES = [
  'time_entries',
  'entry_change_requests',
  // A rejected correction or a question back to its author changes only this row.
  'time_correction_requests',
  'vacation_requests',
  'sickness_reports',
  'employee_capabilities',
  'organization_capabilities',
  'client_requests',
  'client_follow_ups',
  // A field worker's access proposal appears, is replaced or is decided.
  'site_access_proposals',
  'organization_join_requests',
  'account_deletion_requests',
  // The server refused phone work, a later send got through or a colleague settled it.
  'field_sync_refusals',
  // An owner who leaves or loses the role hands their overdue callbacks and
  // follow-ups to every manager.
  'organization_members',
  // A replanned visit or a changed team resolves an „Einsatz umplanen“ task.
  'planning_occurrences',
  'planning_occurrence_assignments',
  // An exit date moves a person's later visits into „Einsatz umplanen“.
  'employee_records',
  'planning_dispatches',
  'planning_dispatch_recipients',
  'planning_dispatch_acknowledgements',
  'work_blockers',
  'work_artifacts',
  'jobs',
  'projects',
  'work_handover_packages',
  // A field worker's teilweise or nicht möglich puts „Besuch prüfen“ into Aufgaben.
  'job_visit_reports',
  // A visit job, an exception, a completion or a plan revision moves due maintenance;
  // a renamed Anlage or Einsatzort renames its task.
  'maintenance_plans',
  'maintenance_due_work',
  'organization_settings',
  'installed_equipment',
  'client_sites',
  'attention_read_states',
  'organization_responsibility_configurations',
  'organization_responsibility_assignments',
  'organization_responsibility_delegations',
  // WerkFlow KI's proposals for the organization's memory: queuing or deciding one touches its document.
  'ai_memories',
] as const;

/** Clears the dot of one notification, or of every one when `sourceId` is null. */
function withNotificationsRead(previous: AttentionOverview | undefined, sourceId: string | null) {
  return (
    previous && {
      ...previous,
      notifications: previous.notifications.map((notification) =>
        sourceId === null || notification.sourceId === sourceId
          ? { ...notification, unread: false }
          : notification,
      ),
    }
  );
}

/** Brings back only the dots one failed mark-as-read cleared. */
function withClearedNotificationsRestored(
  previous: AttentionOverview | undefined,
  clearedKeys: ReadonlySet<string>,
) {
  return (
    previous && {
      ...previous,
      notifications: previous.notifications.map((notification) =>
        clearedKeys.has(notificationKey(notification)) ? { ...notification, unread: true } : notification,
      ),
    }
  );
}

/** The live attention overview that Aufgaben and the office start show. */
export function useLiveAttentionOverview() {
  // Keep last-known data on transient failures; only a failed initial
  // load shows the visible failure state.
  const view = useLiveView<AttentionOverview>({
    tables: AUFGABEN_OVERVIEW_TABLES,
    // Reads over GET, so a mark-as-read never waits behind the overview read.
    read: async ({ signal }): Promise<LiveViewResult<AttentionOverview>> => {
      const result = await readInBackground('attention-overview', {}, signal);
      return result.success ? { ok: true, data: result.overview } : { ok: false };
    },
  });
  // A new Berlin day moves jobs past their last visit and due maintenance into Aufgaben.
  useBusinessDayRefresh(view.refresh, 'afterFirstMinute');
  // A promised callback that passes moves its request into „Rückruf überfällig“; an expired
  // WerkFlow KI approval leaves.
  useDeadlineRefresh(taskDeadlines(view.data?.tasks ?? []), view.refresh);
  return view;
}

/** The live attention overview with its optimistic steps: mark as read, and settle refused phone work. */
export function useAufgabenOverview() {
  const { showBanner } = useBanner();
  const busy = useBusyIds();
  const view = useLiveAttentionOverview();
  const { overview, settlement } = useRefusedPhoneSettlement(view.data ?? null, view);
  // The badges count this overview while the page is open: one derivation
  // per event instead of two, and a mark-as-read moves them with the dot. The
  // office start leaves the badges their own reads: a page left right after
  // its load would otherwise hand the next page the badges' queued catch-up.
  useAttentionCountsFromOverview(overview);
  const refetch = view.refresh;
  const isMarkingAllRead = busy.isBusy(ALL_NOTIFICATIONS_ID);

  // Mark-as-read is a micro-toggle: the dot disappears at once (optimistic
  // echo on the live view), the failure brings back the cleared dots and shows
  // an error banner, and the follow-up read reconciles with the server.
  const markRead = async (
    sourceId: string | null,
    action: () => Promise<ActionResult>,
    errorMessage: string,
  ) => {
    const busyId = sourceId ?? ALL_NOTIFICATIONS_ID;
    if (busy.isBusy(busyId)) return;
    // Only the dots this action cleared come back on failure; restoring a whole
    // snapshot would also undo concurrent marks and newer live data.
    const clearedKeys = new Set(
      (view.data?.notifications ?? [])
        .filter(
          (notification) => notification.unread && (sourceId === null || notification.sourceId === sourceId),
        )
        .map(notificationKey),
    );
    view.invalidate();
    view.setData((previous) => withNotificationsRead(previous, sourceId));
    await busy.run(busyId, async () => {
      let succeeded = false;
      try {
        succeeded = (await action()).success;
      } catch {
        succeeded = false;
      }
      if (!succeeded) {
        view.setData((previous) => withClearedNotificationsRestored(previous, clearedKeys));
        showBanner({ variant: 'error', message: errorMessage });
        await refetch();
        return;
      }
      await refetch();
    });
  };

  const handleMarkRead = (notification: AttentionNotification) =>
    markRead(
      notification.sourceId,
      () =>
        markAttentionNotificationRead({
          sourceType: notification.sourceType,
          sourceId: notification.sourceId,
          stateVersion: notification.stateVersion,
        }),
      MARK_READ_ERROR,
    );

  const handleMarkAllRead = () => markRead(null, markAllAttentionNotificationsRead, MARK_ALL_READ_ERROR);

  return {
    view,
    overview,
    settlement,
    busy,
    isMarkingAllRead,
    handleMarkRead,
    handleMarkAllRead,
  };
}
