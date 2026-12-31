'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readInBackground } from '@/lib/data/background-read-client';
import type { UndatedJobs } from '@/lib/calendar/calendar-undated-read';
import type { CalendarJob } from '@/lib/jobs/types';
import { liveUpdatesHeld } from '@/lib/ui/interaction-hold';
import type { JobParkingContext } from '@/lib/parking/types';
import type { PlanningExtrasRead } from './use-calendar-range-data';

type ParkingReadOptions = {
  isScopeActive: () => boolean;
  isAdminOrManager: boolean;
};

/** The jobs without a date: the last list that arrived, and whether the latest read of them failed. */
type ReadQueue = { shown: UndatedJobs | null; failed: boolean };
/** Neither shown nor failed means that the first read still runs. */
export type UndatedQueue = ReadQueue & { retry: () => Promise<unknown> };

/**
 * Parked jobs are not range-scoped; they ride the planning invalidation set
 * through `readPlanningExtras` and keep their own generation guard. The
 * request id ref lets an operation start obsolete a running read. An
 * optimistic edit through `updateParkedJobs` stays unconfirmed until the next
 * read replaces the list (lib/ui/unconfirmed.ts). The jobs without a date come
 * with the same request and keep their own failure.
 */
export function useParkedJobs({
  isScopeActive,
  isAdminOrManager,
  organizationId,
}: ParkingReadOptions & { organizationId: string }) {
  const [undated, setUndated] = useState<ReadQueue>({ shown: null, failed: false });
  const [parked, setParked] = useState<{ jobs: CalendarJob[]; unconfirmed: boolean; loaded: boolean }>({
    jobs: [],
    loaded: false,
    unconfirmed: false,
  });
  const [parkedJobsFailed, setParkedJobsFailed] = useState(false);
  const parkedJobsRequestIdRef = useRef(0);
  // A time-only change can share the latest read, including the first one still in flight.
  // Keep the resolved promise only while both queues are confirmed for this request.
  const queues = useRef<{ id: number; result: Promise<boolean> } | null>(null);
  const readParkedJobs = useCallback(
    async (onlyEvents: boolean, onlyTimeRows = false): Promise<boolean> => {
      if (!isScopeActive() || !isAdminOrManager) return false;
      if (onlyTimeRows && queues.current?.id === parkedJobsRequestIdRef.current) return queues.current.result;
      const requestId = ++parkedJobsRequestIdRef.current;
      const load = async () => {
        const result = await readInBackground('parked-jobs', { organizationId }).catch(() => null);
        if (!isScopeActive() || parkedJobsRequestIdRef.current !== requestId) return false;
        // Nothing moves under a drag or the cursor, no failure notice either: the live view reads once after the hold.
        if (onlyEvents && liveUpdatesHeld()) {
          queues.current = null;
          return true;
        }
        const read = result && 'undated' in result ? result.undated : undefined;
        if (!read || !result?.success) queues.current = null;
        setUndated((current) => ({ shown: read ?? current.shown, failed: !read }));
        if (!result?.success) {
          setParkedJobsFailed(true);
          return false;
        }
        setParkedJobsFailed(false);
        setParked({ jobs: result.jobs, unconfirmed: false, loaded: true });
        return true;
      };
      const result = load();
      queues.current = { id: requestId, result };
      return result;
    },
    [isAdminOrManager, isScopeActive, organizationId],
  );
  const fetchParkedJobs = useCallback(() => readParkedJobs(false), [readParkedJobs]);
  const readPlanningExtras = useCallback<PlanningExtrasRead>(
    async (onlyEvents = false, onlyTimeRows = false) =>
      isAdminOrManager ? readParkedJobs(onlyEvents, onlyTimeRows) : true,
    [isAdminOrManager, readParkedJobs],
  );
  const updateParkedJobs = useCallback((update: (previous: CalendarJob[]) => CalendarJob[]) => {
    queues.current = null;
    setParked((current) => ({ ...current, jobs: update(current.jobs), unconfirmed: true }));
  }, []);
  return {
    undated: isAdminOrManager ? { ...undated, retry: fetchParkedJobs } : undefined,
    parkedJobsFailed,
    parkedJobs: parked.jobs,
    parkedJobsUnconfirmed: parked.unconfirmed,
    updateParkedJobs,
    fetchParkedJobs,
    readPlanningExtras,
    parkedJobsRequestIdRef,
    parkedJobsLoaded: parked.loaded,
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
      const result = await readInBackground('job-parking-contexts', {}).catch(() => null);
      if (!isScopeActive() || parkingContextsRequestIdRef.current !== requestId) return false;
      if (!result?.success) {
        setContextsFailed(true);
        return false;
      }
      if (onlyEvents && liveUpdatesHeld()) return true;
      const next = new Map(result.contexts.map((context) => [context.jobId, context]));
      parkingContextsRef.current = next;
      setContextsFailed(false);
      setParkingContexts(next);
      return true;
    },
    [isAdminOrManager, isScopeActive],
  );
  const fetchParkingContexts = useCallback(() => readParkingContexts(false), [readParkingContexts]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the read sets state only after its awaited response, never synchronously
    void fetchParkingContexts();
  }, [fetchParkingContexts, organizationId]);
  return { contextsFailed, parkingContexts, parkingContextsRef, fetchParkingContexts, readParkingContexts };
}
