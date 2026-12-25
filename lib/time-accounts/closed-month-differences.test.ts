import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { Json } from '@werkflow/database-types';
import { type ApprovedAbsenceSpan, EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import {
  inOwnPeriodProcess,
  PERIOD_ORGANIZATION,
  seedPeriodWorld,
} from '@/lib/testing/fixtures/period-preparation-world';
import { berlinMonth } from '@/lib/testing/time-account-arbitraries';

// docs/features/time-tracking.md, "Closed periods": a closed month names the days on which an
// absence, a Wochenplan or an entry or exit date changed after the preparation it closed with.
// supabase/tests/closed_month_changes.sql shows which changes the database hands over, with their
// days, and what it stored. June 2026 begins on a Monday; everyone works eight hours on weekdays.

const ownProcess = inOwnPeriodProcess(import.meta.path);

const organization_id = PERIOD_ORGANIZATION;
const JUNE = { start: '2026-06-01', end: '2026-06-30' };
const JULY = { start: '2026-07-01', end: '2026-07-31' };
const WORKER = 'worker';

let vacations: ApprovedAbsenceSpan[] = [];
let sickness: ApprovedAbsenceSpan[] = [];
let school: ApprovedAbsenceSpan[] = [];
let calendar = EMPTY_HOLIDAY_CALENDAR;
let vacation_treatment: 'paid' | 'informational' = 'paid';
let reads: string[] = [];

type Person = { id: string; entry?: string | null; exit?: string | null; plans?: Array<[string, number]> };
const span = (
  type: ApprovedAbsenceSpan['type'],
  startDate: string,
  endDate = startDate,
  dayPortion: ApprovedAbsenceSpan['dayPortion'] = 'full',
): ApprovedAbsenceSpan => ({ type, startDate, endDate, dayPortion });
const days = (start_date: string, end_date: string | null = start_date) => ({ start_date, end_date });

const changed = (
  cause: string,
  change: Json,
  { month = JUNE.start, person = WORKER }: { month?: string; person?: string } = {},
) => ({ period_start_date: month, employee_record_id: person, cause, change });

const datesOf = ({ start, end }: typeof JUNE): string[] => {
  const dates: string[] = [];
  for (let day = Date.parse(start); day <= Date.parse(end); day += 86_400_000)
    dates.push(new Date(day).toISOString().slice(0, 10));
  return dates;
};
const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());

/** What a month stored for a person: eight hours on each weekday, other minutes on the days named. */
function stored(
  month: typeof JUNE,
  other: Record<string, { target?: number; vacation?: number; sickness?: number }> = {},
  person = WORKER,
) {
  const dates = datesOf(month);
  return {
    period_start_date: month.start,
    employee_record_id: person,
    days: dates,
    target_minutes: dates.map((date) =>
      other[date] ? (other[date].target ?? 0) : isWeekend(date) ? 0 : 480,
    ),
    vacation_minutes: dates.map((date) => other[date]?.vacation ?? 0),
    sickness_minutes: dates.map((date) => other[date]?.sickness ?? 0),
  };
}

const plan = (person: string, [valid_from, minutes]: [string, number]) => ({
  id: `plan-${person}-${valid_from}`,
  organization_id,
  employee_record_id: person,
  valid_from,
  ...Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((day) => [`${day}_minutes`, minutes]),
  ),
  saturday_minutes: 0,
  sunday_minutes: 0,
});

function seed(people: Person[], rows: InMemoryTables) {
  seedPeriodWorld(
    {
      month: berlinMonth(2026, 6),
      employees: people.map(({ id, entry = '2020-01-01', exit = null }) => ({
        id,
        userId: null,
        entryDate: entry,
        exitDate: exit,
        accountOpenedOn: null,
        events: [],
        assignments: [],
      })),
      defaultVersionStarts: ['2020-01-01'],
      employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
    },
    {
      work_schedules: people.flatMap(({ id, plans = [['2020-01-01', 480]] }) =>
        plans.map((version) => plan(id, version)),
      ),
      time_account_policy_versions: [
        {
          id: 'version',
          organization_id,
          policy_id: 'policy-default',
          version: 1,
          effective_from: '2020-01-01',
          night_window_start: null,
          night_window_end: null,
          vacation_treatment,
          sickness_treatment: 'paid',
        },
      ],
      ...rows,
    },
  );
}

