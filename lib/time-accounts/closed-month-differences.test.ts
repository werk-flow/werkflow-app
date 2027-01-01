import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { Json } from '@werkflow/database-types';
import { type ApprovedAbsenceSpan, EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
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

const ownProcess = inOwnPeriodProcess(import.meta.path, { absences: 'rows' });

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

type Person = {
  id: string;
  entry?: string | null;
  exit?: string | null;
  /** The employment a return closed. */
  earlier?: { firstDay: string | null; lastDay: string } | null;
  /** Each Wochenplan by its start: the minutes of each weekday, or of Monday to Sunday. */
  plans?: Array<[string, number | number[]]>;
};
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

const weekOf = (minutes: number | number[]): number[] =>
  typeof minutes === 'number' ? [...Array<number>(5).fill(minutes), 0, 0] : minutes;
const planId = (valid_from: string, person = WORKER) => `plan-${person}-${valid_from}`;
const plan = (person: string, [valid_from, minutes]: [string, number | number[]]) => ({
  id: planId(valid_from, person),
  organization_id,
  employee_record_id: person,
  valid_from,
  ...Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day, index) => [
      `${day}_minutes`,
      weekOf(minutes)[index] ?? 0,
    ]),
  ),
});

/** The history entries of a Wochenplan, as add_, update_ and delete_work_schedule write them. */
const version = (valid_from: string, minutes: number | number[]) => ({
  valid_from,
  day_minutes: weekOf(minutes),
});
const added = (schedule_id: string, ...now: Parameters<typeof version>) => ({
  schedule_id,
  ...version(...now),
});
const corrected = (
  schedule_id: string,
  before: Parameters<typeof version>,
  after: Parameters<typeof version>,
) => ({ schedule_id, before: version(...before), after: version(...after) });

/** The rows the absence readers find: a school span is a block. */
const absenceRows = (spans: readonly ApprovedAbsenceSpan[], status: string, person = WORKER) =>
  spans.map(({ type, startDate, endDate, dayPortion }, index) => ({
    id: `${type}-${person}-${index}`,
    organization_id,
    employee_record_id: person,
    status,
    start_date: startDate,
    end_date: endDate,
    day_portion: dayPortion,
    kind: 'block',
    weekday: null,
    cancelled_at: null,
  }));

