import { expect, mock, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Database } from '@werkflow/database-types';
import { resolveDailyTarget, type DailyTarget } from '@/lib/personnel/targets';
import { toWorkSchedule, type WorkScheduleRow } from '@/lib/personnel/schedule';
import { ID_BATCH_SIZE, ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';

// The board passes every employee record of the organization to this loader.
// One `in()` per table put all ids into one query string and the gateway
// answered 414 at 205 records (2026-09-30); each read now goes in id batches.
mock.module('@/lib/data/cached', () => ({
  getCachedOrganizationCalendar: async () => ({
    holidayRegion: null,
    holidayRegionHistory: [],
    closureDays: [],
  }),
}));
// A span reader answers null for a failed read; the switches below simulate one.
let vacationSpansFail = false;
let sicknessSpansFail = false;
let schoolSpansFail = false;
let schoolReads = 0;
mock.module('@/lib/vacation/server', () => ({
  loadApprovedVacationSpansByRecord: async () => (vacationSpansFail ? null : new Map()),
}));
mock.module('@/lib/sickness/server', () => ({
  loadActiveSicknessSpansByRecord: async () => (sicknessSpansFail ? null : new Map()),
}));
mock.module('@/lib/personnel/school-day-server', () => ({
  loadSchoolDaySpansByRecord: async () => {
    schoolReads += 1;
    return schoolSpansFail ? null : new Map();
  },
}));

const { loadDailyTargetsByRecord } = await import('./server');

/** A real admin client over a PostgREST stand-in: each read answers the rows, or the response, `answer` returns for its URL. */
function adminAnswering(answer: (url: URL) => unknown[] | Response): AdminClient {
  return createClient<Database>('http://127.0.0.1:54321', 'isolated-test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async (input: Parameters<typeof fetch>[0]) => {
          const answered = answer(
            new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url),
          );
          return answered instanceof Response ? answered : Response.json(answered);
        },
        { preconnect: fetch.preconnect },
      ),
    },
  });
}

/** An admin client whose every read answers no rows. */
function rowlessAdmin(): AdminClient {
  return adminAnswering(() => []);
}

/** The id list of each `in` filter of one request. */
function inFilterIds(url: URL): string[][] {
  return [...url.searchParams.values()]
    .filter((value) => value.startsWith('in.('))
    .map((value) => value.slice('in.('.length, -1).split(',').filter(Boolean));
}

test('daily targets read organization-sized id lists in gateway-safe batches', async () => {
  const batchSizes: Record<string, number[]> = {};
  const admin = adminAnswering((url) => {
    const table = url.pathname.split('/').at(-1) ?? '';
    for (const ids of inFilterIds(url)) (batchSizes[table] ??= []).push(ids.length);
    return [];
  });
  const employees = Array.from({ length: 205 }, (_, index) => ({
    id: `record-${index}`,
    employment: { entryDate: null, exitDate: null, earlier: [] },
  }));
  const targets = await loadDailyTargetsByRecord({
    admin,
    orgId: 'org',
    employees,
    dates: ['2026-10-01', '2026-10-02'],
  });
  expect(targets).not.toBeNull();
  expect(targets?.targetByEmployeeDate.size).toBe(205 * 2);
  for (const table of ['work_schedules', 'employment_conditions', 'vacation_requests']) {
    const sizes = batchSizes[table];
    expect(sizes, table).toBeDefined();
    expect(
      sizes?.reduce((total, size) => total + size, 0),
      table,
    ).toBe(205);
    expect(Math.max(...(sizes ?? [0])), table).toBeLessThanOrEqual(ID_BATCH_SIZE);
  }
});

test('a failed absence span read fails the daily targets instead of reading as no absence', async () => {
  const input = {
    admin: rowlessAdmin(),
    orgId: 'org',
    employees: [{ id: 'record-0', employment: { entryDate: null, exitDate: null, earlier: [] } }],
    dates: ['2026-10-01'],
  };
  try {
    vacationSpansFail = true;
    expect(await loadDailyTargetsByRecord(input)).toBeNull();
    vacationSpansFail = false;
    sicknessSpansFail = true;
    expect(await loadDailyTargetsByRecord(input)).toBeNull();
    sicknessSpansFail = false;
    schoolSpansFail = true;
    // An apprentice in the window reads the school days, and their failure fails the targets.
    const apprentice = { ...input, admin: adminAnswering(apprenticeConditionRows) };
    expect(await loadDailyTargetsByRecord(apprentice)).toBeNull();
  } finally {
    vacationSpansFail = false;
    sicknessSpansFail = false;
    schoolSpansFail = false;
  }
});

