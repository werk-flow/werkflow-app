import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const CONFLICT = 'correction_timeline_conflict';
const AHEAD = 'future_timestamp';
const TOO_OLD = ['recorded_time_too_old', true];

/** The answer of a case and its minutes, which the week and the Zeitkonto count alike. */
const counted = (answer: unknown, work: number, pause: number, blockedBy: string[] = []) => ({
  answer,
  week: { work, break: pause },
  zeitkonto: { work, break: pause },
  blockedBy,
});
const missesEnd = (answer: unknown, work: number, pause: number) =>
  counted(answer, work, pause, ['missing_clock']);

/** Each added end counts the 30 minutes after its break; the month stays blocked until the last one. */
const repairedInTurn = (ends: readonly string[]) =>
  ends.map((_, index) => {
    const work = 60 * (ends.length + 1) + 30 * (index + 1);
    return ['approved', work, work, index === ends.length - 1 ? '' : 'missing_clock'];
  });
const ORDERS = [
  ['06:00'],
  ['06:00', '10:00'],
  ['10:00', '06:00'],
  ['06:00', '10:00', '14:00'],
  ['06:00', '14:00', '10:00'],
  ['10:00', '06:00', '14:00'],
  ['10:00', '14:00', '06:00'],
  ['14:00', '06:00', '10:00'],
  ['14:00', '10:00', '06:00'],
];

