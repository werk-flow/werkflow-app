import {
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  TIME_CORRECTION_REQUEST_KIND,
} from '@werkflow/contracts/operations';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { ownTimeRangeSchema, ownTimeSchema, type OwnTime } from '@werkflow/contracts/own-time';
import { z } from '@werkflow/contracts/zod';
import { addLocalDays, getBusinessTodayIso, resolveBerlinWallTime } from '@werkflow/domain/berlin';

// The own time of a made-up person: one entry in each state a screen of the phone tells apart, on days
// counted from today, and a Zeitkonto with a closed, a prepared and a not calculated month. A correction
// the person files is open from then on.

export const OWN_TIME_PATH = '/api/field-sync/v1/time';

type Entry = OwnTime['entries'][number];

const instant = (day: string, time: string): string => {
  const resolved = resolveBerlinWallTime(`${day}T${time}`);
  if (!resolved) throw new Error(`Berlin has no ${time} on ${day}.`);
  return resolved.instant.toISOString();
};

/** The entries of one activity of `day`, whose `times` are its start and its end, if it has one. */
function activity(
  day: string,
  times: readonly [string, string?],
  more: Partial<Entry> = {},
  kind: 'break' | 'work' = 'work',
): Entry[] {
  const types = kind === 'break' ? ['break_start', 'break_end'] : ['clock_in', 'clock_out'];
  return times.flatMap((time, index) => {
    const segment = `${day}-${times[0]}`;
    return time
      ? {
          id: `${segment}-${index}`,
          entryType: types[index] ?? 'clock_out',
          activityKind: kind,
          timestamp: instant(day, time),
          jobId: null,
          status: 'approved',
          isManual: false,
          pendingCorrection: null,
          inClosedPeriod: false,
          correctionSource: { kind: 'canonical_segment', id: segment, version: '1' },
          ...more,
        }
      : [];
  });
}

const originalDeparture = '07:00';
const entriesOf = (today: string, jobs: readonly string[], departure: string): Entry[] => {
  const [first = null, second = null] = jobs;
  const day = (back: number): string => addLocalDays(today, -back);
  const lastOfClosedMonth = month(today, 1).endDate;
  return [
    ...activity(lastOfClosedMonth < day(3) ? lastOfClosedMonth : day(4), ['07:30', '15:45'], {
      inClosedPeriod: true,
    }),
    ...activity(day(3), ['07:05']),
    ...activity(day(2), ['08:00', '12:00'], { status: 'pending', isManual: true }),
    ...activity(day(2), ['13:00', '14:00'], { status: 'rejected', isManual: true }),
    ...activity(day(2), ['14:30', '16:00'], {
      pendingCorrection: {
        requestId: 'd0000000-0000-4000-8000-000000000002',
        kind: 'edit',
        awaitsAnswer: true,
      },
    }),
    ...activity(day(1), [departure, '07:24'], { activityKind: 'travel' }),
    ...activity(day(1), ['07:24', '11:45'], { jobId: first }),
    ...activity(day(1), ['11:45', '12:15'], {}, 'break'),
    ...activity(day(1), ['12:15', '16:05'], {
      jobId: second,
      pendingCorrection: {
        requestId: 'd0000000-0000-4000-8000-000000000001',
        kind: 'edit',
        awaitsAnswer: false,
      },
    }),
  ].sort((left, right) => left.timestamp.localeCompare(right.timestamp));
};

/** The last day of the month that lies `back` months before the one of `today`, and its first. */
function month(today: string, back: number): { startDate: string; endDate: string } {
  let startDate = `${today.slice(0, 7)}-01`;
  let endDate = startDate;
  for (let step = 0; step < back; step += 1) {
    endDate = addLocalDays(startDate, -1);
    startDate = `${endDate.slice(0, 7)}-01`;
  }
  return { startDate, endDate };
}