function seed(people: Person[], rows: InMemoryTables) {
  seedPeriodWorld(
    {
      month: berlinMonth(2026, 6),
      employees: people.map(({ id, entry = '2020-01-01', exit = null, earlier = null }) => ({
        id,
        userId: null,
        entryDate: entry,
        exitDate: exit,
        earlier,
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
      vacation_requests: absenceRows(vacations, 'approved'),
      sickness_reports: absenceRows(sickness, 'reported'),
      school_days: absenceRows(school, 'active'),
      ...rows,
    },
  );
}

if (ownProcess) {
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
      rows = {},
    }: { people?: Person[]; months?: (typeof JUNE)[]; rows?: InMemoryTables } = {},
  ): Promise<Record<string, string[]>> {
    seed(people, {
      'rpc:read_changes_after_close': changes,
      'rpc:read_closed_month_days': storedMonths,
      ...rows,
    });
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

  // Such a day owes nothing, so the month stored it without a target.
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

    test('is named only where the month would count other minutes of absence now', async () => {
      sickness = [span('sickness', DAY)];
      expect(await differences([late], [stored(JUNE, { [DAY]: {} })])).toEqual(
        // On a day off an absence takes no minutes; a school day credits the planned ones.
        kind === 'a school day' ? { [JUNE.start]: [`worker: absence ${DAY}`] } : {},
      );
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

  // A month closed before werk-flow/werkflow-planning#1535 stored the planned minutes of an absence
  // on a day off, also of half a day.
  describe.each<[string, () => void]>([
    ['a holiday', () => (calendar = { ...EMPTY_HOLIDAY_CALENDAR, holidayRegion: 'NW' })],
    [
      'a closure day',
      () => {
        calendar = { ...EMPTY_HOLIDAY_CALENDAR, closureDays: [{ closureDate: '2026-06-04', label: null }] };
      },
    ],
  ])('a month that still counts an absence on %s', (_day, set) => {
    const DAY = '2026-06-04';
    const late = changed('absence', days(DAY));
    const counted = stored(JUNE, { [DAY]: { vacation: 480 } });
    const named = { [JUNE.start]: [`worker: absence ${DAY}`] };
    beforeEach(set);

    test('is not named while the day keeps that absence', async () => {
      // A sickness reported inside the vacation: the vacation keeps the day.
      vacations = [span('vacation', DAY)];
      sickness = [span('sickness', DAY)];
      expect(await differences([late], [counted])).toEqual({});
      // Half a day became a full one; the month stored both alike.
      sickness = [];
      const half = { ...days(DAY), day_portion: 'half_day' };
      const portion = changed('absence', { before: half, after: { ...half, day_portion: 'full' } });
      expect(await differences([portion], [counted])).toEqual({});
      vacations = [span('vacation', DAY, DAY, 'half_day')];
      expect(await differences([late], [counted])).toEqual({});
    });

    test('is named once the absence is cancelled or another one takes the day', async () => {
      expect(await differences([late], [counted])).toEqual(named);
      sickness = [span('sickness', DAY)];
      expect(await differences([late], [counted])).toEqual(named);
    });

    test('is named for a Wochenplan or an exit that takes the planned minutes away', async () => {
      vacations = [span('vacation', '2026-06-01', '2026-06-30')];
      const month = stored(
        JUNE,
        Object.fromEntries(datesOf(JUNE).map((date) => [date, { vacation: isWeekend(date) ? 0 : 480 }])),
      );
      const shorter = changed(
        'schedule',
        corrected(planId('2020-01-01'), ['2020-01-01', 480], ['2020-01-01', 360]),
      );
      expect(
        await differences([shorter], [month], { people: [{ id: WORKER, plans: [['2020-01-01', 360]] }] }),
      ).toEqual({ [JUNE.start]: ['worker: schedule 2026-06-01..2026-06-30'] });
      const left = changed('employment', days('2026-06-04', null));
      expect(await differences([left], [month], { people: [{ id: WORKER, exit: '2026-06-03' }] })).toEqual({
        [JUNE.start]: ['worker: employment 2026-06-04..2026-06-30'],
      });
    });
  });

  test('a late absence over a holiday names one range', async () => {
    calendar = { ...EMPTY_HOLIDAY_CALENDAR, holidayRegion: 'NW' };
    sickness = [span('sickness', '2026-06-03', '2026-06-05')];
    const late = changed('absence', days('2026-06-03', '2026-06-05'));
    expect(await differences([late], [stored(JUNE, { '2026-06-04': {} })])).toEqual({
      [JUNE.start]: ['worker: absence 2026-06-03..2026-06-05'],
    });
  });

  describe('a Wochenplan', () => {
    const MID = '2026-06-15';
    const shorter: Person = {
      id: WORKER,
      plans: [
        ['2020-01-01', 480],
        [MID, 360],
      ],
    };
    const lateShorter = changed('schedule', added(planId(MID), MID, 360));
    const OLD = planId('2020-01-01');

    test('that begins inside the month names the days from its start in one range', async () => {
      expect(await differences([lateShorter], [stored(JUNE)], { people: [shorter] })).toEqual({
        [JUNE.start]: ['worker: schedule 2026-06-15..2026-06-30'],
      });
    });

    test('that is corrected to the same minutes, or counted already, names nothing', async () => {
      const change = changed('schedule', corrected(OLD, ['2026-06-01', 480], ['2020-01-01', 480]));
      expect(await differences([change], [stored(JUNE)])).toEqual({});
    });

    test('that is deleted names the days the plan before it takes over', async () => {
      const counted = stored(
        JUNE,
        Object.fromEntries(
          datesOf(JUNE)
            .filter((date) => date >= MID && !isWeekend(date))
            .map((date) => [date, { target: 360 }]),
        ),
      );
      const change = changed('schedule', { schedule_id: planId(MID), deleted: version(MID, 360) });
      expect(await differences([change], [counted])).toEqual({
        [JUNE.start]: ['worker: schedule 2026-06-15..2026-06-30'],
      });
    });

    test('and an absence name the same day together, each only the days it changed', async () => {
      sickness = [span('sickness', '2026-06-16')];
      expect(
        await differences([lateShorter, changed('absence', days('2026-06-16'))], [stored(JUNE)], {
          people: [shorter],
        }),
      ).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-16; schedule 2026-06-15..2026-06-30'],
      });
    });

    test('names a vacation day the month stored, when the day is worth other minutes now', async () => {
      vacations = [span('vacation', '2026-06-16')];
      const counted = stored(JUNE, { '2026-06-16': { vacation: 480 } });
      const found = await differences([lateShorter], [counted], { people: [shorter] });
      expect(found).toEqual({ [JUNE.start]: ['worker: schedule 2026-06-15..2026-06-30'] });
    });

    // Only the Mondays get shorter. Wednesday, 10 June, and Corpus Christi, Thursday, 4 June, keep theirs.
    const MONDAYS = [360, 480, 480, 480, 480, 0, 0];
    const mondays = '2026-06-01, 2026-06-08, 2026-06-15, 2026-06-22, 2026-06-29';
    describe.each<[string, Json, Person['plans']]>([
      ['corrected', corrected(OLD, ['2020-01-01', 480], ['2020-01-01', MONDAYS]), [['2020-01-01', MONDAYS]]],
      [
        'added',
        added(planId('2026-06-01'), '2026-06-01', MONDAYS),
        [
          ['2020-01-01', 480],
          ['2026-06-01', MONDAYS],
        ],
      ],
    ])('that is %s for one weekday', (_name, change, plans = []) => {
      const people = [{ id: WORKER, plans }];

      test('leaves the late sickness of another weekday to the absence', async () => {
        sickness = [span('sickness', '2026-06-10')];
        const late = [changed('schedule', change), changed('absence', days('2026-06-10'))];
        expect(await differences(late, [stored(JUNE)], { people })).toEqual({
          [JUNE.start]: [`worker: absence 2026-06-10; schedule ${mondays}`],
        });
      });

      test.each<[string, number, () => void]>([
        // The sickness is cancelled; the month closed before days off stored no minutes of one.
        ['holiday', 480, () => (calendar = { ...EMPTY_HOLIDAY_CALENDAR, holidayRegion: 'NW' })],
        [
          'school day',
          0,
          () => {
            school = [span('school', '2026-06-04')];
            sickness = [span('sickness', '2026-06-04')];
          },
        ],
      ])('leaves a sickness that changed late on a %s to the absence', async (_day, counted, set) => {
        set();
        const late = [changed('schedule', change), changed('absence', days('2026-06-04'))];
        const month = stored(JUNE, { '2026-06-04': { sickness: counted } });
        expect(await differences(late, [month], { people })).toEqual({
          [JUNE.start]: [`worker: absence 2026-06-04; schedule ${mondays}`],
        });
      });

      test('leaves a late vacation that keeps its target to the absence', async () => {
        vacation_treatment = 'informational';
        vacations = [span('vacation', '2026-06-10')];
        const late = [changed('schedule', change), changed('absence', days('2026-06-10'))];
        expect(await differences(late, [stored(JUNE)], { people })).toEqual({
          [JUNE.start]: [`worker: absence 2026-06-10; schedule ${mondays}`],
        });
      });
    });

    test('that changed twice is compared with what each month was closed with', async () => {
      // June closed with 480 minutes, July after the first correction with 420.
      const first = corrected(OLD, ['2020-01-01', 480], ['2020-01-01', 420]);
      const second = corrected(OLD, ['2020-01-01', 420], ['2020-01-01', MONDAYS]);
      const july = stored(
        JULY,
        Object.fromEntries(
          datesOf(JULY)
            .filter((date) => !isWeekend(date))
            .map((date) => [date, { target: 420 }]),
        ),
      );
      sickness = [span('sickness', '2026-06-10'), span('sickness', '2026-07-08')];
      expect(
        await differences(
          [
            changed('schedule', first),
            changed('schedule', second),
            changed('absence', days('2026-06-10')),
            changed('schedule', second, { month: JULY.start }),
            changed('absence', days('2026-07-08'), { month: JULY.start }),
          ],
          [stored(JUNE), july],
          { people: [{ id: WORKER, plans: [['2020-01-01', MONDAYS]] }] },
        ),
      ).toEqual({
        [JUNE.start]: [`worker: absence 2026-06-10; schedule ${mondays}`],
        [JULY.start]: ['worker: absence 2026-07-08; schedule 2026-07-01..2026-07-31'],
      });
    });

    test('whose entry cannot be read is named on every day that differs', async () => {
      sickness = [span('sickness', '2026-06-10')];
      const late = [
        changed('schedule', { valid_from: '2026-06-41' }),
        changed('absence', days('2026-06-10')),
      ];
      expect(await differences(late, [stored(JUNE)])).toEqual({
        [JUNE.start]: ['worker: absence 2026-06-10; schedule 2026-06-10'],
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
        await differences(
          [LEFT, changed('schedule', added(planId('2026-06-08'), '2026-06-08', 360))],
          [stored(JUNE)],
          { people },
        ),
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

    // The person was employed all along; an exit was planned after the close and withdrawn.
    describe('a withdrawn exit names no day the month stored without minutes', () => {
      const withdrawn = changed('employment', days('2020-01-01', null));

      test('because the person had it off', async () => {
        const fridays = datesOf(JUNE).filter((date) => new Date(date).getUTCDay() === 5);
        const counted = stored(JUNE, Object.fromEntries(fridays.map((date) => [date, {}])));
        const late = changed(
          'schedule',
          corrected(planId('2020-01-01'), ['2020-01-01', [480, 480, 480, 480, 0, 0, 0]], ['2020-01-01', 480]),
        );
        expect(await differences([withdrawn, late], [counted])).toEqual({
          [JUNE.start]: [`worker: schedule ${fridays.join(', ')}`],
        });
      });

      test('because it was a school day', async () => {
        school = [span('school', '2026-06-04')];
        sickness = [span('sickness', '2026-06-04')];
        const late = changed('absence', days('2026-06-04'));
        expect(await differences([withdrawn, late], [stored(JUNE, { '2026-06-04': {} })])).toEqual({
          [JUNE.start]: ['worker: absence 2026-06-04'],
        });
      });

      test('or without a target because of an absence that is cancelled now', async () => {
        const counted = stored(JUNE, { '2026-06-10': { vacation: 480 } });
        expect(await differences([withdrawn, changed('absence', days('2026-06-10'))], [counted])).toEqual({
          [JUNE.start]: ['worker: absence 2026-06-10'],
        });
      });
    });

    test('a person the month left out is named with the days owed since, whatever else changed', async () => {
      sickness = [span('sickness', '2026-06-24')];
      expect(
        await differences(
          [
            changed('employment', days('2026-06-22', null)),
            changed('schedule', added(planId('2020-01-01'), '2020-01-01', 480)),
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
            changed('schedule', added(planId('2020-01-01'), '2020-01-01', 480)),
            changed('absence', days('2026-06-10')),
          ],
          [stored(JUNE), stored(JULY, Object.fromEntries(datesOf(JULY).map((date) => [date, {}])))],
          { people: [{ id: WORKER, entry: '2026-07-06' }] },
        ),
      ).toEqual({ [JULY.start]: ['worker: employment 2026-07-06..2026-07-31'] });
    });
  });

  describe('after a return in July that keeps the employment until 15 June', () => {
    const people: Person[] = [
      { id: WORKER, entry: '2026-07-06', earlier: { firstDay: '2020-01-01', lastDay: '2026-06-15' } },
    ];
    const away = Object.fromEntries(
      datesOf(JUNE)
        .filter((date) => date > '2026-06-15')
        .map((date) => [date, {}]),
    );
    const returned = changed('employment', days('2026-07-06', null), { month: JULY.start });
    const raised = corrected(planId('2020-01-01'), ['2020-01-01', 360], ['2020-01-01', 480]);

    test('June, which counted it, needs no hint', async () => {
      const inJune = changed('employment', days('2020-01-01', null));
      expect(await differences([returned, inJune], [stored(JUNE, away)], { people })).toEqual({
        [JULY.start]: ['worker: employment 2026-07-06..2026-07-31'],
      });
    });

    test('a changed Wochenplan names its days in June and none between', async () => {
      const counted = Object.fromEntries(
        datesOf(JUNE)
          .filter((date) => !isWeekend(date) && date <= '2026-06-15')
          .map((date) => [date, { target: 360 }]),
      );
      expect(
        await differences([changed('schedule', raised)], [stored(JUNE, { ...away, ...counted })], { people }),
      ).toEqual({
        [JUNE.start]: ['worker: schedule 2026-06-01..2026-06-15'],
      });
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

  test('the absences of people without a late change are not read, however many there are', async () => {
    sickness = [span('sickness', '2026-06-10')];
    const others = Array.from({ length: LIST_ROW_CAP + 1 }, (_, index) => `other-${index}`);
    const rowsOf = (type: ApprovedAbsenceSpan['type'], status: string) =>
      others.flatMap((id) => absenceRows([span(type, '2026-06-10')], status, id));
    expect(
      await differences([changed('absence', days('2026-06-10'))], [stored(JUNE)], {
        rows: {
          vacation_requests: rowsOf('vacation', 'approved'),
          sickness_reports: [...rowsOf('sickness', 'reported'), ...absenceRows(sickness, 'reported')],
          school_days: rowsOf('school', 'active'),
        },
      }),
    ).toEqual({ [JUNE.start]: ['worker: absence 2026-06-10'] });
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
    const found = await differences(
      people.flatMap(({ id }) => {
        const change = added(planId('2025-01-01', id), '2025-01-01', 360);
        return months.map(({ start }) => changed('schedule', change, { month: start, person: id }));
      }),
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
