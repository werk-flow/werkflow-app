import { beforeEach, expect, mock, test } from 'bun:test';
import fc from 'fast-check';
import { createClient } from '@supabase/supabase-js';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { termFilter } from '@/lib/testing/postgrest-filter-fake';
import type { Database } from '@werkflow/database-types';
import type { ApprovedAbsenceSpan } from '@/lib/personnel/targets';
import type { AdminClient } from '@/lib/supabase/admin';
import type { TimeAccountPolicy } from './types';

// The period review's Berufsschule minutes (werk-flow/werkflow-planning#165)
// must match what the preparation counts: a vacation or sickness that the
// policy treats as informational does not relieve a school day, so the day
// still credits its normal target as school.

const APPRENTICE = 'apprentice-1';
const OTHER_APPRENTICE = 'apprentice-2';
const SCHOOL_FRIDAY = '2026-11-06';
const fullDay = (type: ApprovedAbsenceSpan['type']): ApprovedAbsenceSpan => ({
  type,
  startDate: SCHOOL_FRIDAY,
  endDate: SCHOOL_FRIDAY,
  dayPortion: 'full',
});

let schoolSpans = [fullDay('school')];
let weekMinutes = [480, 480, 480, 480, 480];

let vacationSpans: ApprovedAbsenceSpan[] = [];
let treatment: TimeAccountPolicy['vacationTreatment'] = 'paid';

mock.module('@/lib/data/cached', () => ({
  getCachedOrganizationCalendar: async () => ({
    holidayRegion: null,
    holidayRegionHistory: [],
    closureDays: [],
  }),
}));
mock.module('@/lib/personnel/school-day-server', () => ({
  loadSchoolDaySpansByRecord: async () =>
    new Map([
      [APPRENTICE, schoolSpans],
      [OTHER_APPRENTICE, [fullDay('school')]],
    ]),
}));
mock.module('@/lib/vacation/server', () => ({
  loadApprovedVacationSpansByRecord: async () => new Map([[APPRENTICE, vacationSpans]]),
}));
mock.module('@/lib/sickness/server', () => ({
  loadActiveSicknessSpansByRecord: async () => new Map(),
}));
mock.module('./period-policies', () => ({
  resolvePoliciesForPeriod: async () =>
    new Map([
      [
        APPRENTICE,
        new Map([
          [
            SCHOOL_FRIDAY,
            {
              id: 'policy-1',
              version: 1,
              effectiveFrom: '2026-01-01',
              vacationTreatment: treatment,
              sicknessTreatment: treatment,
              warningRules: [],
              nightWindow: null,
              creditRules: [],
              supplementRules: [],
            },
          ],
        ]),
      ],
    ]),
}));

const { readPeriodSchoolMinutes } = await import('./period-school-minutes');

const SCHEDULE = {
  id: 'schedule-1',
  organization_id: 'org',
  employee_record_id: APPRENTICE,
  valid_from: '2026-01-01',
  monday_minutes: 480,
  tuesday_minutes: 480,
  wednesday_minutes: 480,
  thursday_minutes: 480,
  friday_minutes: 480,
  saturday_minutes: 0,
  sunday_minutes: 0,
  note: null,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

/** A real client whose fake transport applies the shared PostgREST filter semantics. */
function admin(): AdminClient {
  const rowsByTable: InMemoryTables = {
    employee_records: [APPRENTICE, OTHER_APPRENTICE].map((id) => ({
      id,
      organization_id: 'org',
      entry_date: null,
      exit_date: null,
      employee_earlier_employments: [],
    })),
    work_schedules: [
      { ...SCHEDULE, id: 'schedule-other', employee_record_id: OTHER_APPRENTICE },
      {
        ...SCHEDULE,
        monday_minutes: weekMinutes[0],
        tuesday_minutes: weekMinutes[1],
        wednesday_minutes: weekMinutes[2],
        thursday_minutes: weekMinutes[3],
        friday_minutes: weekMinutes[4],
      },
    ],
    employment_conditions: [],
  };
  return createClient<Database>('http://127.0.0.1:54321', 'isolated-test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          const url = new URL(
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
          );
          const rows = rowsByTable[url.pathname.split('/').at(-1) ?? ''] ?? [];
          const filters = [...url.searchParams]
            .filter(([key]) => !['select', 'order', 'offset', 'limit'].includes(key))
            .map(([key, filter]) => termFilter(`${key}.${filter}`));
          return Response.json(rows.filter((row) => filters.every((filter) => filter(row))));
        },
        { preconnect: fetch.preconnect },
      ),
    },
  });
}

async function schoolMinutes(): Promise<number | undefined> {
  const minutes = await readPeriodSchoolMinutes(
    admin(),
    'org',
    { start: SCHOOL_FRIDAY, end: SCHOOL_FRIDAY },
    [APPRENTICE],
  );
  return minutes.get(APPRENTICE);
}

test('a school day credits its normal target as school minutes', async () => {
  vacationSpans = [];
  expect(await schoolMinutes()).toBe(480);
});

test('a paid vacation on a school day credits the day as vacation, not as school', async () => {
  vacationSpans = [fullDay('vacation')];
  treatment = 'paid';
  expect(await schoolMinutes()).toBeUndefined();
});

test('an informational vacation on a school day leaves the school minutes the preparation counts', async () => {
  vacationSpans = [fullDay('vacation')];
  treatment = 'informational';
  expect(await schoolMinutes()).toBe(480);
});

// Property tests (docs/technical/testing.md, "Property tests") of the period review's
// school credit: the person's total equals the school days' schedule minutes.
beforeEach(() => {
  schoolSpans = [fullDay('school')];
  weekMinutes = [480, 480, 480, 480, 480];
  vacationSpans = [];
  treatment = 'paid';
});

test('school credit sums every selected day once and keeps only the requested workforce', async () => {
  const dates = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', SCHOOL_FRIDAY];
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.integer({ min: 0, max: 600 }), { minLength: 5, maxLength: 5 }),
      fc.subarray(dates),
      fc.boolean(),
      async (minutes, schoolDates, included) => {
        weekMinutes = minutes;
        schoolSpans = schoolDates.map((date) => ({
          type: 'school',
          startDate: date,
          endDate: date,
          dayPortion: 'full',
        }));
        const result = await readPeriodSchoolMinutes(
          admin(),
          'org',
          { start: dates[0] ?? SCHOOL_FRIDAY, end: SCHOOL_FRIDAY },
          included ? [APPRENTICE] : [],
        );
        const total = included
          ? dates.reduce(
              (sum, date, index) => sum + (schoolDates.includes(date) ? (minutes[index] ?? 0) : 0),
              0,
            )
          : 0;
        expect([...result]).toEqual(total > 0 ? [[APPRENTICE, total]] : []);
      },
    ),
  );
});