const accountOf = (today: string): OwnTime['timeAccount'] => ({
  account: { currentBalanceMinutes: 750, openedOn: month(today, 2).startDate },
  periods: [
    {
      id: 'last',
      ...month(today, 1),
      state: 'closed',
      outcome: {
        computed: true,
        targetMinutes: 9600,
        creditedMinutes: 9855,
        periodDeltaMinutes: 255,
        closingBalanceMinutes: 750,
      },
    },
    {
      id: 'reopened',
      ...month(today, 2),
      state: 'reopened',
      outcome: {
        computed: true,
        targetMinutes: 10560,
        creditedMinutes: 10515,
        periodDeltaMinutes: -45,
        closingBalanceMinutes: 495,
      },
    },
    {
      id: 'uncalculated',
      ...month(today, 3),
      state: 'prepared',
      outcome: { computed: false, causes: ['missing_policy', 'missing_opening_balance'] },
    },
  ],
  hasMorePeriods: false,
  events: [
    {
      id: 'payout',
      kind: 'payout',
      effectiveDate: month(today, 1).startDate,
      minutes: -300,
      reason: 'Auszahlung von Überstunden',
    },
  ],
  hasMoreEvents: false,
});
const NOTHING: OwnTime['timeAccount'] = {
  account: null,
  periods: [],
  hasMorePeriods: false,
  events: [],
  hasMoreEvents: false,
};

const EMPLOYEE_RECORD = 'e1000000-0000-4000-8000-000000000001';
const correctionSchema = fieldSyncEnvelopeSchema.extend({
  kind: z.literal(TIME_CORRECTION_REQUEST_KIND),
  payload: z.object({
    kind: z.literal('edit'),
    subjectEmployeeRecordId: z.literal(EMPLOYEE_RECORD),
    source: z.object({ id: z.string() }),
  }),
});

/** The corrections of one session of the stand-in server. The rules are the server's in short. */
export function createStandInCorrections() {
  let departure = originalDeparture;
  /** What each operation filed: the source it names, and all it says. */
  const filed = new Map<string, { source: string; content: string }>();

  function verdictOf(
    { operationId, payload }: z.infer<typeof correctionSchema>,
    content: string,
    refuses: boolean,
  ): FieldSyncVerdict {
    const before = filed.get(operationId);
    if (before?.content === content) return { outcome: 'replayed', code: 'replayed' };
    if (before) return { outcome: 'rejected', code: 'idempotency_conflict' };
    if (refuses) return { outcome: 'rejected', code: 'closed_period' };
    const source = payload.source.id;
    if (
      (departure !== originalDeparture && source.endsWith(`-${originalDeparture}`)) ||
      [...filed.values()].some((other) => other.source === source)
    )
      return { outcome: 'conflict', code: 'version_conflict' };
    filed.set(operationId, { source, content });
    return { outcome: 'accepted', code: 'accepted' };
  }

  return {
    /** The answer to a correction; null for a batch of anything else. */
    take(body: unknown, refuses: boolean) {
      const [operation] = fieldSyncBatchSchema.parse(body).operations;
      const correction = correctionSchema.safeParse(operation).data;
      if (!correction) return null;
      const { operationId } = correction;
      const content = JSON.stringify(fieldSyncEnvelopeSchema.parse(operation).payload);
      return { results: [{ operationId, ...verdictOf(correction, content, refuses) }] };
    },
    changeTravel() {
      departure = '07:10';
    },
    /** The latest entries with the corrections that wait for the office. */
    entries: (today: string, jobs: readonly string[]): Entry[] =>
      entriesOf(today, jobs, departure).map((entry) => {
        const [requestId] = [...filed].find(([, { source }]) => source === entry.correctionSource?.id) ?? [];
        return requestId
          ? { ...entry, pendingCorrection: { requestId, kind: 'edit', awaitsAnswer: false } }
          : entry;
      }),
  };
}

/** The answer to `query`; `jobs` are the person's own, or null for somebody without any recorded time. */
export function standInOwnTime(
  person: Pick<OwnTime, 'userId' | 'organizationId'>,
  query: URLSearchParams,
  jobs: OwnTime['jobs'] | null,
  corrections: Pick<ReturnType<typeof createStandInCorrections>, 'entries'>,
): OwnTime {
  const today = getBusinessTodayIso();
  // A changed contract stops the stand-in here, not a flow later.
  return ownTimeSchema.parse({
    version: '1',
    confirmedAt: new Date().toISOString(),
    ...person,
    ...ownTimeRangeSchema.parse(Object.fromEntries(query)),
    employeeRecordId: jobs && EMPLOYEE_RECORD,
    entries: jobs
      ? corrections.entries(
          today,
          jobs.map(({ id }) => id),
        )
      : [],
    jobs: jobs ?? [],
    timeAccount: jobs ? accountOf(today) : NOTHING,
  });
}
