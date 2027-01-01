import { createContext, useContext, useEffect } from 'react';
import { useOpenDialogs } from '@/components/kalender/calendar-open-dialogs';
import type { CalendarBoardContext } from '@/lib/calendar/board';
import type { CalendarWindowInput, CalendarWindowResult } from '@/lib/calendar/actions';
import type { CalendarBoardInput, CalendarBoardResult } from '@/lib/calendar/board-actions';
import type { UndatedJobs } from '@/lib/calendar/calendar-undated-read';
import type { CalendarJob } from '@/lib/jobs/types';
import type { JobParkingContext } from '@/lib/parking/types';
import type { REALTIME_DELETION_TABLE, RealtimeTable } from '@/lib/realtime/tables';
import { answerReads } from './background-read-boundaries';

export const CalendarOrganizationContext = createContext('org-a');
export function useOrganization(): { activeOrgId: string } {
  return { activeOrgId: useContext(CalendarOrganizationContext) };
}
export function useUserProfile() {
  return { profile: { id: 'contract-caller' } };
}
export function contractJob(title: string): CalendarJob {
  return {
    id: title,
    title,
    jobNumber: null,
    status: 'nicht_bearbeitet',
    executionState: null,
    priority: 'mittel',
    plannedDate: '2026-09-08',
    plannedTime: null,
    estimatedDurationMinutes: null,
    plannedWorkingMinutes: null,
    location: null,
    clientName: null,
    clientAddress: null,
    projectName: null,
    projectNumber: null,
    assignedUserIds: [],
  };
}
type PendingRead = { input: CalendarWindowInput; resolve: (result: CalendarWindowResult) => void };
type Channel = {
  status?: ((status: string) => void) | undefined;
  system?: ((payload: unknown) => void) | undefined;
  listeners: Array<{ binding: { table: string }; callback: (payload: unknown) => void }>;
};
const reads: PendingRead[] = [];
const channels = new Set<Channel>();
declare global {
  interface Window {
    calendarContract: {
      reads: CalendarWindowInput[];
      windowSignals: Array<AbortSignal | undefined>;
      boardSignals: Array<AbortSignal | undefined>;
      resolveRead: (index: number, label: string, success?: boolean, closureLabel?: string) => void;
      status: (status: string) => void;
      system: (payload: unknown) => void;
      bindings: () => { table: string }[];
      captureLateDelivery: () => () => void;
      /** One row change; `commitTimestamp` names its transaction (default: now). */
      emit: (
        table?: RealtimeTable | typeof REALTIME_DELETION_TABLE,
        row?: Record<string, unknown>,
        commitTimestamp?: string,
        eventType?: 'INSERT' | 'UPDATE',
      ) => void;
      /** Once set, every read answers at once with this plan instead of waiting for `resolveRead`. */
      plan?: { jobs: CalendarJob[]; board: CalendarBoardContext };
      failBoard?: boolean;
      failUndated?: boolean;
      rejectParked: boolean;
      /** While true, each parked-jobs read waits for `resolveParked`. */
      holdParked: boolean;
      /** What a saved planning dialog calls in the calendar. */
      planningSaved?: () => void;
      /** The calendar's own read of the Parkplatz and the jobs without a date. */
      readQueues?: () => Promise<unknown>;
      parkedReads: number;
      resolveParked: (label: string) => void;
      /** While true, each Parkplatz context read waits for `resolveContexts`. */
      holdContexts: boolean;
      contextReads: number;
      resolveContexts: (note: string) => void;
    };
  }
}
const parkedReads: Array<(label: string) => void> = [];
const contextReads: Array<(note: string) => void> = [];
window.calendarContract = {
  reads: [],
  windowSignals: [],
  boardSignals: [],
  rejectParked: false,
  holdParked: false,
  parkedReads: 0,
  resolveParked(label) {
    const resolve = parkedReads.shift();
    if (!resolve) throw new Error('No held parked-jobs read.');
    resolve(label);
  },
  holdContexts: false,
  contextReads: 0,
  resolveContexts(note) {
    const resolve = contextReads.shift();
    if (!resolve) throw new Error('No held Parkplatz context read.');
    resolve(note);
  },
  resolveRead(index, label, success = true, closureLabel) {
    const pending = reads[index];
    if (!pending) throw new Error(`No held calendar read ${index}.`);
    pending.resolve(
      success
        ? {
            success: true,
            entries: [],
            jobs: [contractJob(label)],
            vacation: [],
            sickness: [],
            holidays: {
              holidayRegion: null,
              holidayRegionHistory: [],
              closureDays: closureLabel
                ? [{ id: 'closure', closureDate: '2026-09-08', label: closureLabel }]
                : [],
            },
            changeRequestMap: {},
          }
        : { success: false, error: 'held_failure' },
    );
  },
  status(status) {
    for (const channel of channels) channel.status?.(status);
  },
  system(payload) {
    for (const channel of channels) channel.system?.(payload);
  },
  bindings: () => [...channels].flatMap((channel) => channel.listeners.map((listener) => listener.binding)),
  captureLateDelivery() {
    const channel = [...channels].at(-1);
    if (!channel) throw new Error('Missing channel');
    const callbacks = channel.listeners.filter((listener) => listener.binding.table === '*');
    const system = channel.system;
    return () => {
      system?.({ extension: 'postgres_changes', status: 'ok' });
      for (const listener of callbacks)
        for (const table of ['jobs', 'clients', 'realtime_deletions'])
          listener.callback({
            table,
            eventType: 'INSERT',
            new: {
              id: 'late',
              table_name: 'clients',
              organization_id: 'org-a',
              row_id: '11111111-1111-4111-8111-111111111111',
            },
            old: {},
            commit_timestamp: new Date().toISOString(),
          });
    };
  },
  emit(
    table = 'jobs',
    row = { id: 'changed' },
    commitTimestamp = new Date().toISOString(),
    eventType = 'UPDATE',
  ) {
    for (const channel of channels)
      for (const listener of channel.listeners) {
        if (listener.binding.table === '*' || listener.binding.table === table)
          listener.callback({
            table,
            eventType: table === 'realtime_deletions' ? 'INSERT' : eventType,
            new: { organization_id: 'org-a', ...row },
            old: {},
            commit_timestamp: commitTimestamp,
          });
      }
  },
};
/** Nine jobs without a date for a case named `undated`, otherwise none. */
function undatedContract(): UndatedJobs {
  if (!location.hash.includes(':undated')) return { total: 0, jobs: [] };
  return {
    total: 9,
    jobs: Array.from({ length: 6 }, (_, index) => ({
      id: `80000000-0000-4000-8000-00000000000${index}`,
      title: `Bad sanieren ${index + 1}`,
      customer: 'Testbau',
      location: 'Kassel',
    })),
  };
}
/** The parked-jobs read of the calendar fixture; empty at once unless the spec holds it. */
export function readParkedJobsContract(): Promise<{
  success: true;
  jobs: CalendarJob[];
  undated: UndatedJobs | null;
}> {
  window.calendarContract.parkedReads += 1;
  if (window.calendarContract.rejectParked) return Promise.reject(new Error('Parkplatz'));
  if (window.calendarContract.failUndated)
    return Promise.resolve({ success: true, jobs: [contractJob('Geparkt')], undated: null });
  if (!window.calendarContract.holdParked)
    return Promise.resolve({ success: true, jobs: [], undated: undatedContract() });
  return new Promise((resolve, reject) =>
    parkedReads.push((label) => {
      if (window.calendarContract.rejectParked) reject(new Error('Parkplatz'));
      else resolve({ success: true, jobs: [contractJob(label)], undated: undatedContract() });
    }),
  );
}
/** The Parkplatz context read of the calendar fixture; empty at once unless the spec holds it. */
export function readParkingContextsContract(): Promise<{ success: true; contexts: JobParkingContext[] }> {
  window.calendarContract.contextReads += 1;
  if (!window.calendarContract.holdContexts) return Promise.resolve({ success: true, contexts: [] });
  return new Promise((resolve) =>
    contextReads.push((note) =>
      resolve({
        success: true,
        contexts: [
          {
            jobId: 'job-geparkt',
            blockerId: 'blocker-geparkt',
            version: 1,
            reason: 'material',
            note,
            responsibleEmployeeRecordId: null,
            responsibleName: null,
            nextReviewDate: null,
            updatedAt: '2026-09-08T10:00:00Z',
          },
        ],
      }),
    ),
  );
}
export function fetchCalendarWindow(
  input: CalendarWindowInput,
  signal?: AbortSignal,
): Promise<CalendarWindowResult> {
  window.calendarContract.reads.push(input);
  window.calendarContract.windowSignals.push(signal);
  const { plan } = window.calendarContract;
  if (plan)
    return Promise.resolve({
      success: true,
      entries: [],
      jobs: plan.jobs,
      vacation: [],
      sickness: [],
      holidays: { holidayRegion: null, holidayRegionHistory: [], closureDays: [] },
      changeRequestMap: {},
    });
  return new Promise((resolve) => reads.push({ input, resolve }));
}
// Count board reads separately so a window-only refresh is observable.
export async function getCalendarBoard(
  _input: CalendarBoardInput,
  signal?: AbortSignal,
): Promise<CalendarBoardResult> {
  window.calendarContract.boardSignals.push(signal);
  if (window.calendarContract.failBoard) return { success: false, error: 'load_failed' };
  const { plan } = window.calendarContract;
  if (plan) return { success: true, ...plan.board };
  return { success: true, rows: [], days: [], dispatch: [], materialDemandJobIds: [], rowlessAssignees: [] };
}
export async function getChangeRequestsForEntries(): Promise<{ success: true; requests: [] }> {
  return { success: true, requests: [] };
}
export function createSupabaseBrowserClient() {
  return {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'contract-token' } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    realtime: { setAuth() {}, disconnect() {} },
    getChannels: () => [...channels],
    channel() {
      const channel: Channel = { listeners: [] };
      channels.add(channel);
      const adapter = {
        on(kind: string, filter: { table: string }, callback: (payload: unknown) => void) {
          if (kind === 'system') channel.system = callback;
          else channel.listeners.push({ binding: filter, callback });
          return adapter;
        },
        subscribe(callback: (status: string) => void) {
          channel.status = callback;
          return adapter;
        },
        async unsubscribe() {
          channels.delete(channel);
          channel.status?.('CLOSED');
          return 'ok';
        },
      };
      return adapter;
    },
  };
}

export function CalendarDialogs({
  data,
}: {
  data: { handleSilentRefresh: () => void; fetchParkedJobs: () => Promise<unknown> };
}) {
  useEffect(() => {
    window.calendarContract.planningSaved = data.handleSilentRefresh;
    window.calendarContract.readQueues = data.fetchParkedJobs;
  }, [data]);
  return <output aria-label="Offener Termin">{useOpenDialogs().openCard?.job.title}</output>;
}
export function CalendarEntryDialog() {
  return null;
}
export function ManualEntryDialog() {
  return null;
}
export async function saveCalendarPreferences() {}

answerReads({
  'parked-jobs': () => readParkedJobsContract(),
  'job-parking-contexts': () => readParkingContextsContract(),
});
