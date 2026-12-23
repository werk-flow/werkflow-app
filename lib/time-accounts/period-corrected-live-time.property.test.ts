import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  editLatestCorrection,
  editSegment,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  liveTimeRows,
  weekSeconds,
} from '@/lib/testing/fixtures/live-session-corrections';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { payrollSourcesOf } from '@/lib/testing/fixtures/payroll-from-preparation';
import {
  inOwnPeriodProcess,
  PERIOD_ORGANIZATION,
  periodInstants,
  seedPeriodWorld,
} from '@/lib/testing/fixtures/period-preparation-world';
import { berlinMonth } from '@/lib/testing/time-account-arbitraries';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { z } from '@/lib/zod';

// docs/features/time-tracking.md, "Time accounts": the Zeitkonto counts the same work and break as
// the week. A correction of one part of a live session changes that part's own boundary; the rest
// of the session keeps its time, and the corrected boundary meets its neighbours.

const ownProcess = inOwnPeriodProcess(import.meta.path);
const { buildTimePeriodPreparation } = await import('./period-preparation');
const { buildPayrollExportRows } = await import('./payroll-export-rows');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

const DAYS = { start: '2026-11-05', end: '2026-11-08', endExclusive: '2026-11-09' };
const VERSION = 'policy-default@2026-10-01';
const MINUTE = 60_000;
const WIDE = { start: '2026-11-05', end: '2026-11-10', endExclusive: '2026-11-11' };

const JOB = '11111111-1111-4111-8111-111111111111';
const WORK: TimeActivitySelection = { kind: 'work', allocationKind: 'job', jobId: JOB };
const PAUSE: TimeActivitySelection = { kind: 'break', allocationKind: 'none' };
const DRIVE: TimeActivitySelection = {
  kind: 'travel',
  allocationKind: 'job',
  jobId: JOB,
  travelRoute: 'company_to_site',
  travelRole: 'driver',
};
const STANDBY: TimeActivitySelection = {
  kind: 'standby',
  allocationKind: 'none',
  standbyContext: 'remote',
};

/** A Berlin wall time of 6 November 2026, or of a later day by `day`. */
const at = (wallTime: string, day = 0): number => {
  const [hours = 0, minutes = 0] = wallTime.split(':').map(Number);
  return berlinMidnightMs('2026-11-06') + ((day * 24 + hours) * 60 + minutes) * MINUTE;
};

function creditRules() {
  const rule = { organization_id: PERIOD_ORGANIZATION, policy_version_id: VERSION };
  const plain = { ...rule, travel_route: null, travel_role: null, standby_context: null };
  return [
    { ...plain, activity_kind: 'work', credit_percentage: 100 },
    { ...plain, activity_kind: 'break', credit_percentage: 0 },
    {
      ...plain,
      activity_kind: 'travel',
      travel_route: 'company_to_site',
      travel_role: 'driver',
      credit_percentage: 50,
    },
    { ...plain, activity_kind: 'standby', standby_context: 'remote', credit_percentage: 50 },
  ];
}

