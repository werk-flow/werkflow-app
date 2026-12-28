// Real block saves over the in-memory database, with independent billing, week and period reads.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { correct, enter, save, work } from './entered-day-world';
import {
  at,
  boundary,
  goTo,
  jobId,
  jobMinutes,
  minutes,
  otherJobId,
  rowsOf,
  startCase,
  world,
} from './running-time-correction-world';

function begin() {
  startCase();
  goTo('42:00');
}
async function counted() {
  const jobs = [(await jobMinutes(jobId)).billing, (await jobMinutes(otherJobId)).billing];
  const { week, zeitkonto } = await minutes();
  return { jobs, week, zeitkonto };
}

async function refused(
  ids: string[],
  edits: [string, string | { entryType: 'break_start' } | { entryType: 'clock_out'; jobId: null }][],
  reason = 'block_changes_other_time',
  breaks: Pick<Parameters<typeof save>[1], 'removedIds' | 'addedBreaks'> = {},
) {
  const changes = edits.map(([id, edit]) =>
    typeof edit === 'string' ? { id, timestamp: at(edit) } : { id, ...edit },
  );
  const rows = structuredClone(rowsOf('time_entries'));
  const before = await counted();
  world.rpcCalls.length = 0;
  const result = await save(ids, { changes, ...breaks });
  assert.equal(result, reason, JSON.stringify(changes));
  assert.ok(!world.rpcCalls.some((call) => call.name === 'save_time_entry_block'));
  assert.deepEqual(rowsOf('time_entries'), rows);
  assert.deepEqual(await counted(), before);
}

// Removing an earlier break cannot turn a running break's start into a clock-out.
begin();
goTo('12:30');
const firstStart = enter('clock_in', '08:00', jobId);
const pauseStart = enter('break_start', '09:00');
const pauseEnd = enter('break_end', '09:15', jobId);
const earlier = [pauseStart, pauseEnd];
const running = enter('break_start', '12:00');
const blockWithBreak = [firstStart, ...earlier, running];
const close = { entryType: 'clock_out', jobId: null } as const;
await refused(blockWithBreak, [[running, close]], 'invalid_input', { removedIds: earlier });
// The earlier break ends inside the block, even when both breaks are removed.
await refused(blockWithBreak, [[pauseEnd, close]], 'invalid_input', { removedIds: [pauseStart, running] });

// An existing clock-out can still move while the earlier break is removed.
const finish = enter('clock_out', '12:15');
const changes = [{ id: finish, entryType: 'clock_out' as const, timestamp: at('12:20') }];
assert.equal(await save([...blockWithBreak, finish], { changes, removedIds: earlier }), 'saved');
assert.equal(rowsOf('time_entries').find(({ id }) => id === finish)?.timestamp, at('12:20'));

for (const remove of [true, false]) {
  begin();
  enter('clock_in', '08:00', jobId);
  const start = enter('clock_in', '12:00', otherJobId);
  const pause = [enter('break_start', '13:00'), enter('break_end', '13:30', otherJobId)];
  await refused(
    [start, ...pause, enter('clock_out', '16:00')],
    [[start, '07:00']],
    'block_changes_other_time',
    {
      removedIds: remove ? pause : [],
    },
  );

  begin();
  const first = enter('clock_in', '08:00', jobId);
  const early = [enter('break_start', '09:00'), enter('break_end', '09:15', jobId)];
  const late = enter('break_start', '12:00');
  const shared = enter('break_end', '12:30', otherJobId);
  const block = [first, ...early, late, shared];
  const end = enter('clock_out', '16:00');
  await refused(block, [[shared, '13:30']], 'block_moves_shared_break_end', {
    removedIds: remove ? early : [],
  });
  if (!remove) {
    await refused(block, [[shared, '15:59']], 'block_moves_shared_break_end');
    await refused([shared, end], [[shared, '13:30']], 'block_moves_shared_break_end');
    goTo('15:00');
    await refused(block, [[shared, '13:30']], 'block_moves_shared_break_end');
    // A pending boundary appears in the week but cannot be corrected as approved time.
    goTo('42:00');
    for (const row of rowsOf('time_entries')) if (row.id === shared) row.status = 'pending';
    await refused(block, [[shared, '13:30']], 'block_changes_other_time');
  }
}

for (const trailing of [true, false]) {
  begin();
  enter('clock_in', '06:00', jobId);
  const [start, end] = work('11:00', '12:00', otherJobId);
  if (!trailing) work('14:00', '16:00', jobId);
  await refused([start, end], [[end, '08:00']]);
  if (trailing) {
    // No other minutes change when the last clock-out turns into an open break.
    await refused([start, end], [[end, { entryType: 'break_start' }]], 'invalid_input');
  } else {
    await refused([start, end], [[start, '05:00']], 'block_changes_other_time');
    assert.equal(await save([start, end], { changes: [{ id: end, timestamp: at('12:15') }] }), 'saved');
    await correct(null, {
      kind: 'missed_clock',
      proposedFacts: [boundary('clock_out', '08:00', { activityKind: 'work' })],
    });
    assert.deepEqual(await counted(), {
      jobs: [240, 75],
      week: { work: 315, break: 0 },
      zeitkonto: { work: 315, break: 0 },
    });
  }
}

