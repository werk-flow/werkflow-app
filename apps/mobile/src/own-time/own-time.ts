import { ownTimeSchema, type OwnTimeRange } from '@werkflow/contracts/own-time';
import { z } from '@werkflow/contracts/zod';
import { activityDays, type RecordedDay } from '@werkflow/domain/activity-days';
import { intervalAnchor, type RecordedInterval } from '@werkflow/domain/activity-intervals';
import { addLocalDays, getLocalDayStart } from '@werkflow/domain/berlin';
import { sortTimeEntries, type RecordedTimeEntry } from '@werkflow/domain/time-entries';
import type { Answer, createFieldSyncClient } from '@/api/field-sync-client';
import type { Binding } from '@/session/session';

// The one place that knows the answer of `GET /api/field-sync/v1/time`. As every reader of the app it
// drops a field it does not know (store/day-schema.ts). The contract leaves its words open. Here each is
// one of those the shared rules know, and another one fails the read: time read wrong is worse than none.

const { shape } = ownTimeSchema;
const entry = shape.entries.element.shape;
const account = shape.timeAccount.shape;
const period = account.periods.element.shape;
const [computed, uncomputed] = period.outcome.options;

const answerSchema = z.object({
  ...shape,
  entries: z.array(
    z.object({
      ...entry,
      entryType: z.enum(['clock_in', 'clock_out', 'break_start', 'break_end']),
      activityKind: z
        .enum(['work', 'travel', 'break', 'standby', 'callout', 'internal_activity'])
        .nullable()
        .transform((kind) => kind ?? undefined),
      status: z.enum(['approved', 'pending', 'rejected', 'pending_delete']),
      pendingCorrection: z.object(entry.pendingCorrection.unwrap().shape).nullable(),
      correctionSource: z.object(entry.correctionSource.unwrap().shape).nullable(),
    }),
  ),
  jobs: z.array(z.object(shape.jobs.element.shape)),
  timeAccount: z.object({
    ...account,
    account: z.object(account.account.unwrap().shape).nullable(),
    periods: z.array(
      z.object({
        ...period,
        state: z.enum(['prepared', 'closed', 'reopened']),
        outcome: z.discriminatedUnion('computed', [z.object(computed.shape), z.object(uncomputed.shape)]),
      }),
    ),
    events: z.array(z.object(account.events.element.shape)),
  }),
});
type OwnTimeAnswer = z.infer<typeof answerSchema>;

export type OwnEntry = RecordedTimeEntry &
  OwnTimeAnswer['entries'][number] & {
    /** Whether it is where its source starts or ends, so a correction can move it: no piece of a day inside one. */
    isSourceEdge: boolean;
  };
export type CorrectionSource = OwnEntry['correctionSource'];
export type OwnActivity = RecordedInterval<OwnEntry>;
export type OwnTimeAccount = OwnTimeAnswer['timeAccount'];
/** A person's own days with their activities, as the web's Verlauf shows them, and their Zeitkonto. */
export type OwnTimeView = OwnTimeRange & {
  days: RecordedDay<OwnEntry>[];
  /** The jobs the activities name. One the person may not read is missing. */
  jobs: OwnTimeAnswer['jobs'];
  account: OwnTimeAccount;
  /** Whose time a correction names. Without it the server takes none. */
  employeeRecordId: string | null;
};

/** The days the web's Verlauf opens with: the last 30 and the next 14 (components/zeiterfassung/entry-history-range.ts). */
export const ownTimeRange = (today: string): OwnTimeRange => ({
  from: addLocalDays(today, -30),
  to: addLocalDays(today, 14),
});

/** Whether both name one source: a segment, a legacy entry, or one fact of an approved correction. */
const isSameSource = (left: CorrectionSource, right: CorrectionSource): boolean =>
  left !== null &&
  right !== null &&
  left.kind === right.kind &&
  left.id === right.id &&
  left.factId === right.factId;