/** The employment condition read answers an Ausbildung version; every other read answers none. */
function apprenticeConditionRows(url: URL): unknown[] {
  return url.pathname.endsWith('/employment_conditions')
    ? [
        {
          id: 'condition-0',
          organization_id: 'org',
          employee_record_id: 'record-0',
          valid_from: '2026-01-01',
          employment_type: 'ausbildung',
          weekly_hours: 40,
          vacation_days_per_year: 30,
          note: null,
          created_by: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ]
    : [];
}

// werk-flow/werkflow-planning#165: school days exist only for apprentices,
// so a board or planning check without one pays no school-day request.
test('the daily targets read school days only when the window holds an apprentice', async () => {
  const input = {
    orgId: 'org',
    employees: [{ id: 'record-0', employment: { entryDate: null, exitDate: null, earlier: [] } }],
    dates: ['2026-10-01'],
  };
  schoolReads = 0;
  expect(await loadDailyTargetsByRecord({ ...input, admin: rowlessAdmin() })).not.toBeNull();
  expect(schoolReads).toBe(0);
  expect(
    await loadDailyTargetsByRecord({ ...input, admin: adminAnswering(apprenticeConditionRows) }),
  ).not.toBeNull();
  expect(schoolReads).toBe(1);
});

// werk-flow/werkflow-planning#79: the Plantafel showed a target on the day
// after the exit date.
test("daily targets end at each record's exit date", async () => {
  // 2026-10-29 is a Thursday, 2026-10-30 a Friday.
  const targets = await loadDailyTargetsByRecord({
    admin: rowlessAdmin(),
    orgId: 'org',
    employees: [{ id: 'record-0', employment: { entryDate: null, exitDate: '2026-10-29', earlier: [] } }],
    dates: ['2026-10-29', '2026-10-30'],
  });
  expect(targets?.targetByEmployeeDate.get('record-0:2026-10-29')?.targetMinutes).toBeGreaterThan(0);
  expect(targets?.targetByEmployeeDate.get('record-0:2026-10-30')?.targetMinutes).toBe(0);
});

// A team may hold every employee: the expansion refused more than 5,000
// membership rows and sent every team id in one query string.
test('team expansion pages one large team and batches many team ids', async () => {
  const { expandPlanningTeamsForDates } = await import('./server');
  const teamIds = Array.from({ length: 120 }, (_, index) => `team-${index}`);
  const memberships = Array.from({ length: 1_200 }, (_, index) => ({
    team_id: 'team-0',
    employee_record_id: `record-${index}`,
    valid_from: '2026-01-01',
    valid_until: index === 0 ? '2026-10-01' : null,
  }));
  const batchSizes: number[] = [];
  const pageStarts: number[] = [];
  const admin = adminAnswering((url) => {
    let wanted = new Set<string>();
    for (const ids of inFilterIds(url)) {
      batchSizes.push(ids.length);
      wanted = new Set(ids);
    }
    const rangeStart = Number(url.searchParams.get('offset') ?? 0);
    pageStarts.push(rangeStart);
    return memberships.filter((row) => wanted.has(row.team_id)).slice(rangeStart, rangeStart + ROW_PAGE_SIZE);
  });
  const expanded = await expandPlanningTeamsForDates({
    admin,
    orgId: 'org',
    teamIds,
    localDates: ['2026-10-01', '2026-10-02'],
  });
  expect(expanded?.get('2026-10-01')?.length).toBe(1_200);
  expect(expanded?.get('2026-10-02')?.length).toBe(1_199);
  expect(batchSizes.every((size) => size <= ID_BATCH_SIZE)).toBe(true);
  expect(pageStarts).toContain(ROW_PAGE_SIZE);
});

/** One schedule version that works the same minutes on every weekday. */
function scheduleVersion(recordId: string, validFrom: string, minutes: number): WorkScheduleRow {
  return {
    id: `${recordId}:${validFrom}`,
    organization_id: 'org',
    employee_record_id: recordId,
    valid_from: validFrom,
    monday_minutes: minutes,
    tuesday_minutes: minutes,
    wednesday_minutes: minutes,
    thursday_minutes: minutes,
    friday_minutes: minutes,
    saturday_minutes: minutes,
    sunday_minutes: minutes,
    note: null,
    created_by: null,
    created_at: '2010-01-01T00:00:00Z',
    updated_at: '2010-01-01T00:00:00Z',
  };
}

/** Answers the schedule read from these versions as PostgREST does: filtered, by id, one page of at most the row limit. */
function scheduleAdmin(versions: readonly WorkScheduleRow[], onPage: (offset: number) => Response | void) {
  return adminAnswering((url) => {
    if (!url.pathname.endsWith('/work_schedules')) return [];
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const answered = onPage(offset);
    if (answered) return answered;
    const wanted = new Set(inFilterIds(url).flat());
    const starts = url.searchParams.getAll('valid_from').map((filter) => {
      const [, operator, date = ''] = /^(lte|gte)\.(.+)$/.exec(filter) ?? [];
      if (!operator) throw new Error(`The stand-in does not know the filter ${filter}`);
      return (validFrom: string) => (operator === 'lte' ? validFrom <= date : validFrom >= date);
    });
    return versions
      .filter(
        (version) =>
          wanted.has(version.employee_record_id) && starts.every((test) => test(version.valid_from)),
      )
      .toSorted((left, right) => left.id.localeCompare(right.id))
      .slice(offset, offset + ROW_PAGE_SIZE);
  });
}

// werk-flow/werkflow-planning#1309: the versions grow with the company's age, and one answer ends at the row limit.
test('daily targets follow the version in force on each day, however many versions 100 people have', async () => {
  const employees = Array.from({ length: 100 }, (_, index) => ({
    id: `record-${String(index).padStart(3, '0')}`,
    employment: { entryDate: null, exitDate: null, earlier: [] },
  }));
  const versions = employees.flatMap(({ id: recordId }, person) =>
    // The first person has only a version that starts after both windows, so no version applies to them.
    (person === 0
      ? ['2027-01-01']
      : [
          ...Array.from({ length: 12 }, (_, year) => `${2010 + year}-03-01`),
          // Inside the past window, on the first day of the current one, inside it, and after it.
          '2015-06-10',
          '2026-10-01',
          '2026-10-06',
          '2026-10-08',
          '2027-01-01',
        ]
    ).map((validFrom, version) => scheduleVersion(recordId, validFrom, 60 + person + version * 10)),
  );
  const windows = {
    past: ['2015-06-09', '2015-06-10', '2015-06-11'],
    current: ['2026-10-01', '2026-10-05', '2026-10-06', '2026-10-07'],
  };
  const pages: number[] = [];
  const admin = scheduleAdmin(versions, (offset) => void pages.push(offset));
  for (const [name, dates] of Object.entries(windows)) {
    const targets = await loadDailyTargetsByRecord({ admin, orgId: 'org', employees, dates });
    // Resolved from every version a person has, the ones after the window included.
    const expected = employees.flatMap((employee) =>
      dates.map((dateIso): [string, DailyTarget] => [
        `${employee.id}:${dateIso}`,
        resolveDailyTarget({
          dateIso,
          schedules: versions.filter((row) => row.employee_record_id === employee.id).map(toWorkSchedule),
          conditions: [],
          calendar: { holidayRegion: null, holidayRegionHistory: [], closureDays: [] },
          employment: { entryDate: null, exitDate: null, earlier: [] },
          absences: [],
        }),
      ]),
    );
    expect([...(targets?.targetByEmployeeDate ?? [])], name).toEqual(expected);
  }
  // The past window holds 693 versions and the current one 1,485.
  expect(pages).toEqual([0, 0, ROW_PAGE_SIZE]);

  const failingLater = scheduleAdmin(versions, (offset) =>
    offset > 0 ? Response.json({ message: 'boom' }, { status: 400 }) : undefined,
  );
  expect(
    await loadDailyTargetsByRecord({ admin: failingLater, orgId: 'org', employees, dates: windows.current }),
  ).toBeNull();
});
