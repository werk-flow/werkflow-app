import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import { z } from '@werkflow/contracts/zod';
import type { createClock } from '@/clock/clock';
import { DECISION_SINCE, READY_DECISIONS } from '@/customer-decisions/delivery-store';
import type { WorkKind } from '@/outbox/unsent-work';
import { canSendReport } from '@/reports/report-send';
import type { Owner } from '@/store/day-store';
import type { Database } from '@/store/device-store';

export type RetainedTaps = ReturnType<typeof createClock>['retainedTaps'];

/** The kinds of work that go before a report. */
const BEFORE = ['time', 'reports', 'photos', 'decisions', 'material'] as const satisfies readonly WorkKind[];
/** What the report waits for. A `stopped` part goes no further without its person. */
export type Ahead = { what: (typeof BEFORE)[number]; stopped: boolean };
const aheadSchema = z.array(z.object({ what: z.enum(BEFORE), unsent: z.number(), stopped: z.number() }));
/**
 * What goes before the report of a job (?3), by the place the phone keeps that kind of work in. All time
 * counts, because the time events are one chain. A draft of an Arbeitsnachweis and its photos do not: it
 * goes only once its person saves it, and the server takes one after the job is done too.
 */
const PLACES: Record<Exclude<WorkKind, 'outcomes'>, { from: string; stopped: string }> = {
  time: { from: 'time_events WHERE TRUE', stopped: 'FALSE' },
  reports: { from: "reports WHERE lower(job_id) = ?3 AND state <> 'draft'", stopped: "state = 'stopped'" },
  photos: {
    from: `photos WHERE lower(job_id) = ?3 AND state <> 'registered' AND NOT EXISTS
      (SELECT 1 FROM reports WHERE reports.report_id = photos.report_id AND reports.state = 'draft')`,
    stopped: "state = 'stopped'",
  },
  decisions: {
    from: 'customer_decisions WHERE lower(job_id) = ?3',
    stopped: `lost_at IS NOT NULL OR (progress NOT IN ('local', 'draft_sealed') AND NOT (${READY_DECISIONS}))`,
  },
  material: {
    from: "material_bookings WHERE lower(json_extract(booking, '$.jobId')) = ?3 AND state <> 'recorded'",
    stopped: "state = 'refused'",
  },
};
const AHEAD = Object.entries(PLACES)
  .map(
    ([what, { from, stopped }]) =>
      `SELECT '${what}' AS what, count(*) AS unsent, count(*) FILTER (WHERE ${stopped}) AS stopped
       FROM ${from} AND user_id = ?1 AND organization_id = ?2`,
  )
  .join(' UNION ALL ');

const reportsSchema = z.array(z.object({ since: z.string(), form: z.string() }));

export async function readAhead(
  database: Database,
  { userId, organizationId }: Owner,
  jobId: string,
  retainedTaps?: RetainedTaps,
): Promise<Ahead[]> {
  const values = [userId, organizationId, jobId.toLowerCase()];
  const ahead = aheadSchema
    .parse(await database.all(AHEAD, values))
    .filter(({ unsent }) => unsent > 0)
    .map(({ what, stopped }) => ({ what, stopped: stopped > 0 }));
  const reports = ahead.find((item) => item.what === 'reports');
  if (reports && !reports.stopped) {
    const rows = reportsSchema.parse(
      await database.all(
        `SELECT since,form FROM ${PLACES.reports.from} AND user_id=?1 AND organization_id=?2`,
        values,
      ),
    );
    reports.stopped = rows.some((row) => !canSendReport(row));
  }
  const decisions = ahead.find((item) => item.what === 'decisions');
  if (decisions && !decisions.stopped) {
    const oldest = z
      .object({ since: z.string() })
      .parse(
        await database.first(
          `SELECT min(${DECISION_SINCE}) AS since FROM ${PLACES.decisions.from} AND user_id=?1 AND organization_id=?2`,
          values,
        ),
      );
    decisions.stopped = isPastUnsentLimit({ updatedAt: oldest.since });
  }
  // A tap SQLite did not take needs its person, even when earlier time is already in the outbox.
  if (
    retainedTaps?.().some(({ owner }) => owner.userId === userId && owner.organizationId === organizationId)
  ) {
    const time = ahead.find(({ what }) => what === 'time');
    if (time) time.stopped = true;
    else ahead.unshift({ what: 'time', stopped: true });
  }
  return ahead;
}

/** A sealed operation can gain prerequisites while offline. Never replace its envelope. */
export async function maySendOutcome(
  database: Database,
  owner: Owner,
  id: string,
  retainedTaps?: RetainedTaps,
): Promise<boolean> {
  const row = z
    .object({ job_id: z.string() })
    .nullable()
    .parse(
      await database.first(
        "SELECT job_id FROM visit_outcomes WHERE operation_id=? AND user_id=? AND organization_id=? AND state='sent'",
        [id, owner.userId, owner.organizationId],
      ),
    );
  return !!row && (await readAhead(database, owner, row.job_id, retainedTaps)).length === 0;
}
