// The database names the closed months an absence change misses
// (read_closed_months_missing_absences) without knowing minutes. This test runs the
// cases of its SQL test through the period preparation, so the two cannot
// drift apart.
// check:changed scans supabase/tests/closed_months_missing_absences.sql
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { EMPTY_HOLIDAY_CALENDAR, type ApprovedAbsenceSpan } from '@/lib/personnel/targets';
import { z } from '@/lib/zod';
import { resolveEmployeeDailyTargets } from './period-daily-targets';

const portionSchema = z.enum(['full', 'half_day']);
const absencesSchema = z.strictObject({
  vacation: portionSchema.optional(),
  sickness: portionSchema.optional(),
});
const caseSchema = z.strictObject({
  id: z.string(),
  person: z.string(),
  /** Day of June 2026. */
  day: z.number(),
  /** The day's target in minutes before any absence. */
  base: z.number(),
  closure: z.boolean().default(false),
  school: z.boolean().default(false),
  informational: z.boolean().default(false),
  /** Closed before werk-flow/werkflow-planning#1535: an absence on a day off holds the planned minutes. */
  closedBefore1535: z.boolean().default(false),
  atClose: absencesSchema,
  now: absencesSchema,
  /** [target, vacation, sickness] of the closed month. */
  stored: z.array(z.number()),
  named: z.boolean(),
  /** Why the database cannot tell what the preparation would store now. */
  differsFromPreparation: z.string().optional(),
});
type Case = z.infer<typeof caseSchema>;

const sql = readFileSync(
  resolve(import.meta.dir, '../../supabase/tests/closed_months_missing_absences.sql'),
  'utf8',
);
const cases = z.array(caseSchema).parse(JSON.parse(sql.split('$cases$')[1] ?? ''));

/** What the preparation the month was closed with stores for the case's day: [target, vacation, sickness]. */
function prepared(item: Case, absences: Case['now']): number[] {
  const date = `2026-06-${String(item.day).padStart(2, '0')}`;
  const spans = (
    type: ApprovedAbsenceSpan['type'],
    dayPortion: ApprovedAbsenceSpan['dayPortion'] | undefined,
  ) => new Map([['record-1', dayPortion ? [{ type, startDate: date, endDate: date, dayPortion }] : []]]);
  const treatment = item.informational ? 'informational' : 'paid';
  const policy = {
    id: 'version-1',
    version: 1,
    effectiveFrom: '2026-01-01',
    creditRules: [],
    supplementRules: [],
    nightWindow: null,
    vacationTreatment: treatment,
    sicknessTreatment: treatment,
    warningRules: [],
  } as const;
  const { dailyTargets } = resolveEmployeeDailyTargets(
    { id: 'record-1', entry_date: null, exit_date: null, employee_earlier_employments: [] },
    new Map([[date, policy]]),
    {
      sources: {
        schedules: [
          {
            id: 'schedule-1',
            organization_id: 'org-1',
            employee_record_id: 'record-1',
            valid_from: '2026-01-01',
            monday_minutes: item.base,
            tuesday_minutes: item.base,
            wednesday_minutes: item.base,
            thursday_minutes: item.base,
            friday_minutes: item.base,
            saturday_minutes: item.base,
            sunday_minutes: item.base,
            note: null,
            created_by: null,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ],
        conditions: [],
        vacations: spans('vacation', absences.vacation),
        sickness: spans('sickness', absences.sickness),
        school: spans('school', item.school ? 'full' : undefined),
        calendar: {
          ...EMPTY_HOLIDAY_CALENDAR,
          closureDays: item.closure ? [{ closureDate: date, label: null }] : [],
        },
      },
      index: { dates: [date] },
    },
  );
  return dailyTargets.flatMap((day) =>
    item.closedBefore1535
      ? [0, day.absence === 'vacation' ? item.base : 0, day.absence === 'sickness' ? item.base : 0]
      : [day.targetMinutes, day.vacationMinutes, day.sicknessMinutes],
  );
}

describe('the closed months the database names', () => {
  test('come from cases of both kinds', () => {
    expect(new Set(cases.map((item) => item.named))).toEqual(new Set([true, false]));
  });

  test.each(cases)('$person: $id', (item) => {
    expect(prepared(item, item.atClose)).toEqual(item.stored);
    const preparationDiffers = !Bun.deepEquals(prepared(item, item.now), item.stored);
    // A listed exception that stops being one fails too.
    expect(item.named === preparationDiffers).toBe(item.differsFromPreparation === undefined);
  });
});
