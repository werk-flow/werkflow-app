'use client';

import { useState } from 'react';

import { useBusinessDayRefresh, useDeadlineRefresh } from '@/hooks/use-business-day-refresh';
import { useLiveView } from '@/hooks/use-live-view';
import type { AttentionTask } from '@/lib/attention/types';
import { readInBackground } from '@/lib/data/background-read-client';
import { canAdminister } from '@/lib/org/can-administer';
import type { UserOrg } from '@/lib/org/types';
import type { WeeklyNumbers } from '@/lib/weekly-numbers/format';
import type { OfficeStartRead } from './office-start-sections';

/** The answers that say the caller may not see the figures, unlike a read that failed. */
const REFUSALS = new Set(['not_authenticated', 'not_authorized', 'no_active_org', 'organization_changed']);

/**
 * A callback or follow-up that falls due writes no row, yet counts as overdue from then on. One already listed as
 * overdue counts too: the tasks may be read after its due time and the figures before.
 */
function dueTimes(tasks: readonly AttentionTask[]): number[] {
  return tasks.flatMap((task) => {
    if (task.sourceType === 'client_follow_up') return [Date.parse(task.dueAt)];
    return 'callbackDueAt' in task && task.callbackDueAt !== null ? [Date.parse(task.callbackDueAt)] : [];
  });
}

/**
 * The company's running week, read again when a record behind it changes. Null for everyone but Admin, also once the
 * server refuses a caller whose role this page still shows as Admin. `tasks` are the open tasks the page already
 * reads: their due times move the overdue total.
 */
export function useWeeklyFigures(
  activeOrg: Pick<UserOrg, 'orgId' | 'role'> | null | undefined,
  tasks: readonly AttentionTask[],
): OfficeStartRead<WeeklyNumbers[]> | null {
  const organizationId = activeOrg && canAdminister(activeOrg.role) ? activeOrg.orgId : null;
  const { data, isLoading, isStale, refresh, replace } = useLiveView<{ weeks: WeeklyNumbers[] | null }>({
    tables: [
      'client_follow_ups',
      'client_requests',
      'employee_records',
      // Finishing a job writes its unpublished event and the job in one transaction.
      'jobs',
      'maintenance_due_work',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
      'time_entries',
      'work_artifacts',
      'work_blockers',
      'work_handover_packages',
    ],
    enabled: organizationId !== null,
    resetKey: organizationId,
    read: async ({ signal }) => {
      if (organizationId === null) return { ok: true, data: { weeks: null } };
      const result = await readInBackground('weekly-outcome-numbers', { organizationId }, signal);
      if (result.success) return { ok: true, data: { weeks: result.weeks } };
      return REFUSALS.has(result.error) ? { ok: true, data: { weeks: null } } : { ok: false };
    },
  });
  // A new Berlin day moves what is overdue, and Monday starts the next week.
  useBusinessDayRefresh(refresh, 'afterFirstMinute');
  // The first read counts what was due by then. A browser up to a minute ahead of the server (deadlineTick) opens
  // after a due time that the server had not reached yet.
  const [openedAt] = useState(() => Date.now());
  const upcoming = organizationId === null ? [] : dueTimes(tasks).filter((due) => due > openedAt - 60_000);
  useDeadlineRefresh(upcoming, refresh);
  if (organizationId === null || data?.weeks === null) return null;
  return { data: data?.weeks, isLoading, isStale, replace };
}