/** Prepares the days for the person; `rows` are older entries or an open session beside the live time. */
async function prepare(
  time: LiveTime,
  bounds = DAYS,
  { userId = LIVE_USER, rows = {} }: { userId?: string | null; rows?: InMemoryTables } = {},
) {
  seedPeriodWorld(
    {
      month: berlinMonth(2026, 11),
      employees: [
        {
          id: LIVE_RECORD,
          userId,
          entryDate: '2026-10-01',
          exitDate: null,
          accountOpenedOn: '2026-10-01',
          assignments: [],
          events: [],
        },
      ],
      defaultVersionStarts: ['2026-10-01'],
      employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
    },
    {
      time_account_policy_credit_rules: creditRules(),
      work_schedules: [
        {
          id: 'schedule',
          organization_id: PERIOD_ORGANIZATION,
          employee_record_id: LIVE_RECORD,
          valid_from: '2026-10-01',
          ...Object.fromEntries(
            ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [
              `${day}_minutes`,
              0,
            ]),
          ),
        },
      ],
      jobs: [{ id: JOB, organization_id: PERIOD_ORGANIZATION, job_number: 'A-1', project_id: 'project-1' }],
      projects: [{ id: 'project-1', organization_id: PERIOD_ORGANIZATION, project_number: 'P-1' }],
      ...liveTimeRows(time),
      ...rows,
    },
  );
  const result = await buildTimePeriodPreparation({
    admin: createSupabaseAdminClient(),
    context: { orgId: PERIOD_ORGANIZATION },
    bounds,
    ...periodInstants({ ...berlinMonth(2026, 11), ...bounds }),
  });
  const seconds = (matches: (kind: unknown) => boolean) =>
    result.dailyPayload
      .filter((row) => matches(row.activity_kind))
      .reduce((sum, row) => sum + Number(row.source_seconds), 0);
  return {
    result,
    work: seconds((kind) => kind !== 'break'),
    rest: seconds((kind) => kind === 'break'),
    blocked: result.findingPayload
      .filter((finding) => finding.severity === 'close_blocked')
      .map((finding) => String(finding.finding_kind)),
  };
}

/** The corrected live time; an edit that the submission refuses is a mistake of the case. */
function corrected(time: LiveTime, ...edits: Array<(time: LiveTime) => LiveTime | null>): LiveTime {
  return edits.reduce((current, edit, index) => {
    const next = edit(current);
    if (!next) throw new Error(`edit ${index} of the case is refused`);
    return next;
  }, time);
}

const segmentEdit = (id: string, entryType: TimeEntryType, to: number) => (time: LiveTime) =>
  editSegment(time, id, entryType, to);
const again = (factIndex: number, to: number) => (time: LiveTime) =>
  editLatestCorrection(time, factIndex, to);

const day: LiveTime = {
  segments: liveSession('day', at('07:00'), [
    { activity: WORK, until: at('10:00') },
    { activity: PAUSE, until: at('10:30') },
    { activity: WORK, until: at('15:00') },
  ]),
  applications: [],
};
const night: LiveTime = {
  segments: liveSession('night', at('20:00'), [
    { activity: WORK, until: at('22:00') },
    { activity: PAUSE, until: at('22:30') },
    { activity: WORK, until: at('04:00', 1) },
  ]),
  applications: [],
};
const nightBreak: LiveTime = {
  segments: liveSession('night', at('20:00'), [
    { activity: WORK, until: at('23:45') },
    { activity: PAUSE, until: at('00:15', 1) },
    { activity: WORK, until: at('04:00', 1) },
  ]),
  applications: [],
};
const driveDay: LiveTime = {
  segments: liveSession('drive', at('06:30'), [
    { activity: DRIVE, until: at('07:00') },
    { activity: WORK, until: at('10:00') },
    { activity: PAUSE, until: at('10:30') },
    { activity: DRIVE, until: at('11:00') },
    { activity: STANDBY, until: at('12:00') },
  ]),
  applications: [],
};

const BOUNDARIES = ['clock_in', 'break_start', 'break_end', 'clock_out'] as const;

/**
 * One or two sessions of one to five activities, as the clock records them: a session never starts
 * with a break. `edits` corrections follow each other, those the submission refuses left out.
 */
