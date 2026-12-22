'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readInBackground } from '@/lib/data/background-read-client';
import type { CalendarJob } from '@/lib/jobs/types';
import { liveUpdatesHeld } from '@/lib/ui/interaction-hold';
import type { JobParkingContext } from '@/lib/parking/types';
import type { PlanningExtrasRead } from './use-calendar-range-data';

type ParkingReadOptions = {
  isScopeActive: () => boolean;
  isAdminOrManager: boolean;
  reportReadFailure: () => void;
};

/**
 * Parked jobs are not range-scoped; they ride the planning invalidation set
 * through `readPlanningExtras` and keep their own generation guard. The
 * request id ref lets an operation start obsolete a running read. An
 * optimistic edit through `updateParkedJobs` stays unconfirmed until the next
 * read replaces the list (lib/ui/unconfirmed.ts).
 */
export function useParkedJobs({ isScopeActive, isAdminOrManager, reportReadFailure }: ParkingReadOptions) {
  const [parked, setParked] = useState<{ jobs: CalendarJob[]; unconfirmed: boolean }>({
    jobs: [],
    unconfirmed: false,
  });
  const [parkedJobsFailed, setParkedJobsFailed] = useState(false);
  const parkedJobsRequestIdRef = useRef(0);
  const parkedJobsLoadedRef = useRef(false);
  const readParkedJobs = useCallback(
    async (onlyEvents: boolean): Promise<boolean> => {
      if (!isScopeActive() || !isAdminOrManager) return false;
      const requestId = ++parkedJobsRequestIdRef.current;
      const result = await readInBackground('parked-jobs', {});
      if (!isScopeActive() || parkedJobsRequestIdRef.current !== requestId) return false;
      if (!result.success) {
        setParkedJobsFailed(true);
        reportReadFailure();
        return false;
      }
      // Nothing moves under a drag or the cursor: the live view reads once after the hold.
      if (onlyEvents && liveUpdatesHeld()) return true;
      setParkedJobsFailed(false);
      setParked({ jobs: result.jobs, unconfirmed: false });
      parkedJobsLoadedRef.current = true;
      return true;
    },
    [reportReadFailure, isAdminOrManager, isScopeActive],
  );
  const fetchParkedJobs = useCallback(() => readParkedJobs(false), [readParkedJobs]);
  const readPlanningExtras = useCallback<PlanningExtrasRead>(
    async (onlyEvents = false) => (isAdminOrManager ? readParkedJobs(onlyEvents) : true),
    [isAdminOrManager, readParkedJobs],
  );
  const updateParkedJobs = useCallback(
    (update: (previous: CalendarJob[]) => CalendarJob[]) =>
      setParked((current) => ({ jobs: update(current.jobs), unconfirmed: true })),
    [],
  );
  return {
    parkedJobsFailed,
    parkedJobs: parked.jobs,
    parkedJobsUnconfirmed: parked.unconfirmed,
    updateParkedJobs,
    fetchParkedJobs,
    readPlanningExtras,
    parkedJobsRequestIdRef,
    parkedJobsLoadedRef,
  };
}

/**
 * P1-12: Parkplatz context (reason/responsible/next review) for managers.
 * The state is null until the first successful load so the panel can
 * distinguish "still loading" from "loaded, no context recorded"; the ref
 * gives event handlers the map of the latest completed read. The calendar's
 * live view of parking blockers reads through `readParkingContexts`: with
 * `onlyEvents`, a result that lands while the user drags or types is not
 * applied, and the live view reads once after the hold.
 */
export function useParkingContexts({
  isScopeActive,
  isAdminOrManager,
  reportReadFailure,
  organizationId,
}: ParkingReadOptions & { organizationId: string }) {
  const [parkingContexts, setParkingContexts] = useState<Map<string, JobParkingContext> | null>(null);
  const [contextsFailed, setContextsFailed] = useState(false);
  const parkingContextsRef = useRef<Map<string, JobParkingContext> | null>(null);
  const parkingContextsRequestIdRef = useRef(0);
  const readParkingContexts = useCallback(
    async (onlyEvents: boolean): Promise<boolean> => {
      const requestId = ++parkingContextsRequestIdRef.current;
      if (!isScopeActive() || !isAdminOrManager) return false;
      const result = await readInBackground('job-parking-contexts', {});
      if (!isScopeActive() || parkingContextsRequestIdRef.current !== requestId) return false;
      if (!result.success) {
        setContextsFailed(true);
        reportReadFailure();
        return false;
      }
      if (onlyEvents && liveUpdatesHeld()) return true;
      const next = new Map(result.contexts.map((context) => [context.jobId, context]));
      parkingContextsRef.current = next;
      setContextsFailed(false);
      setParkingContexts(next);
      return true;
    },
    [isAdminOrManager, reportReadFailure, isScopeActive],
  );
  const fetchParkingContexts = useCallback(() => readParkingContexts(false), [readParkingContexts]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the read sets state only after its awaited response, never synchronously
    void fetchParkingContexts();
  }, [fetchParkingContexts, organizationId]);
  return { contextsFailed, parkingContexts, parkingContextsRef, fetchParkingContexts, readParkingContexts };
}
