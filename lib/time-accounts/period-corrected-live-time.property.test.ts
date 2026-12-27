import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { addLocalDays } from '@werkflow/domain/berlin';
import {
  addTime,
  corrected,
  deleteSegment,
  editLatestCorrection,
  LIVE_RECORD,
  LIVE_USER,
  liveSession,
  type LiveTime,
  olderTime,
  reclassifyAsBreak,
  segmentDeletion,
  segmentEdit,
  storeCorrection,
  storeDeletion,
  weekEntries,
  weekMissesEnd,
  weekSeconds,
} from '@/lib/testing/fixtures/live-session-corrections';
import { DAYS, OTHER_JOB, prepareLiveTime } from '@/lib/testing/fixtures/live-time-period';
import { payrollSourcesOf } from '@/lib/testing/fixtures/payroll-from-preparation';
import { inOwnPeriodProcess, PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import {
  at,
  DRIVE,
  JOB,
  liveTimeArbitrary,
  liveTimeWindowArbitrary,
  PAUSE,
  STANDBY,
  withAddedTime,
  WORK,
} from '@/lib/testing/fixtures/live-time-arbitraries';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import { memberStatusOf } from '@/lib/time-tracking/member-day';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { z } from '@/lib/zod';

// docs/features/time-tracking.md, "Time accounts": the Zeitkonto counts the same work and break as
// the week. A correction of one part of a live session changes that part's own boundary; the rest
// of the session keeps its time, and the corrected boundary meets its neighbours.

const ownProcess = inOwnPeriodProcess(import.meta.path);
const { buildPayrollExportRows } = await import('./payroll-export-rows');

const WIDE = { start: '2026-11-05', end: '2026-11-10', endExclusive: '2026-11-11' };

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
      [
        'the last work deleted: the shift ends where its break began',
        corrected(day, segmentDeletion('day-2')),
        180,
        0,
      ],
      [
        'the final break deleted: the shift ends where it began',
        corrected({ segments: day.segments.slice(0, 2), applications: [] }, segmentDeletion('day-1')),
        180,
        0,
      ],
      [
        'the drive between a break and a switch deleted: the time after the switch stays',
        corrected(driveDay, segmentDeletion('drive-3')),
        270,
        0,
      ],
      [
        'the last work deleted, then the end that stays moved',
        corrected(day, segmentDeletion('day-2'), again(1, at('10:20'))),
        200,
        0,
      ],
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
      const prepared = await prepareLiveTime(time);
      expect({ work: prepared.work, rest: prepared.rest, blocked: prepared.blocked }).toEqual({
        work: work * 60,
        rest: rest * 60,
        blocked: [],
      });
    });

    test('any accepted edits: the same work and break as the week, and nothing blocks the close', async () => {
      await fc.assert(
        fc.asyncProperty(
          withAddedTime(liveTimeArbitrary({ minLength: 0, maxLength: 3 }), [WORK, PAUSE, DRIVE]),
          liveTimeWindowArbitrary,
          async (time, days) => {
            const { work, rest, blocked, repeatedSources } = await prepareLiveTime(time, days);
            expect({ work, rest, blocked }).toEqual({ ...weekSeconds(time, days), blocked: [] });
            expect(repeatedSources).toEqual([]);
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
            const { work, rest, blocked } = await prepareLiveTime(time, days);
            expect({ work, rest }).toEqual(weekSeconds(time, days));
            // The preparation reads from the day before the period on.
            const read = { ...days, start: addLocalDays(days.start, -1) };
            const missesEnd = weekMissesEnd(time, read);
            expect(blocked).toEqual(missesEnd ? ['missing_clock'] : []);
          },
        ),
      );
    });

    test('older break starts and ends that wait or were refused: the approved entries count as in the week, or a missing end blocks', async () => {
      const status = fc.constantFrom('approved' as const, 'pending' as const, 'rejected' as const);
      const shift = fc.record({
        minutes: fc.uniqueArray(fc.integer({ min: 0, max: 24 * 60 }), { minLength: 6, maxLength: 6 }),
        breaks: fc.tuple(status, status, status, status),
      });
      await fc.assert(
        fc.asyncProperty(shift, async ({ minutes, breaks }) => {
          const shiftOf = [
            ['clock_in', 'approved'],
            ['break_start', breaks[0]],
            ['break_end', breaks[1]],
            ['break_start', breaks[2]],
            ['break_end', breaks[3]],
            ['clock_out', 'approved'],
          ] as const;
          const instants = minutes.toSorted((a, b) => a - b).map((minute) => at('00:00') + minute * 60_000);
          const entries = olderTime(shiftOf.map(([type], index) => [type, instants[index] ?? 0])).map(
            (entry, index) => ({ ...entry, status: shiftOf[index]?.[1] ?? ('approved' as const) }),
          );
          const approved = {
            ...day,
            segments: [],
            older: entries.filter((entry) => entry.status === 'approved'),
          };
          const { work, rest, blocked } = await prepareLiveTime({ ...approved, older: entries });
          expect({ work, rest }).toEqual(weekSeconds(approved, DAYS));
          expect(blocked).toEqual([
            ...(weekMissesEnd(approved, DAYS) ? ['missing_clock'] : []),
            ...(breaks.includes('pending') ? ['pending_time'] : []),
          ]);
        }),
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
        const prepared = await prepareLiveTime(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, blocked]);
      },
    );

    const own = { userId: LIVE_USER, employeeRecordId: LIVE_RECORD };
    const asWork = { ...own, activity: WORK, jobId: JOB };
    const asBreak = { ...own, activity: PAUSE, activityKind: 'break' as const };
    const segment = (id: string) => [{ kind: 'canonical_segment' as const, id, version: 'v1' }];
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
      // Stored, not submitted: a correction that takes an ended shift's end can be older than its refusal.
      [
        'a corrected end moves past an older clock-in: the work that lost its end blocks',
        storeCorrection(
          { ...morning, older: olderTime([['clock_in', at('11:00')]]) },
          [
            correctionFact('on', 'break_end', at('10:30'), asWork),
            correctionFact('out', 'clock_out', at('15:00'), asWork),
          ],
          segment('morning-2'),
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
        const prepared = await prepareLiveTime(time);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, rest, blocked]);
      },
    );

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
        const prepared = await prepareLiveTime(time);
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
        const prepared = await prepareLiveTime(time);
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
      const prepared = await prepareLiveTime(time);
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
        // Stored, not submitted: the deletion takes the end of an ended shift.
        (current) => storeDeletion(current, 'early-3'),
      );
      expect(weekSeconds(time, DAYS)).toEqual({ work: 250 * 60, rest: 110 * 60 });
      const prepared = await prepareLiveTime(time);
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
        const prepared = await prepareLiveTime({ segments: [], older, applications: [] }, days);
        expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([work, 0, blocked]);
      },
    );

    test.each([
      ['of the person', LIVE_USER],
      ['of a person who lost the login since', null],
    ])('a break %s, corrected while it ran, ends where the session ended', async (_who, userId) => {
      const segments = [
        ...liveSession('early', at('07:00'), [
          { activity: WORK, until: at('10:00') },
          { activity: PAUSE, until: at('10:30') },
        ]),
        ...liveSession('later', at('16:00'), [
          { activity: WORK, until: at('17:00') },
          { activity: PAUSE, until: at('17:15') },
          { activity: WORK, until: at('18:00') },
        ]),
      ];
      const time = storeCorrection(
        { segments, applications: [] },
        [correctionFact('start', 'break_start', at('10:05'), asBreak)],
        segment('early-1'),
      );
      expect(weekSeconds(time, DAYS)).toEqual({ work: 290 * 60, rest: 40 * 60 });
      const prepared = await prepareLiveTime(time, DAYS, { userId });
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([290, 40, []]);
    });

    test('a break deleted while it ran, and work went on: the work before it has no end, and that blocks', async () => {
      const time = storeDeletion(day, 'day-1');
      expect(weekSeconds(time, DAYS)).toEqual({ work: 270 * 60, rest: 0 });
      const prepared = await prepareLiveTime(time);
      expect([prepared.work / 60, prepared.rest / 60, prepared.blocked]).toEqual([270, 0, ['missing_clock']]);
    });

    test('a night shift over the end of the period counts on both sides after its correction', async () => {
      const shift: LiveTime = {
        segments: liveSession('shift', at('20:00'), [{ activity: WORK, until: at('04:00', 1) }]),
        applications: [],
      };
      const time = corrected(shift, segmentEdit('shift-0', 'clock_out', at('04:10', 1)));
      const before = await prepareLiveTime(time, {
        start: '2026-11-05',
        end: '2026-11-06',
        endExclusive: '2026-11-07',
      });
      const after = await prepareLiveTime(time, {
        start: '2026-11-07',
        end: '2026-11-08',
        endExclusive: '2026-11-09',
      });
      expect([before.work / 60, before.blocked, after.work / 60, after.blocked]).toEqual([240, [], 250, []]);
    });

    test('a correction on the last day of a month blocks nothing in the next one', async () => {
      const time = corrected(day, segmentEdit('day-0', 'clock_in', at('06:50')));
      const next = await prepareLiveTime(time, {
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
      const prepared = await prepareLiveTime(time);
      expect([prepared.work / 60, prepared.blocked]).toEqual([370, []]);
    });

    test('corrected time of a person whose account was deleted still counts', async () => {
      const time = corrected(day, segmentEdit('day-2', 'clock_out', at('15:10')));
      const prepared = await prepareLiveTime(time, DAYS, { userId: null });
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
      const prepared = await prepareLiveTime({ segments: [], applications: [] }, DAYS, { rows });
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
        const { blocked } = await prepareLiveTime(time, DAYS, { rows: { time_sessions } });
        expect(blocked).toContain('open_session');
      },
    );

    test('the payroll export of the month carries the corrected minutes on their job', async () => {
      const time = corrected(
        day,
        segmentEdit('day-0', 'clock_in', at('06:50')),
        segmentEdit('day-1', 'break_start', at('10:10')),
      );
      const { result } = await prepareLiveTime(time);
      const { valueRows, allocationRows } = buildPayrollExportRows(payrollSourcesOf(result), {
        period_start_date: DAYS.start,
        period_end_date: DAYS.end,
      });
      const worked = allocationRows.filter(({ activityKind }) => activityKind === 'work');
      expect(worked.map((row) => [row.sourceReference, row.creditedMinutes, row.jobNumber])).toEqual([
        ['correction_application:application0:day-0:0', 200, 'A-1'],
        ['time_segment:day-2', 270, 'A-1'],
      ]);
      const credited = valueRows.filter(({ valueKind }) => valueKind === 'credited_activity');
      expect(credited.reduce((sum, { minutes }) => sum + minutes, 0)).toBe(470);
    });

    const added = (...pieces: Parameters<typeof addTime>[2]) =>
      corrected({ segments: [], applications: [] }, (time) => addTime(time, at('07:00'), pieces));
    test.each([
      [
        'work, a break and work again',
        added(
          { activity: WORK, until: at('09:00') },
          { activity: PAUSE, until: at('09:30') },
          { activity: WORK, until: at('12:00') },
        ),
        [
          [120, 'A-1'],
          [150, 'A-1'],
        ],
      ],
      [
        'work split onto two jobs',
        added(
          { activity: WORK, until: at('09:00') },
          { activity: { kind: 'work', allocationKind: 'job', jobId: OTHER_JOB }, until: at('12:00') },
        ),
        [
          [120, 'A-1'],
          [180, 'A-2'],
        ],
      ],
    ])('one correction with %s: each part is a source of its own', async (_name, time, parts) => {
      const { result, repeatedSources } = await prepareLiveTime(time);
      expect(repeatedSources).toEqual([]);
      const { allocationRows } = buildPayrollExportRows(payrollSourcesOf(result), {
        period_start_date: DAYS.start,
        period_end_date: DAYS.end,
      });
      const worked = allocationRows.filter(({ activityKind }) => activityKind === 'work');
      expect(worked.map((row) => [row.creditedMinutes, row.jobNumber])).toEqual(parts);
      expect(new Set(worked.map(({ sourceReference }) => sourceReference)).size).toBe(parts.length);
    });

    const breakUntilMidnight: LiveTime = {
      segments: liveSession('session0', at('22:00'), [
        { activity: WORK, until: at('23:30') },
        { activity: PAUSE, until: at('00:00', 1) },
        { activity: WORK, until: at('02:00', 1) },
      ]),
      applications: [],
    };
    test('without its last part a shift ends where the break before it began, in every view', async () => {
      await fc.assert(
        fc.asyncProperty(liveTimeArbitrary({ minLength: 0, maxLength: 0 }), async (recorded) => {
          const shift = recorded.segments.filter(({ sessionId }) => sessionId === 'session0');
          const time = deleteSegment(recorded, shift.at(-1)?.id ?? '');
          // A shift with no other work goes whole, by another rule.
          fc.pre(time !== null && shift.length > 1);
          const kept = shift.slice(0, -1);
          const pause = kept.at(-1);
          // A break that ended at midnight closed its day already, so it stays.
          const endedAtMidnight = [1, 2, 3, 4].some(
            (offset) => Date.parse(pause?.endedAt ?? '') === at('00:00', offset),
          );
          if (pause?.kind === 'break' && !endedAtMidnight) kept.pop();
          const left = [...kept, ...recorded.segments.filter((segment) => !shift.includes(segment))];
          const expected = weekSeconds({ segments: left, applications: [] }, WIDE);

          expect(weekSeconds(time, WIDE)).toEqual(expected);
          const { work, rest, blocked } = await prepareLiveTime(time, WIDE);
          expect({ work, rest, blocked }).toEqual({ ...expected, blocked: [] });
          // What the office's Mitarbeiter list reads of each day.
          const statuses = [0, 1, 2, 3, 4, 5].map((offset) => {
            const start = addLocalDays(WIDE.start, offset);
            const entries = weekEntries(time, { start, endExclusive: addLocalDays(start, 1) });
            return memberStatusOf(entries, getDefaultTimeTrackingSettings(PERIOD_ORGANIZATION), start);
          });
          expect(statuses.map(({ status }) => status)).toEqual(statuses.map(() => 'clocked_out'));
          expect(statuses.reduce((sum, { todayMinutes }) => sum + todayMinutes * 60, 0)).toBe(work + rest);
        }),
        { examples: [[breakUntilMidnight]] },
      );
    });

    test('live time without a correction: one source per segment, with its own times', async () => {
      await fc.assert(
        fc.asyncProperty(liveTimeArbitrary({ minLength: 0, maxLength: 0 }), async (time) => {
          const { result, work, rest, blocked, repeatedSources } = await prepareLiveTime(time, WIDE);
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
          // Time over midnight has a row on each of its days, and only one there.
          expect(repeatedSources).toEqual([]);
        }),
      );
    });
  });