const liveTimeArbitrary = (edits: { minLength: number; maxLength: number }): fc.Arbitrary<LiveTime> =>
  fc
    .record({
      start: fc.integer({ min: 0, max: 24 * 60 }),
      sessions: fc.array(
        fc.record({
          gap: fc.constantFrom(0, 30, 600),
          pieces: fc.array(
            fc.record({
              activity: fc.constantFrom(WORK, PAUSE, PAUSE, DRIVE, STANDBY),
              minutes: fc.integer({ min: 1, max: 300 }),
            }),
            { minLength: 1, maxLength: 5 },
          ),
        }),
        { minLength: 1, maxLength: 2 },
      ),
      edits: fc.array(
        fc.record({
          again: fc.boolean(),
          target: fc.nat(),
          boundary: fc.nat(),
          shift: fc.integer({ min: -90, max: 90 }),
        }),
        edits,
      ),
    })
    .map(({ start, sessions, edits: draws }) => {
      let now = at('00:00') + start * MINUTE;
      const segments = sessions.flatMap(({ gap, pieces }, index) => {
        const from = index === 0 ? now : now + gap * MINUTE;
        now = from;
        const recorded = pieces.map(({ activity, minutes }, piece) => ({
          activity:
            activity === PAUSE && (piece === 0 || pieces[piece - 1]?.activity === PAUSE) ? WORK : activity,
          until: (now += minutes * MINUTE),
        }));
        return liveSession(`session${index}`, from, recorded);
      });
      let time: LiveTime = { segments, applications: [] };
      for (const { again, target, boundary, shift } of draws) {
        const latest = time.applications.at(-1)?.snapshot.facts;
        const segment = segments[target % segments.length];
        if (again && latest) {
          const index = boundary % latest.length;
          const moved = Date.parse(latest[index]?.timestamp ?? '') + shift * MINUTE;
          time = editLatestCorrection(time, index, moved) ?? time;
        } else if (segment && !isCorrected(time, segment.id)) {
          const type = BOUNDARIES[boundary % BOUNDARIES.length] ?? 'clock_in';
          const recorded = type === 'clock_out' ? segment.endedAt : segment.startedAt;
          time = editSegment(time, segment.id, type, Date.parse(recorded ?? '') + shift * MINUTE) ?? time;
        }
      }
      return time;
    });

const isCorrected = (time: LiveTime, segmentId: string): boolean =>
  time.applications.some(({ sources }) => sources.some(({ id }) => id === segmentId));

/** One to three days, so that sessions also run over the window's first and last midnight. */
const windowArbitrary = fc
  .tuple(fc.integer({ min: 6, max: 8 }), fc.integer({ min: 0, max: 2 }))
  .map(([first, more]) => ({
    start: `2026-11-0${first}`,
    end: `2026-11-${String(first + more).padStart(2, '0')}`,
    endExclusive: `2026-11-${String(first + more + 1).padStart(2, '0')}`,
  }));

