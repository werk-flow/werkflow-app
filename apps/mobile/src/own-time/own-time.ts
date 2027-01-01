import { ownTimeSchema, type OwnTimeRange } from '@werkflow/contracts/own-time';
import { z } from '@werkflow/contracts/zod';
import { activityDays, type RecordedDay } from '@werkflow/domain/activity-days';
import { intervalActionEntry, type RecordedInterval } from '@werkflow/domain/activity-intervals';
import { addLocalDays, formatBerlinLocalDate, getLocalDayStart } from '@werkflow/domain/berlin';
import {
  continuesBreakAtMidnight,
  sortTimeEntries,
  type RecordedTimeEntry,
} from '@werkflow/domain/time-entries';
import type { Answer, createFieldSyncClient } from '@/api/field-sync-client';
import type { Binding } from '@/session/session';

// The one place that knows the answer of `GET /api/field-sync/v1/time`. As every reader of the app it
// drops a field it does not know (store/day-schema.ts). The contract leaves its words open. Here each is
// one of those the shared rules know, and another one fails the read: time read wrong is worse than none.

const { shape } = ownTimeSchema;
const entry = shape.entries.element.shape;
const pendingCorrection = entry.pendingCorrection.unwrap().shape;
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
      // A server from before the field does not say it. The person then reads that the office checks it.
      pendingCorrection: z
        .object({ ...pendingCorrection, awaitsAnswer: pendingCorrection.awaitsAnswer.default(false) })
        .nullable(),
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
    /** The sign-in, organization and employee record of the read that supplied this entry. */
    owner: { binding: Binding; employeeRecordId: string | null };
    /** A boundary that a correction can move, with no known closed day in its source. */
    movable: boolean;
  };
export type CorrectionSource = NonNullable<OwnEntry['correctionSource']>;
export type OwnActivity = RecordedInterval<OwnEntry>;
export type OwnTimeAccount = OwnTimeAnswer['timeAccount'];
/** A person's own days with their activities, as the web's Verlauf shows them, and their Zeitkonto. */
export type OwnTimeView = OwnTimeRange & {
  today: string;
  /** A rejected source cannot open a new form before the next successful read. */
  stale: readonly CorrectionSource[];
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

// The whole source shares its closed periods and pending review, even when a fact moves on its own.
const sourceKey = ({ kind, id }: CorrectionSource): string => JSON.stringify([kind, id]);

const includesSource = (sources: readonly CorrectionSource[], sought: CorrectionSource | null): boolean =>
  !!sought && sources.some((source) => sourceKey(source) === sourceKey(sought));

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
  const sources = new Map<string, typeof sorted>();
  for (const entry of sorted) {
    if (!entry.correctionSource) continue;
    const key = sourceKey(entry.correctionSource);
    const group = sources.get(key);
    if (group) group.push(entry);
    else sources.set(key, [entry]);
  }
  const movable = new Set<(typeof sorted)[number]>();
  for (const facts of sources.values()) {
    if (facts.some((fact) => fact.inClosedPeriod)) continue;
    const first = facts[0];
    const last = facts.at(-1);
    if (!first || !last) continue;
    // A break can share an instant with the clock-in or clock-out. A slice that runs on has no end.
    const end =
      last.entryType === 'clock_out' || last.entryType === 'break_end' ? Date.parse(last.timestamp) : null;
    for (const [index, fact] of facts.entries()) {
      const at = Date.parse(fact.timestamp);
      if (at === rangeStart) continue;
      if (fact.correctionSource?.factId) {
        if (!continuesBreakAtMidnight(facts, index)) movable.add(fact);
      } else if (at === Date.parse(first.timestamp) || at === end) movable.add(fact);
    }
  }
  const owner = { binding, employeeRecordId };
  const own = sorted.map((entry): OwnEntry => ({ ...entry, owner, movable: movable.has(entry) }));
  // What runs today is the server's to say: this phone's clock may be wrong.
  return {
    kind: 'ok',
    value: {
      from,
      to,
      today: formatBerlinLocalDate(confirmedAt),
      stale: [],
      days: activityDays(own, new Date(confirmedAt)),
      jobs,
      account: timeAccount,
      employeeRecordId,
    },
  };
}

const edgesOf = ({ start, end }: OwnActivity): OwnEntry[] => [start, end].filter((edge) => edge !== null);

const stateEntry = (activity: OwnActivity): OwnEntry =>
  intervalActionEntry(activity, (edge) => Boolean(edge.pendingCorrection));

/**
 * Whether the office asks the person about a correction of the activity, checks one, or its closed month
 * allows none; null when none of these holds. `filed` holds corrections the server took after its last read.
 */
export function reviewOf(
  activity: OwnActivity,
  filed: readonly CorrectionSource[] = [],
): 'question' | 'in_review' | 'month_closed' | null {
  if (edgesOf(activity).some((edge) => edge.pendingCorrection?.awaitsAnswer)) return 'question';
  const { pendingCorrection, inClosedPeriod, status, isManual } = stateEntry(activity);
  if (
    pendingCorrection ||
    edgesOf(activity).some(({ correctionSource }) => includesSource(filed, correctionSource))
  )
    return 'in_review';
  const counts = status === 'approved' || (status === 'pending' && isManual);
  return inClosedPeriod && counts ? 'month_closed' : null;
}

/** The recorded times of an activity that a correction can move: its start, its end, both or none. */
export function correctableEdges(
  activity: OwnActivity,
  { employeeRecordId, stale }: OwnTimeView,
): OwnEntry[] {
  const edges = edgesOf(activity);
  if (!employeeRecordId || stateEntry(activity).status !== 'approved') return [];
  if (edges.some((edge) => edge.pendingCorrection)) return [];
  return edges.filter(
    ({ status, movable, correctionSource }) =>
      status === 'approved' && movable && !includesSource(stale, correctionSource),
  );
}

/** What a correction moves: `entry`, an edge of `activity`. */
export type CorrectionTarget = { activity: OwnActivity; edge: 'start' | 'end'; entry: OwnEntry };
/** The `edge` of the activity with `activityId` in `time`; null when a correction can no longer move it. */
export function correctionTarget(
  time: OwnTimeView,
  activityId: string,
  edge: string,
  filed: readonly CorrectionSource[] = [],
): CorrectionTarget | null {
  const activity = time.days.flatMap(({ intervals }) => intervals).find(({ id }) => id === activityId);
  if (!activity || (edge !== 'start' && edge !== 'end')) return null;
  if (reviewOf(activity, filed) === 'in_review') return null;
  const entry = correctableEdges(activity, time).find((correctable) => correctable === activity[edge]);
  return entry ? { activity, edge, entry } : null;
}
