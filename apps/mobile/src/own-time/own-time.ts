import { ownTimeSchema, type OwnTimeRange } from '@werkflow/contracts/own-time';
import { z } from '@werkflow/contracts/zod';
import { activityDays, type RecordedDay } from '@werkflow/domain/activity-days';
import { intervalAnchor, type RecordedInterval } from '@werkflow/domain/activity-intervals';
import { addLocalDays } from '@werkflow/domain/berlin';
import type { RecordedTimeEntry } from '@werkflow/domain/time-entries';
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

type OwnEntry = RecordedTimeEntry & OwnTimeAnswer['entries'][number];
export type OwnActivity = RecordedInterval<OwnEntry>;
export type OwnTimeAccount = OwnTimeAnswer['timeAccount'];
/** A person's own days with their activities, as the web's Verlauf shows them, and their Zeitkonto. */
export type OwnTimeView = OwnTimeRange & { days: RecordedDay<OwnEntry>[]; account: OwnTimeAccount };

/** The days the web's Verlauf opens with: the last 30 and the next 14 (components/zeiterfassung/entry-history-range.ts). */
export const ownTimeRange = (today: string): OwnTimeRange => ({
  from: addLocalDays(today, -30),
  to: addLocalDays(today, 14),
});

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
  const { userId, organizationId, confirmedAt, entries, timeAccount } = answer.value;
  // Another person's or organization's time is a fault of the server.
  if (userId !== binding.userId || organizationId !== binding.organizationId) return { kind: 'failed' };
  const own = entries.map((recorded): OwnEntry => ({ ...recorded, userId }));
  // What runs today is the server's to say: this phone's clock may be wrong.
  return {
    kind: 'ok',
    value: { from, to, days: activityDays(own, new Date(confirmedAt)), account: timeAccount },
  };
}

/** The entry an activity's state is read from, as in the web's Verlauf (components/zeiterfassung/entry-history-activities.tsx). */
function stateEntry(activity: OwnActivity): OwnEntry {
  const edges = [activity.start, activity.end].filter((edge) => edge !== null);
  return (
    edges.find((edge) => edge.pendingCorrection) ??
    edges.find((edge) => edge.status === 'pending' && edge.isManual) ??
    intervalAnchor(activity)
  );
}

/** Whether the office checks a correction of the activity, or its closed month allows none; null when neither holds. */
export function reviewOf(activity: OwnActivity): 'in_review' | 'month_closed' | null {
  const { pendingCorrection, inClosedPeriod, status, isManual } = stateEntry(activity);
  if (pendingCorrection) return 'in_review';
  const counts = status === 'approved' || (status === 'pending' && isManual);
  return inClosedPeriod && counts ? 'month_closed' : null;
}
