import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { addLocalDays } from '@werkflow/domain/berlin';
import {
  deleteSegment,
  editLatestCorrection,
  editSegment,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  liveTimeRows,
  olderTime,
  reclassifyAsBreak,
  storeCorrection,
  storeDeletion,
  weekMissesEnd,
  weekSeconds,
  workAfterBreakMissesEnd,
} from '@/lib/testing/fixtures/live-session-corrections';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { payrollSourcesOf } from '@/lib/testing/fixtures/payroll-from-preparation';
import {
  inOwnPeriodProcess,
  PERIOD_ORGANIZATION,
  periodInstants,
  seedPeriodWorld,
} from '@/lib/testing/fixtures/period-preparation-world';
import {
  at,
  DRIVE,
  JOB,
  liveTimeArbitrary,
  liveTimeWindowArbitrary,
  PAUSE,
  STANDBY,
  WORK,
} from '@/lib/testing/fixtures/live-time-arbitraries';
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
const WIDE = { start: '2026-11-05', end: '2026-11-10', endExclusive: '2026-11-11' };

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
          liveTimeWindowArbitrary,
          async (time, days) => {
            const { work, rest, blocked } = await prepare(time, days);
            expect({ work, rest, blocked }).toEqual({ ...weekSeconds(time, days), blocked: [] });
          },
        ),
      );
    });

    test('older time beside a corrected session counts as in the week, and a missing end still blocks', async () => {
      await fc.assert(
        fc.asyncProperty(
          liveTimeArbitrary({ minLength: 1, maxLength: 3 }, 'older time'),
          liveTimeWindowArbitrary,
          async (time, days) => {
            const { work, rest, blocked } = await prepare(time, days);
            expect({ work, rest }).toEqual(weekSeconds(time, days));
            // The preparation reads from the day before the period on.
            const read = { ...days, start: addLocalDays(days.start, -1) };
            const missesEnd = weekMissesEnd(time, read) || workAfterBreakMissesEnd(time, read);
            expect(blocked).toEqual(missesEnd ? ['missing_clock'] : []);
          },
        ),
      );
    });

    test.each([
      [
        'a start without its end on the day before',
        [['clock_in', at('20:00', -1)]],
        460,
        30,
        ['missing_clock'],
      ],
      [
        'a break end before the corrected start',
        [
          ['clock_in', at('04:00')],
          ['break_start', at('05:00')],
          ['break_end', at('05:30')],
        ],
        520,
        60,
        ['missing_clock'],
      ],
    ] satisfies Array<[string, Array<[TimeEntryType, number]>, number, number, string[]]>)(
      'older time never runs on into a corrected session: %s',
      async (_name, older, work, rest, blocked) => {
        const time = corrected(
          { ...day, older: olderTime(older) },
          segmentEdit('day-0', 'clock_in', at('06:50')),
        );
        const prepared = await prepare(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, blocked]);
      },
    );

    const morning: LiveTime = {
      segments: liveSession('morning', at('07:00'), [
        { activity: WORK, until: at('10:00') },
        { activity: PAUSE, until: at('10:30') },
        { activity: WORK, until: at('10:45') },
      ]),
      applications: [],
    };
    const endedInBreak: LiveTime = {
      segments: liveSession('ended', at('07:00'), [
        { activity: WORK, until: at('10:00') },
        { activity: PAUSE, until: at('10:30') },
      ]),
      applications: [],
    };
    test.each([
      [
        'a corrected end moves past an older clock-in: the work that lost its end blocks',
        corrected(
          { ...morning, older: olderTime([['clock_in', at('11:00')]]) },
          segmentEdit('morning-2', 'clock_out', at('15:00')),
        ),
        420,
        30,
        ['missing_clock'],
      ],
      [
        'the last break is deleted: the work before it does not run on into the next day',
        corrected(
          {
            ...endedInBreak,
            older: olderTime([
              ['clock_in', at('07:00', 1)],
              ['clock_out', at('09:00', 1)],
            ]),
          },
          (time) => storeDeletion(time, 'ended-1'),
        ),
        120,
        0,
        ['missing_clock'],
      ],
      [
        'the last break is deleted before another session: the work without its end blocks',
        corrected(
          {
            segments: [
              ...liveSession('early', at('07:00'), [
                { activity: WORK, until: at('09:00') },
                { activity: PAUSE, until: at('09:30') },
                { activity: WORK, until: at('10:00') },
                { activity: PAUSE, until: at('10:30') },
              ]),
              ...liveSession('later', at('12:00'), [{ activity: WORK, until: at('14:00') }]),
            ],
            applications: [],
          },
          (time) => storeDeletion(time, 'early-3'),
        ),
        240,
        30,
        ['missing_clock'],
      ],
      [
        'the last break is deleted before a corrected session: the work without its end blocks',
        corrected(
          {
            segments: [
              ...liveSession('early', at('07:00'), [
                { activity: WORK, until: at('09:00') },
                { activity: PAUSE, until: at('09:30') },
                { activity: WORK, until: at('10:00') },
                { activity: PAUSE, until: at('10:30') },
              ]),
              ...liveSession('later', at('12:00'), [{ activity: WORK, until: at('14:00') }]),
            ],
            applications: [],
          },
          (time) => storeDeletion(time, 'early-3'),
          segmentEdit('later-0', 'clock_out', at('14:10')),
        ),
        250,
        30,
        ['missing_clock'],
      ],
      [
        'the last break is deleted: the hours before it are gone, and that blocks',
        storeDeletion(endedInBreak, 'ended-1'),
        0,
        0,
        ['missing_clock'],
      ],
      [
        'the last work is deleted: the break before it has no end, and that blocks',
        storeDeletion(day, 'day-2'),
        180,
        0,
        ['missing_clock'],
      ],
    ] satisfies Array<[string, LiveTime, number, number, string[]]>)(
      '%s',
      async (_name, time, work, rest, blocked) => {
        expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
        const prepared = await prepare(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, blocked]);
      },
    );

    const own = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
    const asWork = { ...own, activity: WORK, jobId: JOB };
    const asBreak = { ...own, activity: PAUSE, activityKind: 'break' as const };
    const segment = (id: string) => [{ kind: 'canonical_segment' as const, id, version: 'v1' }];
    test.each([
      [
        'a break end goes on as a break up to the next clock-in',
        storeCorrection({ segments: [], applications: [] }, [
          correctionFact('in', 'clock_in', at('04:00'), asWork),
          correctionFact('pause', 'break_start', at('05:00'), asBreak),
          correctionFact('on', 'break_end', at('05:30'), asBreak),
          correctionFact('back', 'clock_in', at('06:50'), asWork),
          correctionFact('out', 'clock_out', at('10:00'), asWork),
        ]),
        250,
        110,
      ],
      [
        'the first work of a live session became a break',
        storeCorrection(day, [correctionFact('in', 'clock_in', at('07:00'), asBreak)], segment('day-0')),
        270,
        210,
      ],
      [
        'the second day of a break over midnight starts with a clock-in five minutes before its break start',
        storeCorrection(
          nightBreak,
          [
            correctionFact('pause', 'break_start', at('23:40'), asBreak),
            correctionFact('midnight-end', 'break_end', at('00:00', 1), asBreak),
            correctionFact('midnight-out', 'clock_out', at('00:00', 1), asBreak),
            correctionFact('midnight-in', 'clock_in', at('00:00', 1), asBreak),
            correctionFact('midnight-pause', 'break_start', at('00:05', 1), asBreak),
          ],
          segment('night-1'),
        ),
        445,
        35,
      ],
    ] satisfies Array<[string, LiveTime, number, number]>)(
      'a corrected entry marked as a break is break in both views: %s',
      async (_name, time, work, rest) => {
        expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
        const prepared = await prepare(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, []]);
      },
    );

    test.each([
      ['at the clock-in', '06:50', []],
      ['before the clock-in', '05:30', ['missing_clock']],
    ] satisfies Array<[string, string, string[]]>)(
      'an older break end %s of a corrected session: work without its end blocks',
      async (_name, breakEnd, blocked) => {
        const older = olderTime([
          ['clock_in', at('04:00')],
          ['break_start', at('05:00')],
          ['break_end', at('06:50')],
        ]);
        const session = liveSession('live', at('06:50'), [{ activity: WORK, until: at('10:00') }]);
        const time = corrected(
          { segments: session, older, applications: [] },
          segmentEdit('live-0', 'clock_out', at('10:10')),
          (current) =>
            storeCorrection(
              current,
              [correctionFact('moved', 'break_end', at(breakEnd), own)],
              [{ kind: 'legacy_entry', id: 'older-2', version: 'v1' }],
            ),
        );
        const { work, rest } = weekSeconds(time, DAYS);
        const prepared = await prepare(time);
        expect([prepared.work, prepared.rest, prepared.blocked]).toEqual([work, rest, blocked]);
      },
    );

    test('a deleted older end before a corrected session: the work after the break blocks', async () => {
      const older = olderTime([
        ['clock_in', at('04:00')],
        ['break_start', at('05:00')],
        ['break_end', at('05:30')],
        ['clock_out', at('06:30')],
      ]);
      const time = corrected({ ...day, older }, segmentEdit('day-0', 'clock_in', at('06:50')), (current) =>
        storeCorrection(current, [], [{ kind: 'legacy_entry', id: 'older-3', version: 'v1' }]),
      );
      const prepared = await prepare(time);
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([
        520,
        60,
        ['missing_clock'],
      ]);
    });

    test('a corrected break runs on to the clock-in of a session without a correction', async () => {
      const segments = [
        ...liveSession('early', at('04:00'), [
          { activity: WORK, until: at('05:00') },
          { activity: PAUSE, until: at('05:30') },
          { activity: WORK, until: at('06:00') },
          { activity: PAUSE, until: at('06:10') },
        ]),
        ...liveSession('later', at('06:50'), [{ activity: WORK, until: at('10:00') }]),
      ];
      const time = corrected(
        { segments, applications: [] },
        (current) => reclassifyAsBreak(current, 'early-2'),
        (current) => deleteSegment(current, 'early-3'),
      );
      expect(weekSeconds(time, DAYS)).toEqual({ work: 250 * 60, rest: 110 * 60 });
      const prepared = await prepare(time);
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([250, 110, []]);
    });

    test.each([
      ['its work runs into the period', [['clock_out', at('01:00', 1)]], 60, []],
      ['its work has no end', [], 0, ['missing_clock']],
    ] satisfies Array<[string, Array<[TimeEntryType, number]>, number, string[]]>)(
      'an older break end at the first midnight that is read starts work: %s',
      async (_name, end, work, blocked) => {
        const older = olderTime([
          ['clock_in', at('21:00', -1)],
          ['break_start', at('23:45', -1)],
          ['break_end', at('00:00')],
          ...end,
        ]);
        const days = { start: '2026-11-07', end: '2026-11-08', endExclusive: '2026-11-09' };
        const prepared = await prepare({ segments: [], older, applications: [] }, days);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, 0, blocked]);
      },
    );

    test.each([
      [
        'its start moved, and the session ended in it',
        storeCorrection(
          {
            segments: [
              ...liveSession('early', at('07:00'), [
                { activity: WORK, until: at('10:00') },
                { activity: PAUSE, until: at('10:30') },
              ]),
              ...liveSession('later', at('16:00'), [
                { activity: WORK, until: at('17:00') },
                { activity: PAUSE, until: at('17:15') },
                { activity: WORK, until: at('18:00') },
              ]),
            ],
            applications: [],
          },
          [correctionFact('start', 'break_start', at('10:05'), asBreak)],
          segment('early-1'),
        ),
        290,
        15,
      ],
      ['it was deleted, and work went on', storeDeletion(day, 'day-1'), 270, 0],
    ] satisfies Array<[string, LiveTime, number, number]>)(
      'a correction of a running break leaves an end missing, and that blocks: %s',
      async (_name, time, work, rest) => {
        expect(weekSeconds(time, DAYS)).toEqual({ work: work * 60, rest: rest * 60 });
        const prepared = await prepare(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([
          work,
          rest,
          ['missing_clock'],
        ]);
      },
    );

    const handedOver = (olderStart: number, end: number, liveStart: number): LiveTime => ({
      segments: liveSession('live', liveStart, [{ activity: WORK, until: at('14:00') }]),
      older: olderTime([['clock_in', olderStart]]),
      handOvers: olderTime([['clock_out', end]]).map((entry) => ({ ...entry, id: 'hand-over' })),
      applications: [],
    });
    const laterEnd = segmentEdit('live-0', 'clock_out', at('14:15'));
    test.each([
      [
        'the person went on',
        corrected(handedOver(at('07:00'), at('10:00'), at('10:00')), laterEnd),
        435,
        435,
        [],
      ],
      [
        'the person ended, and came back later',
        corrected(handedOver(at('07:00'), at('10:00'), at('12:00')), laterEnd),
        315,
        315,
        [],
      ],
      [
        'the live start moved',
        corrected(
          handedOver(at('07:00'), at('10:00'), at('10:00')),
          segmentEdit('live-0', 'clock_in', at('10:20')),
        ),
        400,
        400,
        [],
      ],
      [
        'the older time was left open days before: it blocks and adds nothing',
        storeCorrection(
          handedOver(at('07:00', -1), at('10:00'), at('10:00')),
          [
            correctionFact('in', 'clock_in', at('10:00'), asWork),
            correctionFact('out', 'clock_out', at('14:15'), asWork),
          ],
          segment('live-0'),
        ),
        255,
        255,
        ['missing_clock'],
      ],
      [
        'the office made its clock-out a break end: the older time has no end, and that blocks',
        (() => {
          const time = handedOver(at('07:00'), at('10:00'), at('10:00'));
          const handOvers = time.handOvers?.map((entry) => ({ ...entry, entryType: 'break_end' as const }));
          return storeCorrection(
            { ...time, handOvers },
            [
              correctionFact('in', 'clock_in', at('10:00'), asWork),
              correctionFact('out', 'clock_out', at('14:15'), asWork),
            ],
            segment('live-0'),
          );
        })(),
        255,
        255,
        ['missing_clock'],
      ],
      [
        'without a correction: as before, the older time blocks',
        handedOver(at('07:00'), at('10:00'), at('10:00')),
        420,
        240,
        ['missing_clock'],
      ],
    ] satisfies Array<[string, LiveTime, number, number, string[]]>)(
      'older open time that live capture ended: %s',
      async (_name, time, week, work, blocked) => {
        expect(weekSeconds(time, DAYS).work).toBe(week * 60);
        const prepared = await prepare(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, 0, blocked]);
      },
    );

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