if (ownProcess) {
  mock.module('@/lib/vacation/server', () => ({
    loadApprovedVacationSpansByRecord: async () => new Map([[WORKER, vacations]]),
  }));
  mock.module('@/lib/sickness/server', () => ({
    loadActiveSicknessSpansByRecord: async () => new Map([[WORKER, sickness]]),
  }));
  mock.module('@/lib/personnel/school-day-server', () => ({
    loadSchoolDaySpansByRecord: async () => new Map([[WORKER, school]]),
  }));
  mock.module('@/lib/data/cached', () => ({ getCachedOrganizationCalendar: async () => calendar }));
  const { readMonthDifferences } = await import('./closed-month-differences');
  const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

  /** The differences as `person: cause range, range`, per month. */
  async function differences(
    changes: ReturnType<typeof changed>[],
    storedMonths: ReturnType<typeof stored>[],
    {
      people = [{ id: WORKER }],
      months = [JUNE, JULY],
    }: { people?: Person[]; months?: (typeof JUNE)[] } = {},
  ): Promise<Record<string, string[]>> {
    seed(people, { 'rpc:read_changes_after_close': changes, 'rpc:read_closed_month_days': storedMonths });
    const admin = createSupabaseAdminClient();
    reads = [];
    const counted = new Proxy(admin, {
      get(target, name, receiver) {
        const value: unknown = Reflect.get(target, name, receiver);
        if ((name !== 'from' && name !== 'rpc') || typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          reads.push(String(args[0]));
          return Reflect.apply(value, target, args);
        };
      },
    });
    const found = await readMonthDifferences(counted, organization_id, months);
    return Object.fromEntries(
      [...found].map(([month, entries]) => [
        month,
        entries.map(
          ({ employeeRecordId, causes }) =>
            `${employeeRecordId}: ${causes
              .map(
                ({ cause, ranges }) =>
                  `${cause} ${ranges.map(({ start, end }) => (start === end ? start : `${start}..${end}`)).join(', ')}`,
              )
              .join('; ')}`,
        ),
      ]),
    );
  }

  beforeEach(() => {
    vacations = [];
    sickness = [];
    school = [];
    calendar = EMPTY_HOLIDAY_CALENDAR;
    vacation_treatment = 'paid';
  });

  describe('an absence', () => {
    test.each<[string, Json]>([
      ['reported', days('2026-06-10')],
      ['reported without an end', days('2026-06-08', null)],
      ['moved to the day', { before: days('2026-08-01'), after: days('2026-06-10') }],
      ['that ends later', { before: { end_date: '2026-06-09' }, after: { end_date: '2026-06-12' } }],
      [
        'that becomes a full day',
        {
          before: { ...days('2026-06-10'), day_portion: 'half_day' },
          after: { ...days('2026-06-10'), day_portion: 'full' },
        },
      ],
      ['whose start cannot be read', { before: days('2026-06-41', '2026-06-22'), after: days('2026-06-22') }],
      ['that does not say its days', {}],
    ])('%s names the day', async (_name, change) => {
      sickness = [span('sickness', '2026-06-10')];
      expect(await differences([changed('absence', change)], [stored(JUNE)])).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-10'],
      });
    });

    test('that is cancelled names the day the month still counts it on', async () => {
      const counted = stored(JUNE, { '2026-06-10': { sickness: 480 } });
      expect(await differences([changed('absence', days('2026-06-10'))], [counted])).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-10'],
      });
    });

    test('over a weekend and two closed months names one range in each', async () => {
      vacations = [span('vacation', '2026-06-26', '2026-07-02')];
      const change = days('2026-06-26', '2026-07-02');
      expect(
        await differences(
          [changed('absence', change), changed('absence', change, { month: JULY.start })],
          [stored(JUNE), stored(JULY)],
        ),
      ).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-26..2026-06-30'],
        [JULY.start]: ['worker: absence 2026-07-01..2026-07-02'],
      });
    });

    test('the month counts already is not named, also where a rule makes half a day look like a full one', async () => {
      vacation_treatment = 'informational';
      vacations = [span('vacation', '2026-06-10', '2026-06-10', 'half_day')];
      const counted = stored(JUNE, { '2026-06-10': { target: 480, vacation: 240 } });
      expect(await differences([changed('absence', days('2026-06-10'))], [counted])).toEqual({});
    });

    test('on another day, or of another person, names nothing', async () => {
      sickness = [span('sickness', '2026-06-10')];
      const kept = { ...days('2026-06-10'), day_portion: 'full' };
      expect(
        await differences(
          [
            changed('absence', days('2026-06-11')),
            changed('absence', { before: kept, after: { ...kept, end_date: '2026-06-11' } }),
            changed('absence', days('2026-06-10'), { person: 'colleague' }),
          ],
          [stored(JUNE), stored(JUNE, {}, 'colleague')],
          { people: [{ id: WORKER }, { id: 'colleague' }] },
        ),
      ).toEqual({});
    });
  });

  // Such a day owes nothing, so the month stored it without a target, like a day off.
  describe.each<[string, () => void]>([
    [
      'a holiday',
      () => {
        calendar = { ...EMPTY_HOLIDAY_CALENDAR, holidayRegion: 'NW' };
      },
    ],
    [
      'a closure day',
      () => {
        calendar = { ...EMPTY_HOLIDAY_CALENDAR, closureDays: [{ closureDate: '2026-06-04', label: null }] };
      },
    ],
    [
      'a school day',
      () => {
        school = [span('school', '2026-06-04')];
      },
    ],
  ])('a late change on %s', (kind, set) => {
    // Corpus Christi 2026, a Thursday.
    const DAY = '2026-06-04';
    const late = changed('absence', days(DAY));
    beforeEach(set);

    test('is named when the month would count other minutes of absence now', async () => {
      sickness = [span('sickness', DAY)];
      expect(await differences([late], [stored(JUNE, { [DAY]: {} })])).toEqual({
        [JUNE.start]: [`worker: absence ${DAY}`],
      });
    });

    test('is not named when every minute is the same', async () => {
      // The absence is gone again.
      expect(await differences([late], [stored(JUNE, { [DAY]: {} })])).toEqual({});
      // The month counts the absence already.
      sickness = [span('sickness', DAY)];
      expect(await differences([late], [stored(JUNE, { [DAY]: { sickness: 480 } })])).toEqual({});
      // The person does not work on that weekday, so the absence takes no minutes.
      const off: Person = { id: WORKER, plans: [['2020-01-01', 0]] };
      const free = stored(JUNE, Object.fromEntries(datesOf(JUNE).map((date) => [date, {}])));
      expect(await differences([late], [free], { people: [off] })).toEqual({});
      // A school day keeps the day under half a day of absence.
      if (kind !== 'a school day') return;
      sickness = [span('sickness', DAY, DAY, 'half_day')];
      expect(await differences([late], [stored(JUNE, { [DAY]: {} })])).toEqual({});
    });
  });

  describe('a Wochenplan', () => {
    const shorter: Person = {
      id: WORKER,
      plans: [
        ['2020-01-01', 480],
        ['2026-06-15', 360],
      ],
    };

    test('that begins inside the month names the days from its start in one range', async () => {
      expect(
        await differences([changed('schedule', days('2026-06-15', null))], [stored(JUNE)], {
          people: [shorter],
        }),
      ).toEqual({ [JUNE.start]: ['worker: schedule 2026-06-15..2026-06-30'] });
    });

    test('that is corrected to the same minutes, or counted already, names nothing', async () => {
      const change = changed('schedule', days('2026-06-01', null));
      expect(await differences([change], [stored(JUNE)])).toEqual({});
    });

    test('and an absence name the same day together, each only the days it changed', async () => {
      sickness = [span('sickness', '2026-06-16')];
      expect(
        await differences(
          [changed('schedule', days('2026-06-15', null)), changed('absence', days('2026-06-16'))],
          [stored(JUNE)],
          { people: [shorter] },
        ),
      ).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-16; schedule 2026-06-15..2026-06-30'],
      });
    });
  });

  describe('an entry or exit date', () => {
    const LEFT = changed('employment', days('2026-06-16', null));

    test('an exit recorded late names the days after it', async () => {
      expect(
        await differences([LEFT], [stored(JUNE)], { people: [{ id: WORKER, exit: '2026-06-15' }] }),
      ).toEqual({ [JUNE.start]: ['worker: employment 2026-06-16..2026-06-30'] });
    });

    test('is the only cause on a day outside the employment', async () => {
      const people: Person[] = [
        {
          id: WORKER,
          exit: '2026-06-15',
          plans: [
            ['2020-01-01', 480],
            ['2026-06-08', 360],
          ],
        },
      ];
      expect(
        await differences([LEFT, changed('schedule', days('2026-06-08', null))], [stored(JUNE)], { people }),
      ).toEqual({
        [JUNE.start]: ['worker: schedule 2026-06-08..2026-06-15; employment 2026-06-16..2026-06-30'],
      });
    });

    test('a withdrawn exit names the days the month did not count, and no day the person worked', async () => {
      const gone = Object.fromEntries(
        datesOf(JUNE)
          .filter((date) => date > '2026-06-15')
          .map((date) => [date, {}]),
      );
      sickness = [span('sickness', '2026-06-10')];
      expect(
        await differences(
          [changed('employment', days('0001-01-01', null)), changed('absence', days('2026-06-10'))],
          [stored(JUNE, gone)],
        ),
      ).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-10; employment 2026-06-16..2026-06-30'],
      });
    });

    test('a withdrawn plan of an exit names nothing in a month that counted the person', async () => {
      expect(await differences([changed('employment', days('2020-01-01', null))], [stored(JUNE)])).toEqual(
        {},
      );
    });

    test('a person the month left out is named with the days owed since, whatever else changed', async () => {
      sickness = [span('sickness', '2026-06-24')];
      expect(
        await differences(
          [
            changed('employment', days('2026-06-22', null)),
            changed('schedule', days('2026-06-01', null)),
            changed('absence', days('2026-06-24')),
          ],
          [],
          { people: [{ id: WORKER, entry: '2026-06-22' }] },
        ),
      ).toEqual({ [JUNE.start]: ['worker: employment 2026-06-22..2026-06-30'] });
    });

    test('a comeback names no month before it, also when a Wochenplan or an absence changed there', async () => {
      expect(
        await differences(
          [
            changed('employment', days('2026-07-06', null), { month: JULY.start }),
            changed('schedule', days('2026-06-01', null)),
            changed('absence', days('2026-06-10')),
          ],
          [stored(JUNE), stored(JULY, Object.fromEntries(datesOf(JULY).map((date) => [date, {}])))],
          { people: [{ id: WORKER, entry: '2026-07-06' }] },
        ),
      ).toEqual({ [JULY.start]: ['worker: employment 2026-07-06..2026-07-31'] });
    });
  });

  test('a cause this version does not know, and a month nobody asked for, name nothing', async () => {
    sickness = [span('sickness', '2026-06-10')];
    const late = changed('absence', days('2026-06-10'));
    expect(await differences([{ ...late, cause: 'later' }], [stored(JUNE)])).toEqual({});
    expect(await differences([late], [stored(JUNE)], { months: [JULY] })).toEqual({});
  });

  test('without a late change one read answers, and without a closed month none', async () => {
    expect(await differences([], [stored(JUNE)])).toEqual({});
    expect(reads).toEqual(['read_changes_after_close']);
    expect(await differences([], [], { months: [] })).toEqual({});
    expect(reads).toEqual([]);
  });

  test('100 people over 24 months take the reads of one person in one month, and one more page per 1,000 rows', async () => {
    const months = Array.from({ length: 24 }, (_, index) => {
      const { start, end } = berlinMonth(2025 + Math.floor(index / 12), (index % 12) + 1);
      return { start, end };
    });
    const people = Array.from(
      { length: 100 },
      (_, index): Person => ({
        id: `person-${index}`,
        plans: [['2025-01-01', 360]],
      }),
    );
    const change = days('2025-01-01', null);
    const found = await differences(
      people.flatMap(({ id }) =>
        months.map(({ start }) => changed('schedule', change, { month: start, person: id })),
      ),
      people.flatMap(({ id }) => months.map((month) => stored(month, {}, id))),
      { people, months },
    );
    expect(Object.values(found).map((entries) => entries.length)).toEqual(months.map(() => 100));
    // 2,400 changes and 2,400 stored months: three pages each.
    expect(
      Object.entries(Object.groupBy(reads, (name) => name)).map(([name, all]) => [name, all?.length]),
    ).toEqual([
      ['read_changes_after_close', 3],
      ['read_closed_month_days', 3],
      ['employee_records', 1],
      ['work_schedules', 1],
      ['employment_conditions', 1],
    ]);
  });
}
