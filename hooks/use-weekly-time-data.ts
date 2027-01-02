'use client';

import { useCallback, useRef, type RefObject } from 'react';
import { readInBackground } from '@/lib/data/background-read-client';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import type { WeeklyTimeDataPoint, WeeklyTimeLabel } from '@/lib/time-tracking/types';
import { DAILY_TARGET_LIVE_TABLES, type DailyTarget } from '@/lib/personnel/targets';
import {
  buildWeeklyTimeData,
  computeWeekLabel,
  getTodayIndex,
  getWeekBounds,
  targetsOfWeek,
} from '@/lib/time-tracking/weekly';
import { breakPolicyKey, type BreakPolicy } from '@/lib/time-tracking/settings';
import { isCorrectionEventFor } from '@/lib/time-tracking/clock-state-events';

export type DayData = WeeklyTimeDataPoint;

type WeekSnapshot = {
  weekData: WeeklyTimeDataPoint[];
  weekTargets: DailyTarget[] | undefined;
  /** The targets read failed: `weekTargets` are the last known, possibly outdated. */
  targetsStale: boolean;
  todayIndex: number;
  weekLabel: WeeklyTimeLabel;
};

/** The week as the surface shows it: the day data under its targets, today's index and the week's label. */
function weekSnapshotOf(
  weekData: WeeklyTimeDataPoint[],
  weekTargets: DailyTarget[] | undefined,
  monday: Date,
  targetsStale = false,
): WeekSnapshot {
  return {
    weekData,
    weekTargets,
    targetsStale,
    todayIndex: getTodayIndex(),
    weekLabel: computeWeekLabel(monday),
  };
}

/** A read's week: its targets become the fallback of later reads only once it commits, never when dropped. */
function committedWeek(
  snapshot: WeekSnapshot,
  scope: string,
  fallbackTargets: RefObject<{ scope: string; targets: DailyTarget[] | undefined }>,
): LiveViewResult<WeekSnapshot> {
  const onCommit = () => {
    fallbackTargets.current = { scope, targets: snapshot.weekTargets };
  };
  return { ok: true, data: snapshot, onCommit };
}

interface UseWeeklyTimeDataOptions {
  organizationId: string;
  userId: string;
  /** The rule with its earlier versions: each day of the week keeps the version that applied to it. */
  breakPolicy: BreakPolicy;
  enabled?: boolean;
  initialWeekData?: WeeklyTimeDataPoint[];
  initialTodayIndex?: number;
  initialWeekLabel?: WeeklyTimeLabel;
  initialWeekTargets?: DailyTarget[] | undefined;
}

/**
 * The rule with its versions, read again when it is saved (join catch-up
 * included): a day after the page's render resolves against the version that
 * applied to it, and the week reads again with it.
 */
function useLiveBreakPolicy(organizationId: string, breakPolicy: BreakPolicy, enabled: boolean) {
  const view = useLiveView<BreakPolicy>({
    tables: ['organization_settings'],
    read: async ({ signal }): Promise<LiveViewResult<BreakPolicy>> => {
      const result = await readInBackground('break-policy', { organizationId }, signal);
      return result.success ? { ok: true, data: result.breakPolicy } : { ok: false, error: result.error };
    },
    initialData: breakPolicy,
    enabled: enabled && Boolean(organizationId),
    resetKey: `${organizationId}:${breakPolicyKey(breakPolicy)}`,
  });
  return { livePolicy: view.data ?? breakPolicy, policyStale: view.isStale, retryPolicy: view.replace };
}

export function useWeeklyTimeData({
  organizationId,
  userId,
  breakPolicy,
  enabled = true,
  initialWeekData,
  initialTodayIndex,
  initialWeekLabel,
  initialWeekTargets,
}: UseWeeklyTimeDataOptions) {
  // A break rule changes the week's totals but leaves the person's targets valid.
  const scope = `${organizationId}:${userId}`;
  const lastKnownTargetsRef = useRef({ scope, targets: initialWeekTargets });

  const { livePolicy, policyStale, retryPolicy } = useLiveBreakPolicy(organizationId, breakPolicy, enabled);

  const view = useLiveView<WeekSnapshot>({
    tables: [
      'time_entries',
      'time_sessions',
      'time_segments',
      // An approved correction changes its days: its approval updates the request.
      // The filter below reads only for the shown person's requests. Time the
      // office moves to the person arrives through their own
      // employment_target_signals row, one of the daily target's tables below.
      'time_correction_requests',
      // Every source of a daily target, approved vacation and sickness and the
      // entry and exit dates included. A saved break rule also reads the week
      // again through the policy view.
      ...DAILY_TARGET_LIVE_TABLES,
    ],
    eventFilter: (event) => isCorrectionEventFor(event, userId ? [userId] : []),
    read: async ({ signal }): Promise<LiveViewResult<WeekSnapshot>> => {
      // Recompute week bounds fresh on every read so we never use stale dates
      const { monday, sunday } = getWeekBounds();

      if (!organizationId || !userId) {
        return { ok: true, data: weekSnapshotOf([], undefined, monday) };
      }

      const [result, targetsResult] = await Promise.all([
        readInBackground(
          'time-entries',
          {
            organizationId,
            from: monday.toISOString(),
            to: sunday.toISOString(),
            userId,
          },
          signal,
        ),
        readInBackground('weekly-targets', { userId }, signal),
      ]);

      if (!result.success) {
        return { ok: false, error: result.error };
      }

      const known = lastKnownTargetsRef.current;
      const fallback = known.scope === scope ? known.targets : initialWeekTargets;
      const nextTargets = targetsResult.success ? targetsResult.targets : targetsOfWeek(fallback, monday);
      const weekData = buildWeeklyTimeData(result.entries || [], monday, livePolicy, nextTargets);
      const snapshot = weekSnapshotOf(weekData, nextTargets, monday, !targetsResult.success);
      return committedWeek(snapshot, scope, lastKnownTargetsRef);
    },
    initialData: initialWeekData
      ? {
          weekData: initialWeekData,
          weekTargets: initialWeekTargets,
          targetsStale: false,
          todayIndex: initialTodayIndex ?? getTodayIndex(),
          weekLabel: initialWeekLabel ?? computeWeekLabel(getWeekBounds().monday),
        }
      : undefined,
    enabled,
    resetKey: `${scope}:${breakPolicyKey(livePolicy)}`,
  });

  const { replace: retryWeek } = view;
  // A person's retry replaces a read in flight, and reads the rule too: a failed rule read leaves
  // the week stale as well.
  const refetch = useCallback(async () => {
    await Promise.all([retryWeek(), retryPolicy()]);
  }, [retryWeek, retryPolicy]);

  return {
    weekData: view.data?.weekData ?? [],
    weekTargets: view.data?.weekTargets,
    // A failed week read refreshed no target either.
    targetsStale: (view.data?.targetsStale ?? false) || view.isStale,
    todayIndex: view.data?.todayIndex ?? getTodayIndex(),
    weekLabel: view.data?.weekLabel ?? computeWeekLabel(getWeekBounds().monday),
    isLoading: view.isLoading,
    /** A refresh failed: the week is last-known. */
    isStale: view.isStale || policyStale,
    error: view.error,
    refetch,
  };
}