// A separate clock-in moved to the break end resumes the shift and still has its clock-out.
begin();
enter('clock_in', '08:00', jobId);
enter('break_start', '12:00');
enter('break_end', '12:30', jobId);
const resumed = work('13:00', '16:00', otherJobId);
assert.equal(await save(resumed, { changes: [{ id: resumed[0], timestamp: at('12:30') }] }), 'saved');
assert.deepEqual(await counted(), {
  jobs: [240, 210],
  week: { work: 450, break: 30 },
  zeitkonto: { work: 450, break: 30 },
});

// Moving the afternoon block to tomorrow keeps the 90 minutes that started at the break end today.
begin();
enter('clock_in', '08:00', jobId);
enter('break_start', '10:00');
enter('break_end', '10:30', otherJobId);
enter('clock_out', '12:00');
const afternoon = work('13:00', '16:00', otherJobId);
const beforeMove = await counted();
assert.deepEqual(beforeMove.jobs, [120, 270]);
const tomorrow = [
  { id: afternoon[0], timestamp: at('37:00') },
  { id: afternoon[1], timestamp: at('40:00') },
];
assert.equal(await save(afternoon, { changes: tomorrow }), 'saved');
for (const { id, timestamp } of tomorrow)
  assert.equal(rowsOf('time_entries').find((row) => row.id === id)?.timestamp, timestamp);
assert.deepEqual(await counted(), beforeMove, 'moving the afternoon block keeps the morning work on its job');

begin();
enter('clock_in', '08:00', jobId);
const pending = work('12:00', '16:00', otherJobId);
for (const row of rowsOf('time_entries')) if (row.id === pending[0]) row.status = 'pending';
assert.equal((await counted()).zeitkonto.work, 480);
// The week shows an unfinished start, but only the approved pairing changes.
await refused(pending, [[pending[1], '17:00']], 'block_changes_other_time');
// A new break would interrupt B in the week but take 30 minutes from A in the Zeitkonto.
await refused(pending, [], 'block_changes_other_time', {
  addedBreaks: [{ start: at('13:00'), end: at('13:30') }],
});

begin();
enter('clock_in', '20:00', jobId);
const evening = work('22:00', '23:00', otherJobId);
enter('clock_out', '26:00');
// The clock-out after midnight ends no time of the day before, so the first start gains nothing.
const beforeEvening = await counted();
const morning = [
  { id: evening[0], timestamp: at('08:00') },
  { id: evening[1], timestamp: at('09:00') },
];
assert.equal(await save(evening, { changes: morning }), 'saved');
assert.deepEqual(await counted(), beforeEvening);

// Draw a day containing an earlier, possibly unfinished shift or a shared break.
// Pair the other starts ourselves, by their next mark. The oracle reads only stored rows.
function otherStretches(ids: string[]) {
  const ordered = rowsOf('time_entries').toSorted((a, b) =>
    String(a.timestamp).localeCompare(String(b.timestamp)),
  );
  return ids.map((id) => {
    const index = ordered.findIndex((row) => row.id === id);
    const start = ordered[index];
    const next = ordered[index + 1];
    assert.ok(start);
    return [
      start.timestamp,
      start.job_id,
      start.entry_type,
      next?.entry_type === 'clock_in' ? null : next?.timestamp,
    ];
  });
}
const time = (minute: number) =>
  [Math.floor(minute / 60), minute % 60].map((value) => String(value).padStart(2, '0')).join(':');
const example = {
  shared: true,
  complete: true,
  sameJob: false,
  remove: false,
  minute: 810,
  midnight: true,
  later: false,
};
await fc.assert(
  fc.asyncProperty(
    fc.record({
      shared: fc.boolean(),
      complete: fc.boolean(),
      sameJob: fc.boolean(),
      remove: fc.boolean(),
      minute: fc.integer({ min: 60, max: 940 }),
      midnight: fc.boolean(),
      later: fc.boolean(),
    }),
    async ({ shared, complete, sameJob, remove, minute, midnight, later }) => {
      begin();
      goTo('54:00');
      const first = enter('clock_in', '06:00', jobId);
      if (!shared && complete) enter('clock_out', '08:00');
      const job = sameJob && !shared ? jobId : otherJobId;
      const start = shared ? first : enter('clock_in', '10:00', job);
      const pause = [enter('break_start', '11:00'), enter('break_end', '11:30', shared ? jobId : job)];
      const last = shared ? [enter('break_start', '12:00')] : [];
      const moved = shared ? enter('break_end', '12:30', job) : start;
      const end = enter('clock_out', midnight ? '24:00' : '16:00');
      const ids = shared ? [start, ...pause, ...last, moved] : [start, ...pause, end];
      const others = [
        shared ? moved : first,
        enter('clock_in', '26:00', jobId),
        enter('break_start', '27:00'),
        enter('break_end', '27:15', jobId),
      ];
      enter('clock_out', '28:00');
      const before = otherStretches(others);
      const changes =
        later && !shared
          ? ids
              .filter((id) => !remove || !pause.includes(id))
              .map((id) => {
                const row = rowsOf('time_entries').find((entry) => entry.id === id);
                return {
                  id,
                  timestamp: new Date(Date.parse(String(row?.timestamp)) + 86400000).toISOString(),
                };
              })
          : [{ id: moved, timestamp: at(time(minute)) }];
      const result = await save(ids, { changes, removedIds: remove ? pause : [] });
      if (result === 'saved') assert.deepEqual(otherStretches(others), before);
      if (!shared && (later || (minute > 480 && minute < 660))) assert.equal(result, 'saved');
    },
  ),
  {
    examples: [
      [example],
      [{ ...example, shared: false, complete: false, sameJob: true, remove: true, minute: 300 }],
      [{ ...example, shared: false, later: true }],
    ],
  },
);