/** The own time of the person of `binding`. */
export async function readOwnTime(
  request: ReturnType<typeof createFieldSyncClient>['request'],
  binding: Binding,
  { from, to }: OwnTimeRange,
): Promise<Answer<OwnTimeView>> {
  const answer = await request(
    binding,
    { path: `/api/field-sync/v1/time?from=${from}&to=${to}` },
    answerSchema,
  );
  if (answer.kind !== 'ok') return answer;
  const { userId, organizationId, confirmedAt, entries, jobs, timeAccount, employeeRecordId } = answer.value;
  // Another person's or organization's time is a fault of the server.
  if (userId !== binding.userId || organizationId !== binding.organizationId) return { kind: 'failed' };
  const sorted = sortTimeEntries(entries.map((recorded) => ({ ...recorded, userId })));
  const rangeStart = getLocalDayStart(new Date(`${from}T12:00:00Z`)).getTime();
  const own = sorted.map((recorded): OwnEntry => {
    const isOfSource = (other: OwnTimeAnswer['entries'][number]) =>
      isSameSource(other.correctionSource, recorded.correctionSource);
    // At the start of the range the server may have cut time that began before it.
    const isSourceEdge =
      Date.parse(recorded.timestamp) !== rangeStart &&
      (sorted.find(isOfSource) === recorded || sorted.findLast(isOfSource) === recorded);
    return { ...recorded, isSourceEdge };
  });
  // What runs today is the server's to say: this phone's clock may be wrong.
  return {
    kind: 'ok',
    value: {
      from,
      to,
      days: activityDays(own, new Date(confirmedAt)),
      jobs,
      account: timeAccount,
      employeeRecordId,
    },
  };
}

const edgesOf = ({ start, end }: OwnActivity): OwnEntry[] => [start, end].filter((edge) => edge !== null);

/** The entry an activity's state is read from, as in the web's Verlauf (components/zeiterfassung/entry-history-activities.tsx). */
function stateEntry(activity: OwnActivity): OwnEntry {
  const edges = edgesOf(activity);
  return (
    edges.find((edge) => edge.pendingCorrection) ??
    edges.find((edge) => edge.status === 'pending' && edge.isManual) ??
    intervalAnchor(activity)
  );
}

/**
 * Whether the office checks a correction of the activity, or its closed month allows none; null when neither
 * holds. `filed` is the source of a correction that the server took after it answered with the activity.
 */
export function reviewOf(
  activity: OwnActivity,
  filed: CorrectionSource = null,
): 'in_review' | 'month_closed' | null {
  const { pendingCorrection, inClosedPeriod, status, isManual } = stateEntry(activity);
  if (pendingCorrection || edgesOf(activity).some((edge) => isSameSource(edge.correctionSource, filed)))
    return 'in_review';
  const counts = status === 'approved' || (status === 'pending' && isManual);
  return inClosedPeriod && counts ? 'month_closed' : null;
}

/** The recorded times of an activity that a correction can move: its start, its end, both or none. */
export function correctableEdges(activity: OwnActivity, { employeeRecordId }: OwnTimeView): OwnEntry[] {
  const edges = edgesOf(activity);
  if (!employeeRecordId || stateEntry(activity).status !== 'approved') return [];
  if (edges.some((edge) => edge.pendingCorrection)) return [];
  return edges.filter(
    (edge) =>
      edge.status === 'approved' &&
      !edge.inClosedPeriod &&
      edge.correctionSource !== null &&
      edge.isSourceEdge,
  );
}

/** What a correction moves: `entry`, an edge of `activity`. */
export type CorrectionTarget = { activity: OwnActivity; edge: 'start' | 'end'; entry: OwnEntry };
/** The `edge` of the activity with `activityId` in `time`; null when a correction can no longer move it. */
export function correctionTarget(
  time: OwnTimeView,
  activityId: string,
  edge: string,
): CorrectionTarget | null {
  const activity = time.days.flatMap(({ intervals }) => intervals).find(({ id }) => id === activityId);
  if (!activity || (edge !== 'start' && edge !== 'end')) return null;
  const entry = correctableEdges(activity, time).find((correctable) => correctable === activity[edge]);
  return entry ? { activity, edge, entry } : null;
}
