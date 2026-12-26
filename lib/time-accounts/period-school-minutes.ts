import 'server-only';

import { loadSchoolDaySpansByRecord } from '@/lib/personnel/school-day-server';
import type { AdminClient } from '@/lib/supabase/admin';
import { readCurrentTargets } from './period-targets';

/**
 * The Berufsschule minutes per person of a period, for the period review: the
 * normal target each school day credits, so the office sees why a Soll is
 * lower. They are recomputed from the same sources the preparation reads and
 * not stored (werk-flow/werkflow-planning#165). A school day changed after
 * the preparation changes the period's fingerprint, so a period that can
 * close shows the minutes its calculation used. A failed read throws.
 */
export async function readPeriodSchoolMinutes(
  admin: AdminClient,
  orgId: string,
  period: { start: string; end: string },
  employeeRecordIds: readonly string[],
): Promise<Map<string, number>> {
  const school = await loadSchoolDaySpansByRecord(orgId, period.start, period.end);
  if (!school) throw new Error('period_school_minutes: school days');
  const recordIds = employeeRecordIds.filter((id) => school.has(id));
  // Most organizations have no apprentice in a period: one read answers them.
  if (recordIds.length === 0) return new Map();
  const targets = await readCurrentTargets(admin, orgId, period, recordIds, school);
  const minutesByRecord = new Map<string, number>();
  for (const [recordId, { dailyTargets }] of targets) {
    const minutes = dailyTargets.reduce((sum, day) => sum + day.schoolMinutes, 0);
    if (minutes > 0) minutesByRecord.set(recordId, minutes);
  }
  return minutesByRecord;
}
