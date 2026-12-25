import 'server-only';
import type { AdminClient } from '@/lib/supabase/admin';
import { getCanonicalTimeEntries } from '@/lib/time-tracking/canonical-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { windowReadEnd } from '@/lib/time-tracking/work-sessions';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { addsWorkOnStampedTime } from './added-overlap';
import { loadApprovedCorrectionProjection } from './approved-projection';
import { keepEffectiveFacts } from './person-corrections';

/**
 * `addsWorkOnStampedTime` on any Berlin day a direct change of a person's time
 * entries touches. The caller authorized the change of this person's time
 * first. A failed read throws, so the caller never takes unread time for none.
 */
export async function changeAddsWorkOnStampedTime(
  admin: AdminClient,
  change: {
    organizationId: string;
    userId: string;
    days: readonly Date[];
    before: readonly TimeEntry[];
    after: readonly TimeEntry[];
  },
): Promise<boolean> {
  const { organizationId, userId, before, after } = change;
  const days = await Promise.all(
    change.days.map(async (day) => {
      const window = { fromMs: getLocalDayStart(day).getTime(), toMs: getLocalDayEnd(day).getTime() };
      const from = new Date(window.fromMs).toISOString();
      const to = new Date(windowReadEnd(window.toMs)).toISOString();
      const [stamped, applications] = await Promise.all([
        getCanonicalTimeEntries({ organizationId, userId, from, to }),
        loadApprovedCorrectionProjection(admin, { organizationId, userIds: [userId], from, to }),
      ]);
      if (!stamped.success) throw new Error('stamped_time_read_failed');
      return addsWorkOnStampedTime({
        userId,
        organizationId,
        window,
        before,
        after,
        stamped: stamped.entries,
        applications: keepEffectiveFacts(applications, stamped.recordByUser),
        now: Date.now(),
      });
    }),
  );
  return days.includes(true);
}
