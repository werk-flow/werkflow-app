'use client';

import { formatBerlinLocalDate, getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { correctionsReadFrom } from '@/lib/time-corrections/projection';
import { isCorrectionEventFor } from '@/lib/time-tracking/clock-state-events';
import { memberStatusOf, type MemberStatus } from '@/lib/time-tracking/member-day';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { readInBackground, type BackgroundReadFailure } from '@/lib/data/background-read-client';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { breakPolicyKey, type BreakPolicy } from '@/lib/time-tracking/settings';
import type { GetTimeEntriesParams, GetTimeEntriesResult } from '@/lib/time-tracking/types';

type MemberStatusMap = Record<string, MemberStatus>;

const EMPTY_STATUS_MAP: MemberStatusMap = {};

function fetchTimeEntries(
  params: GetTimeEntriesParams,
  signal: AbortSignal,
): Promise<GetTimeEntriesResult | BackgroundReadFailure> {
  return readInBackground('time-entries', params, signal);
}

interface UseMemberStatusOptions {
  organizationId: string;
  memberIds: string[];
  /** The break rule with its earlier versions: a day after clock-out counts by the one at its last entry. */
  breakPolicy: BreakPolicy;
  /** Include the start of one member's shift, also when it began yesterday. */
  includeShiftStart?: boolean;
  /** Enable or disable fetching. Default: true */
  enabled?: boolean;
}

export function useMemberStatus({
  organizationId,
  memberIds,
  breakPolicy,
  includeShiftStart = false,
  enabled = true,
}: UseMemberStatusOptions): {
  statusMap: MemberStatusMap;
  isLoading: boolean;
  /** A refresh failed: the statuses are last-known. `error` stays null when the read threw. */
  isStale: boolean;
  error: string | null;
  /** A person's retry: replaces a read in flight, so a stuck read never holds it up. */
  refetch: () => Promise<void>;
} {
  const userId = includeShiftStart && memberIds.length === 1 ? memberIds[0] : undefined;
  const view = useLiveView<MemberStatusMap>({
    // An approved correction changes the day: its approval updates the request.
    // The filter below reads only for the shown members' requests.
    tables: [
      'time_entries',
      'time_sessions',
      'time_segments',
      'time_correction_requests',
      'organization_settings',
    ],
    eventFilter: (event) => isCorrectionEventFor(event, memberIds),
    read: async ({ signal }): Promise<LiveViewResult<MemberStatusMap>> => {
      if (!organizationId || memberIds.length === 0) {
        return { ok: true, data: EMPTY_STATUS_MAP };
      }

      try {
        const now = new Date();
        const start = getLocalDayStart(now);
        const end = getLocalDayEnd(now);
        const today = { fromMs: start.getTime(), toMs: end.getTime() };
        const from = start.toISOString();

        // Only the detail needs the previous evening for an overnight shift.
        const result = await fetchTimeEntries(
          {
            organizationId,
            ...(userId ? { userId, from: correctionsReadFrom(from) } : { from }),
            to: end.toISOString(),
          },
          signal,
        );

        if (!result.success) {
          return { ok: false, error: result.error };
        }

        const newStatusMap: MemberStatusMap = {};
        const localDate = formatBerlinLocalDate(now);

        for (const memberId of memberIds) {
          const memberEntries = result.entries.filter((e) => e.userId === memberId);

          const dayEntries = userId
            ? memberEntries.filter((entry) => isInEntryWindow(entry, today))
            : memberEntries;
          newStatusMap[memberId] = memberStatusOf(
            dayEntries,
            breakPolicy,
            localDate,
            userId ? memberEntries : null,
          );
        }

        return { ok: true, data: newStatusMap };
      } catch (err) {
        logError('member_status.read_failed', err);
        return { ok: false, error: 'Failed to fetch status' };
      }
    },
    enabled,
    // Membership or break-policy changes must discard the old map and read
    // fresh. The read then uses the current inputs through its closure.
    resetKey: `${organizationId}:${userId ? 'detail' : 'list'}:${[...memberIds].sort().join(',')}:${breakPolicyKey(breakPolicy)}`,
  });

  useBusinessDayRefresh(view.refresh, 'afterFirstMinute');

  return {
    statusMap: view.data ?? EMPTY_STATUS_MAP,
    isLoading: view.isLoading,
    isStale: view.isStale,
    error: view.error,
    refetch: view.replace,
  };
}