// docs/features/time-tracking.md: time added to a day never starts inside time recorded there, and a
// start without its end counts nothing and blocks the month.
test('new time goes back at most ten years and counts alike in the week and the Zeitkonto or blocks the month', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-added-to-recorded-day.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    results: {
      'added inside running work after a break': counted(CONFLICT, 510, 30),
      'added inside a running break': counted(CONFLICT, 120, 420),
      'added inside a clocked break': counted(CONFLICT, 510, 30),
      'added inside the break of an older day': counted(CONFLICT, 210, 30),
      'a start alone on a past day': missesEnd('approved', 240, 0),
      'added after a forgotten end of an older day': missesEnd(CONFLICT, 120, 30),
      'the forgotten end added': counted('approved', 210, 30),
      'by hand inside running work': counted('pair_overlaps_work', 510, 30),
      'by hand inside ended work': counted('pair_overlaps_work', 510, 30),
      'by hand inside ended work, by the office': counted('pair_overlaps_work', 510, 30),
      'by hand inside a clocked break': counted('pair_overlaps_break', 510, 30),
      'by hand, a clock-out alone inside running work': counted(
        'sequence_clock_out_while_clocked_out',
        540,
        0,
      ),
      'a stored break inside clocked work': counted(CONFLICT, 540, 0),
      'a stored break inside running work': counted(CONFLICT, 540, 0),
      'a stored end of a running break': counted(CONFLICT, 120, 420),
      'a stored break inside older work': counted('approved', 510, 30),
      'by hand from midnight, after an evening clocked until midnight': counted('approved', 360, 0),
      'by hand from midnight, after an evening entered until midnight': counted('approved', 360, 0),
      'by hand from midnight, after an evening corrected until midnight': counted(
        ['approved', 'approved'],
        360,
        0,
      ),
      'by hand after midnight, inside a shift that runs over it and after its end': counted(
        ['pair_overlaps_work', CONFLICT, 'pair_overlaps_work', CONFLICT],
        240,
        0,
      ),
      'an admin enters afternoon work before a break that stays open': counted(
        { presence: 450, break: 0, status: 'on_break', since: '12:00', liveWork: 450, liveBreak: 250 },
        450,
        0,
        ['open_session'],
      ),
      'a manual shift ends while the worker is still working': counted(
        { presence: 210, break: 0, status: 'working', since: '08:00', liveWork: 700, liveBreak: 0 },
        210,
        0,
        ['open_session'],
      ),
      'the worker resumes after the manual shift ends': counted(
        { presence: 695, break: 245, status: 'working', since: '16:05', liveWork: 455, liveBreak: 245 },
        450,
        245,
        ['open_session', 'overlap'],
      ),
      'the worker starts a break after the manual shift ends': {
        ...counted(
          { presence: 210, break: 0, status: 'on_break', since: '16:05', liveWork: 210, liveBreak: 5 },
          210,
          0,
          ['open_session', 'overlap'],
        ),
        zeitkonto: { work: 695, break: 0 },
      },
      'a normal clock-out ends the member’s live day': counted('clocked_out', 510, 30),
      'a break ends at its own clock-out despite the manual shift starting inside it': {
        ...counted({ memberBreak: 180, clockBreak: 180 }, 240, 180, ['overlap']),
        zeitkonto: { work: 450, break: 180 },
      },
      'a break ends when work resumes despite the manual shift starting inside it': {
        ...counted({ memberBreak: 180, clockBreak: 180 }, 270, 180, ['overlap']),
        zeitkonto: { work: 480, break: 180 },
      },
      'the office adds a shift after work that followed an unpaired break': missesEnd('accepted', 510, 0),
      'by hand beside clocked work': counted('approved', 570, 30),
      'by hand, where the office gave the work to a colleague: the person, then the colleague': counted(
        ['approved', 'pair_overlaps_work'],
        120,
        0,
      ),
      'by hand, filed before this rule, over clocked work': counted([CONFLICT, 'rejected'], 510, 30),
      // The database function saves the decision without a second look at clocked time; the finding does.
      'by hand, over work clocked between the check and the approval': {
        ...counted('approved', 30, 0, ['overlap']),
        zeitkonto: { work: 150, break: 0 },
      },
      'a clock-out by hand rejected after later time was approved': missesEnd(
        ['approved', 'rejected'],
        180,
        30,
      ),
      'the same without a break': missesEnd(['approved', 'rejected'], 60, 0),
      'the resumed block deleted in the calendar': counted('deleted', 180, 30),
      'an older start left open the day before': missesEnd(null, 60, 0),
      'a faulty day': missesEnd(null, 180, 30),
      'a faulty day, its later work ends later': missesEnd('approved', 210, 30),
      'a faulty day, its start earlier': missesEnd('approved', 210, 30),
      'a faulty day, other time added': missesEnd('approved', 240, 30),
      'a faulty day, time added before its later work: the fault moves': missesEnd('approved', 240, 30),
      'a faulty day, its later work deleted, then its end added': counted(['approved', 'approved'], 210, 30),
      'the pair of the former clock': counted(null, 210, 30),
      'the pair of the former clock, its break end alone': counted(CONFLICT, 210, 30),
      'the pair of the former clock, its second start deleted first': counted(
        ['approved', 'approved'],
        195,
        45,
      ),
      'work added at an older break end': counted('approved', 210, 30),
      'work added at an older break end, and deleted again': missesEnd(['approved', 'approved'], 120, 30),
      'work added at an older break end, and the break end moved the long way': counted(
        ['approved', CONFLICT, 'approved', 'approved', 'approved'],
        195,
        45,
      ),
    },
    repairs: Object.fromEntries(ORDERS.map((ends) => [ends.join(' '), repairedInTurn(ends)])),
    age: {
      'manual start': TOO_OLD,
      'short year': TOO_OLD,
      'one millisecond before Berlin midnight': TOO_OLD,
      'moving a block': TOO_OLD,
      'new break in old work': TOO_OLD,
      'added time': TOO_OLD,
      'missed clock on the phone': ['invalid', true],
      'edited time': TOO_OLD,
      'calendar move': TOO_OLD,
      'Berlin midnight': 'saved',
      'leap day clamps to February 28': 'saved',
      'move forward': 'saved',
      'keep old block start with another offset': 'saved',
      'delete old block': 'deleted',
      'keep old instant with another offset': 'accepted',
    },
    ahead: {
      'later that day': { web: AHEAD, phone: 'invalid', early: AHEAD, later: 'approved' },
      'five minutes ahead': { web: 'accepted', phone: 'accepted', early: 'approved', later: 'approved' },
      'more than five minutes ahead': { web: AHEAD, phone: 'invalid', early: AHEAD, later: 'approved' },
      'beside running work, within the tolerance': CONFLICT,
      'a kept end that is still to come': 'approved',
    },
  });
});
