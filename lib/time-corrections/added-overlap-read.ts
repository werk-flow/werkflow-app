import 'server-only';
import type { AdminClient } from '@/lib/supabase/admin';
import { readCanonicalTime, type CanonicalSegment } from '@/lib/time-tracking/canonical-entries';
import { windowReadEnd } from '@/lib/time-tracking/work-sessions';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { addsWorkOnStampedTime } from './added-overlap';
import { loadApprovedCorrectionProjection } from './approved-projection';
import { keepEffectiveFacts } from './person-corrections';
import { correctionsReadFrom } from './projection';

/** What counts on one Berlin day beside the person's stored entries: the stamped time and the approved corrections. */
export type StampedDay = Pick<
  Parameters<typeof addsWorkOnStampedTime>[0],
  'window' | 'stamped' | 'applications'
>;

/**
 * The stamped time and the approved corrections of each Berlin day a direct
 * change of a person's time entries touches. The caller authorized the change
 * of this person's time first. A failed read throws, so the caller never takes
 * unread time for none.
 */
export async function readStampedDays(
  admin: AdminClient,
  scope: { organizationId: string; userId: string; days: readonly Date[] },
): Promise<(StampedDay & { segments: CanonicalSegment[] })[]> {
  const { organizationId, userId } = scope;
  return Promise.all(
    scope.days.map(async (day) => {
      const window = { fromMs: getLocalDayStart(day).getTime(), toMs: getLocalDayEnd(day).getTime() };
      const from = new Date(window.fromMs).toISOString();
      const to = new Date(windowReadEnd(window.toMs)).toISOString();
      const [stamped, applications] = await Promise.all([
        readCanonicalTime({ organizationId, userId, from, to }),
        loadApprovedCorrectionProjection(admin, {
          organizationId,
          userIds: [userId],
          from: correctionsReadFrom(from),
          to,
        }),
      ]);
      if (!stamped.success) throw new Error('stamped_time_read_failed');
      return {
        window,
        stamped: stamped.entries,
        segments: stamped.segments,
        applications: keepEffectiveFacts(applications, stamped.recordByUser),
      };
    }),
  );
}