if (ownProcess)
  describe('The Zeitkonto after a correction of live time', () => {
    test.each([
      ['none', corrected(day), 450, 30],
      ['an earlier start of work', corrected(day, segmentEdit('day-0', 'clock_in', at('06:50'))), 460, 30],
      ['a later end of work', corrected(day, segmentEdit('day-2', 'clock_out', at('15:10'))), 460, 30],
      [
        'start and end of work',
        corrected(
          day,
          segmentEdit('day-0', 'clock_in', at('06:50')),
          segmentEdit('day-2', 'clock_out', at('15:10')),
        ),
        470,
        30,
      ],
      ['a later break start', corrected(day, segmentEdit('day-1', 'break_start', at('10:10'))), 460, 20],
      ['a later break end', corrected(day, segmentEdit('day-2', 'break_end', at('10:40'))), 440, 40],
      ['an earlier break end', corrected(day, segmentEdit('day-2', 'break_end', at('10:20'))), 460, 20],
      [
        'a correction of a correction',
        corrected(day, segmentEdit('day-0', 'clock_in', at('06:50')), again(0, at('06:40'))),
        470,
        30,
      ],
      [
        'an earlier start of a night shift',
        corrected(night, segmentEdit('night-0', 'clock_in', at('19:50'))),
        460,
        30,
      ],
      [
        'an earlier end of a night shift',
        corrected(night, segmentEdit('night-2', 'clock_out', at('03:50', 1))),
        440,
        30,
      ],
      [
        'an earlier start before a break over midnight',
        corrected(nightBreak, segmentEdit('night-0', 'clock_in', at('19:50'))),
        460,
        30,
      ],
      [
        'an earlier start of a drive',
        corrected(driveDay, segmentEdit('drive-0', 'clock_in', at('06:20'))),
        310,
        30,
      ],
      [
        'a later break start beside a drive and standby',
        corrected(driveDay, segmentEdit('drive-2', 'break_start', at('10:10'))),
        310,
        20,
      ],
    ])('%s: work and break as in the week, and the month can close', async (_name, time, work, rest) => {
      expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
      const prepared = await prepare(time);
      expect({ work: prepared.work, rest: prepared.rest, blocked: prepared.blocked }).toEqual({
        work: work * 60,
        rest: rest * 60,
        blocked: [],
      });
    });

    test('any accepted edits: the same work and break as the week, and nothing blocks the close', async () => {
      await fc.assert(
        fc.asyncProperty(
          liveTimeArbitrary({ minLength: 1, maxLength: 3 }),
          windowArbitrary,
          async (time, days) => {
            const { work, rest, blocked } = await prepare(time, days);
            expect({ work, rest, blocked }).toEqual({ ...weekSeconds(time, days), blocked: [] });
          },
        ),
      );
    });

    test('a night shift over the end of the period counts on both sides after its correction', async () => {
      const shift: LiveTime = {
        segments: liveSession('shift', at('20:00'), [{ activity: WORK, until: at('04:00', 1) }]),
        applications: [],
      };
      const time = corrected(shift, segmentEdit('shift-0', 'clock_out', at('04:10', 1)));
      const before = await prepare(time, {
        start: '2026-11-05',
        end: '2026-11-06',
        endExclusive: '2026-11-07',
      });
      const after = await prepare(time, {
        start: '2026-11-07',
        end: '2026-11-08',
        endExclusive: '2026-11-09',
      });
      expect([before.work / 60, before.blocked, after.work / 60, after.blocked]).toEqual([240, [], 250, []]);
    });

    test('a correction on the last day of a month blocks nothing in the next one', async () => {
      const time = corrected(day, segmentEdit('day-0', 'clock_in', at('06:50')));
      const next = await prepare(time, {
        start: '2026-11-07',
        end: '2026-11-08',
        endExclusive: '2026-11-09',
      });
      expect([next.work, next.rest, next.blocked]).toEqual([0, 0, []]);
    });

    test('corrected time that adjoins another session does not overlap it', async () => {
      const segments = [
        ...liveSession('first', at('07:00'), [{ activity: WORK, until: at('10:00') }]),
        ...liveSession('second', at('10:00'), [{ activity: WORK, until: at('13:00') }]),
      ];
      const time = corrected({ segments, applications: [] }, segmentEdit('first-0', 'clock_in', at('06:50')));
      const prepared = await prepare(time);
      expect([prepared.work / 60, prepared.blocked]).toEqual([370, []]);
    });

    test('corrected time of a person whose account was deleted still counts', async () => {
      const time = corrected(day, segmentEdit('day-2', 'clock_out', at('15:10')));
      const prepared = await prepare(time, DAYS, { userId: null });
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([460, 30, []]);
    });

    test('a person who came back on a new record keeps older entries, and no correction of the old record', async () => {
      const olderEntries = (['clock_in', 'clock_out'] as const).map((entry_type, index) => ({
        id: `older-${index}`,
        organization_id: PERIOD_ORGANIZATION,
        user_id: LIVE_USER,
        entry_type,
        timestamp: new Date(at(index === 0 ? '07:00' : '10:00')).toISOString(),
        operation_id: null,
        status: 'approved',
        is_manual: false,
        job_id: null,
        created_at: '2026-11-06T06:00:00+00:00',
        updated_at: '2026-11-06T06:00:00+00:00',
      }));
      const added = {
        id: 'application-old',
        request_id: 'request-old',
        revision: 1,
        organization_id: PERIOD_ORGANIZATION,
        applied_at: '2026-11-07T12:00:00+00:00',
        applied_by: 'office',
        source_fingerprint: 'fingerprint',
        applied_snapshot: {
          schemaVersion: 1,
          facts: [
            correctionFact('in', 'clock_in', at('12:00'), {
              userId: LIVE_USER,
              employeeRecordId: 'record-before',
            }),
            correctionFact('out', 'clock_out', at('14:00'), {
              userId: LIVE_USER,
              employeeRecordId: 'record-before',
            }),
          ],
        },
      };
      const rows = { time_entries: olderEntries, time_correction_applications: [added] };
      const prepared = await prepare({ segments: [], applications: [] }, DAYS, { rows });
      expect([prepared.work / 60, prepared.blocked]).toEqual([180, []]);
    });

    test.each([
      ['work after the break', [PAUSE, WORK]],
      ['the break', [PAUSE]],
    ] satisfies Array<[string, TimeActivitySelection[]]>)(
      'a corrected session still running in %s keeps blocking the close',
      async (_name, [pause = PAUSE, resumed]) => {
        const running: LiveTime = {
          segments: liveSession('running', at('07:00'), [
            { activity: WORK, until: at('10:00') },
            { activity: pause, until: resumed ? at('10:30') : null },
            ...(resumed ? [{ activity: resumed, until: null }] : []),
          ]),
          applications: [],
        };
        const time = corrected(running, segmentEdit('running-0', 'clock_in', at('06:50')));
        const time_sessions = [
          {
            id: 'running',
            organization_id: PERIOD_ORGANIZATION,
            employee_record_id: LIVE_RECORD,
            status: 'open',
            started_at: '2026-11-06T06:00:00+00:00',
          },
        ];
        const { blocked } = await prepare(time, DAYS, { rows: { time_sessions } });
        expect(blocked).toContain('open_session');
      },
    );

    test('the payroll export of the month carries the corrected minutes on their job', async () => {
      const time = corrected(
        day,
        segmentEdit('day-0', 'clock_in', at('06:50')),
        segmentEdit('day-1', 'break_start', at('10:10')),
      );
      const { result } = await prepare(time);
      const { valueRows, allocationRows } = buildPayrollExportRows(payrollSourcesOf(result), {
        period_start_date: DAYS.start,
        period_end_date: DAYS.end,
      });
      const worked = allocationRows.filter(({ activityKind }) => activityKind === 'work');
      expect(worked.map((row) => [row.sourceReference, row.creditedMinutes, row.jobNumber])).toEqual([
        ['correction_application:application0', 200, 'A-1'],
        ['time_segment:day-2', 270, 'A-1'],
      ]);
      const credited = valueRows.filter(({ valueKind }) => valueKind === 'credited_activity');
      expect(credited.reduce((sum, { minutes }) => sum + minutes, 0)).toBe(470);
    });

    test('live time without a correction: one source per segment, with its own times', async () => {
      await fc.assert(
        fc.asyncProperty(liveTimeArbitrary({ minLength: 0, maxLength: 0 }), async (time) => {
          const { result, work, rest, blocked } = await prepare(time, WIDE);
          expect({ work, rest, blocked }).toEqual({ ...weekSeconds(time, WIDE), blocked: [] });
          const sources = result.sourcePayload.map(({ source_kind, source_id, source_snapshot }) => {
            const snapshot = z
              .object({ startedAt: z.string(), endedAt: z.string(), jobId: z.string().nullable() })
              .parse(source_snapshot);
            return [
              source_kind,
              source_id,
              Date.parse(snapshot.startedAt),
              Date.parse(snapshot.endedAt),
              snapshot.jobId,
            ];
          });
          const recorded = time.segments.map((segment) => [
            'time_segment',
            segment.id,
            Date.parse(segment.startedAt),
            Date.parse(segment.endedAt ?? ''),
            segment.jobId ?? null,
          ]);
          const distinct = new Set(sources.map((source) => JSON.stringify(source)));
          expect([...distinct].sort()).toEqual(recorded.map((source) => JSON.stringify(source)).sort());
        }),
      );
    });
  });
