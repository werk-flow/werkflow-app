// Direct changes of entered time: on a day that approved corrections changed
// (werk-flow/werkflow-planning#1188 and #1227), beside a block that lacks its end, and of a break that
// another block or a clock-out ends (werk-flow/werkflow-planning#1354), in the world of running-time-correction-world.ts: the
// calendar's save and deletion of a block, through the real actions. Prints the answer and
// the minutes of every case as JSON.
import assert from 'node:assert/strict';
import { correct, enter, move, remove, save, storeForBlock, work } from './entered-day-world';
import {
  adminRecordId,
  at,
  boundary,
  clock,
  correctListed,
  correct as approveCorrection,
  goTo,
  jobId,
  jobMinutes,
  minutes,
  otherJobId,
  readClock,
  rowsOf,
  startCase,
} from './running-time-correction-world';

const saveTime = (id: string, time: string) => save([id], { changes: [{ id, timestamp: at(time) }] });
const saveBlock = ([start, end]: [string, string], from: string, until: string) =>
  save([start, end], {
    changes: [
      { id: start, timestamp: at(from) },
      { id: end, timestamp: at(until) },
    ],
  });
const addBreak = (id: string, from: string, until: string) =>
  save([id], { addedBreaks: [{ start: at(from), end: at(until) }] });

/** Work from 08:00 to 12:00 whose start a correction moved to 09:00. */
const startCorrected = async () => {
  const [start, end] = work('08:00', '12:00');
  await move(start, 'clock_in', '09:00');
  return { start, end };
};
/** Work from 05:00 to 07:00, and later work from 08:00 to 12:00 that corrections moved to 13:00 until 17:00. */
const laterWorkMoved = async () => {
  const early = work('05:00', '07:00');
  const [start, end] = work('08:00', '12:00');
  await move(end, 'clock_out', '17:00');
  await move(start, 'clock_in', '13:00');
  return early;
};
/**
 * Clocked work from 09:30 to 10:30, later work that a correction moved from 08:00 to 13:00, and the
 * end of other work that a save already moved from 07:00 into the old place, at 08:30.
 */
const inOldPlaceBesideClockedWork = async () => {
  await clock('09:30', 'start', 'work');
  await clock('10:30', 'end');
  const [, end] = work('05:00', '07:00');
  storeForBlock('edit', work('08:00', '12:00'), [
    boundary('clock_in', '13:00'),
    boundary('clock_out', '17:00'),
  ]);
  assert.equal(await saveTime(end, '08:30'), 'saved');
  return end;
};
/** Work from 08:00 to 16:00 whose break from 12:00 to 12:30 corrections moved to 10:00 until 10:30. */
const breakMoved = async () => {
  const start = enter('clock_in', '08:00');
  const [breakStart, breakEnd] = [enter('break_start', '12:00'), enter('break_end', '12:30')];
  enter('clock_out', '16:00');
  await move(breakStart, 'break_start', '10:00');
  await move(breakEnd, 'break_end', '10:30');
  return start;
};
/** Work from 08:00 to 14:00 whose break from 12:00 to 13:00 a correction made work. */
const breakMadeWork = async (): Promise<[string, string]> => {
  enter('clock_in', '08:00');
  const breakStart = enter('break_start', '12:00');
  const after: [string, string] = [enter('break_end', '13:00'), enter('clock_out', '14:00')];
  await correct(breakStart, {
    kind: 'reclassify',
    proposedFacts: [boundary('break_start', '12:00', { activityKind: 'work' })],
  });
  return after;
};
/** The day after it, 08:00 to 14:00 with an ordinary break from 12:00 to 13:00. */
const dayAfterBreakMadeWork = async () => {
  await breakMadeWork();
  const start = enter('clock_in', '32:00');
  const [breakStart, breakEnd] = [enter('break_start', '36:00'), enter('break_end', '37:00')];
  return { breakStart, breakEnd, block: [start, breakStart, breakEnd, enter('clock_out', '38:00')] };
};
/** The same day, once a second correction moved the start of the former break to 11:00. */
const breakMadeWorkAndMoved = async () => {
  const [, end] = await breakMadeWork();
  const start = { entryType: 'clock_in', at: '12:00' } as const;
  const answer = await correctListed('42:00', start, {
    kind: 'edit',
    proposedFacts: [boundary('break_start', '11:00')],
  });
  assert.equal(answer, 'approved');
  return end;
};
/** Work from 08:00 whose missing end a correction added at 12:00. */
const endAdded = async () => {
  const start = enter('clock_in', '08:00');
  await correct(null, {
    kind: 'missed_clock',
    proposedFacts: [boundary('clock_out', '12:00', { activityKind: 'work' })],
  });
  return start;
};
/**
 * Work from 00:00 with a break from 00:30 to 01:00 and a start of its own after it. A correction added
 * its missing end at 01:30, where clocked work starts.
 */
const endAddedAtClockedWork = async () => {
  await clock('01:30', 'start', 'work');
  await clock('03:00', 'end');
  enter('clock_in', '00:00');
  enter('break_start', '00:30');
  const breakEnd = enter('break_end', '01:00');
  const resumed = enter('clock_in', '01:00');
  await correct(null, {
    kind: 'missed_clock',
    proposedFacts: [boundary('clock_out', '01:30', { activityKind: 'work' })],
  });
  return { breakEnd, resumed };
};

/** Work from 04:00 to 06:00 and from 12:00 to 16:00, and between them a start at 08:00 that lacks its end. */
const startWithoutEnd = () => {
  work('04:00', '06:00');
  const start = enter('clock_in', '08:00');
  work('12:00', '16:00');
  return start;
};

/**
 * Entered work from 08:00 to 16:00, on a job up to its break from 12:00 to 12:30. Corrections move its start
 * to 08:01 and change that work once more, then a save moves the break to 09:00 until 09:30.
 */
async function breakEarlierAfter(
  change: Parameters<typeof correctListed>[2],
  resumeJob: string | null = null,
): Promise<string> {
  const start = enter('clock_in', '08:00', jobId);
  const pause: [string, string] = [enter('break_start', '12:00'), enter('break_end', '12:30', resumeJob)];
  enter('clock_out', '16:00');
  await move(start, 'clock_in', '08:01');
  const answer = await correctListed('42:00', { entryType: 'clock_in', at: '08:01' }, change);
  const saved = await saveBlock(pause, '09:00', '09:30');
  const { card, billing } = await jobMinutes(jobId);
  return `${answer}, ${saved}, on the job ${card} and ${billing}`;
}

const earlierCalloutBreak = (resumeJob: string | null) =>
  breakEarlierAfter(
    {
      kind: 'reclassify',
      proposedFacts: [boundary('clock_in', '08:01', { activityKind: 'callout' })],
    },
    resumeJob,
  );

/** An evening until midnight, as entered or as corrected, and work from 07:00 to 09:00 on the day after. */
const evenings = {
  'an end entered at midnight': async () => {
    work('20:00', '24:00');
    return work('31:00', '33:00');
  },
  'an end corrected to midnight': async () => {
    const [, end] = work('20:00', '23:00');
    await move(end, 'clock_out', '24:00');
    return work('31:00', '33:00');
  },
};

/** Running work from 20:00 as the calendar shows it at 21:00: its start alone. The end is recorded afterwards. */
const eveningEndedAt = async (end: string, deletedAt: string) => {
  goTo('21:00');
  const start = enter('clock_in', '20:00');
  enter('clock_out', end);
  goTo(deletedAt);
  return remove([start]);
};
/** Plays a change, and answers with it since when the person's own clock runs, before and after. */
const besideClock = async (change: () => Promise<string>) => {
  const { since: before } = (await readClock()).shows;
  const answer = await change();
  const { since: after } = (await readClock()).shows;
  return `${answer}, clock ${before} then ${after}`;
};
const removeToday = (ids: readonly string[], time = '17:00') => {
  goTo(time);
  return besideClock(() => remove(ids));
};
/** A live shift from 16:00, and entered work from 12:00 to 15:00 after a start at 08:00 without an end. */
const besideLiveShift = async (shiftEnd: string | null) => {
  await clock('16:00', 'start', 'work');
  if (shiftEnd) await clock(shiftEnd, 'end');
  enter('clock_in', '08:00', jobId);
  return work('12:00', '15:00', otherJobId);
};
/** Work on a job from 08:00, a break from 12:00, and work on another job from the break's end at 12:30. */
const sharedBreakEnd = (): [string, string, string] => [
  enter('clock_in', '08:00', jobId),
  enter('break_start', '12:00'),
  enter('break_end', '12:30', otherJobId),
];
/** Removes the break that ends the first block, as the details send it: its end becomes the clock-out. */
const removeLastBreak = (block: [string, string, string]) =>
  save(block, {
    removedIds: [block[1]],
    changes: [{ id: block[2], entryType: 'clock_out', jobId: null }],
  });

async function changeLaterWork(ended: boolean, action: 'move' | 'delete') {
  const early = enter('clock_in', '32:00');
  if (ended)
    await approveCorrection('36:30', {
      kind: 'missed_clock',
      source: null,
      proposedFacts: [boundary('clock_out', '33:30', { activityKind: 'work' })],
    });
  const block = work('34:00', '36:00');
  goTo('37:00');
  const before = (await readClock()).shows;
  const changes = block.map((id, i) => ({ id, timestamp: at(i === 0 ? '10:00' : '12:00') }));
  // Naming an unchanged earlier start cannot make it part of the moved block.
  if (!ended) assert.equal(await save([early, ...block], { changes }), 'invalid_input');
  const result = await (action === 'move' ? save(block, { changes }) : remove(block));
  const after = (await readClock()).shows;
  return `${result}, clock ${before.since} then ${after.since}, minutes ${before.presence} then ${after.presence}`;
}

const cases: Record<string, () => Promise<string>> = {
  'move after a missing end': () => changeLaterWork(false, 'move'),
  'move after an added end': () => changeLaterWork(true, 'move'),
  'delete after an added end': () => changeLaterWork(true, 'delete'),
  'start corrected, the end earlier': async () => saveTime((await startCorrected()).end, '11:00'),
  'start corrected, the end before it': async () => saveTime((await startCorrected()).end, '08:30'),
  'start corrected, the end on it': async () => saveTime((await startCorrected()).end, '09:00'),
  'start corrected, saved with the block': async () => {
    const { start, end } = await startCorrected();
    return save([start, end], { changes: [{ id: end, timestamp: at('11:00') }] });
  },
  'end corrected, the start on it': async () => {
    const [start, end] = work('08:00', '12:00');
    await move(end, 'clock_out', '11:00');
    return saveTime(start, '11:00');
  },
  'later work moved, other work in its old place': async () =>
    saveBlock(await laterWorkMoved(), '09:00', '11:00'),
  'later work moved, other work up to it': async () => saveBlock(await laterWorkMoved(), '11:00', '13:00'),
  'later work moved, other work on it': async () => saveBlock(await laterWorkMoved(), '14:00', '15:00'),
  'later work moved, other work in its old place made longer, over clocked work': async () =>
    saveTime(await inOldPlaceBesideClockedWork(), '10:00'),
  'later work moved, other work in its old place made longer, up to clocked work': async () =>
    saveTime(await inOldPlaceBesideClockedWork(), '09:30'),
  'later work moved, other work that ends before it starts': async () => {
    const [, end] = await laterWorkMoved();
    return saveTime(end, '04:00');
  },
  'later work deleted, other work in its place': async () => {
    const early = work('05:00', '07:00');
    storeForBlock('delete', work('08:00', '12:00'), []);
    return saveBlock(early, '09:00', '11:00');
  },
  'later work given to a colleague, other work in its place': async () => {
    const early = work('05:00', '07:00');
    storeForBlock('reassign', work('08:00', '12:00'), [
      boundary('clock_in', '08:00', { employeeRecordId: adminRecordId }),
      boundary('clock_out', '12:00', { employeeRecordId: adminRecordId }),
    ]);
    return saveBlock(early, '09:00', '11:00');
  },
  'break moved, a new one in its old place': async () => addBreak(await breakMoved(), '12:10', '12:20'),
  'break moved, a new one in it': async () => addBreak(await breakMoved(), '10:10', '10:20'),
  'break made work and moved, a new one in it': async () =>
    addBreak(await breakMadeWorkAndMoved(), '11:15', '11:30'),
  'break made work, a new one after it': async () => addBreak((await breakMadeWork())[1], '13:15', '13:30'),
  'break made work, other work in it': async () => {
    await breakMadeWork();
    return saveBlock(work('15:00', '16:00'), '12:15', '12:45');
  },
  'break made work, the work after it later': async () => saveBlock(await breakMadeWork(), '15:00', '16:00'),
  'break made work, its end removed': async () => {
    const [breakEnd, end] = await breakMadeWork();
    return save([breakEnd, end], { removedIds: [breakEnd] });
  },
  'break made work, the block after it deleted': async () => remove(await breakMadeWork()),
  'break made work, the block before it deleted': async () => {
    await breakMadeWork();
    const first = rowsOf('time_entries').find((row) => row.entry_type === 'clock_in');
    return remove([String(first?.id)]);
  },
  'break made work, the end of the work after it later': async () =>
    saveTime((await breakMadeWork())[1], '14:30'),
  'break made work, the break of the next day longer': async () => {
    const { block, breakEnd } = await dayAfterBreakMadeWork();
    return save(block, { changes: [{ id: breakEnd, timestamp: at('37:15') }] });
  },
  'break made work, the break of the next day removed': async () => {
    const { block, breakStart, breakEnd } = await dayAfterBreakMadeWork();
    return save(block, { removedIds: [breakStart, breakEnd] });
  },
  'missing end added, the start later': async () => saveTime(await endAdded(), '09:00'),
  'missing end added, the start after it': async () => saveTime(await endAdded(), '12:30'),
  'missing end added, the break and the start after it later': async () => {
    const { breakEnd, resumed } = await endAddedAtClockedWork();
    return saveBlock([breakEnd, resumed], '01:15', '01:15');
  },
  'missing end added, only the start after the break later': async () =>
    saveTime((await endAddedAtClockedWork()).resumed, '01:15'),
  'the end moved to midnight': async () => saveTime(work('20:00', '23:00')[1], '24:00'),
  'the end moved from midnight': async () => saveTime(work('20:00', '24:00')[1], '23:00'),
  // The break end starts work on another job, which the calendar shows as a block of its own.
  'running work deleted at its break end': async () => {
    goTo('14:00');
    enter('clock_in', '08:00');
    enter('break_start', '12:00');
    return remove([enter('break_end', '12:30', jobId)]);
  },
  'running work deleted at its break end, its start corrected': async () => {
    const start = enter('clock_in', '08:00');
    enter('break_start', '12:00');
    const breakEnd = enter('break_end', '12:30', jobId);
    await move(start, 'clock_in', '09:00');
    return remove([breakEnd]);
  },
  'running work deleted at its break end, its start added': async () => {
    enter('break_start', '12:00');
    const breakEnd = enter('break_end', '12:30', jobId);
    await correct(null, {
      kind: 'missed_clock',
      proposedFacts: [boundary('clock_in', '09:00', { activityKind: 'work' })],
    });
    return remove([breakEnd]);
  },
  ...Object.fromEntries(
    ['07:00', '11:00', '12:00', '13:00', '05:00', '31:00'].map((time) => [
      `a start without an end moved to ${time}`,
      async () => saveTime(startWithoutEnd(), time),
    ]),
  ),
  'running work deleted after its end was recorded': () => eveningEndedAt('24:00', '24:30'),
  'running work deleted with an end still to come': () => eveningEndedAt('23:00', '21:00'),
  'running work deleted with an end still to come at midnight': () => eveningEndedAt('24:00', '21:00'),
  "today's work deleted after a start without an end": () => {
    enter('clock_in', '08:00', jobId);
    return removeToday(work('12:00', '16:00', otherJobId));
  },
  'running work deleted after a start without an end': () => {
    enter('clock_in', '08:00', jobId);
    return removeToday([enter('clock_in', '12:00', otherJobId)]);
  },
  'work deleted between a start without an end and a finished live shift': async () =>
    removeToday(await besideLiveShift('17:00'), '18:00'),
  'work deleted between a start without an end and a running live shift': async () => {
    const answer = await removeToday(await besideLiveShift(null));
    await clock('18:00', 'end');
    return `${answer}, after the shift ${(await readClock()).shows.since}`;
  },
  'work deleted after a start that the calendar shows within an earlier block': () => {
    sharedBreakEnd();
    return removeToday(work('13:00', '16:00', otherJobId));
  },
  'work deleted after a start without an end that a correction moved': async () => {
    const start = enter('clock_in', '08:00', jobId);
    const block = work('13:00', '16:00', otherJobId);
    await move(start, 'clock_in', '09:00');
    return removeToday(block);
  },
  'work deleted whose break end starts running work, before a start still to come': () => {
    const block = sharedBreakEnd();
    enter('clock_in', '15:00', otherJobId);
    return removeToday(block, '13:00');
  },
  'running work deleted at its break end, before work still to come': () => {
    const [, , breakEnd] = sharedBreakEnd();
    work('15:00', '16:00', otherJobId);
    return removeToday([breakEnd], '13:00');
  },
  'a break removed whose end starts running work, before a start still to come': () => {
    const block = sharedBreakEnd();
    enter('clock_in', '15:00', otherJobId);
    goTo('13:00');
    return besideClock(() => removeLastBreak(block));
  },
  // The recorded clock stands still at 12:00; the work that counts runs from the break end.
  'a break removed whose end starts running work that only a correction shows, before a start still to come':
    () => {
      const block: [string, string, string] = [
        enter('clock_in', '05:00', jobId),
        enter('break_start', '06:00'),
        enter('break_end', '06:30', otherJobId),
      ];
      storeForBlock('delete', work('08:00', '12:00'), []);
      enter('clock_in', '15:00', otherJobId);
      goTo('13:00');
      return besideClock(() => removeLastBreak(block));
    },
  'a break removed within running work, before a start still to come': () => {
    const block = [
      enter('clock_in', '08:00', jobId),
      enter('break_start', '12:00'),
      enter('break_end', '12:30', jobId),
    ];
    enter('clock_in', '15:00', otherJobId);
    goTo('13:00');
    return besideClock(() => save(block, { removedIds: block.slice(1) }));
  },
  'work deleted whose break end the clock runs from, before running work that a correction moved there':
    async () => {
      const block = [
        enter('clock_in', '08:00', jobId),
        enter('break_start', '12:00'),
        enter('break_end', '12:30', jobId),
      ];
      await move(enter('clock_in', '32:00', otherJobId), 'clock_in', '12:30');
      return removeToday(block);
    },
  'a running break removed and another added': () => {
    const block = [enter('clock_in', '08:00', jobId), enter('break_start', '16:00')];
    goTo('17:00');
    const addedBreaks = [{ start: at('12:00'), end: at('12:30') }];
    return besideClock(() => save(block, { removedIds: block.slice(1), addedBreaks }));
  },
  ...Object.fromEntries(
    [otherJobId, null].map((job) => [
      `a break removed that ends at midnight with its work, ${job ? 'on another job' : 'without a job'}`,
      () => {
        const start = enter('clock_in', '20:00', jobId);
        const workBreak = [enter('break_start', '23:30'), enter('break_end', '24:00', job)];
        return save([start, ...workBreak, enter('clock_out', '24:00')], { removedIds: workBreak });
      },
    ]),
  ),
  "today's start without an end deleted before other work": () => {
    const start = enter('clock_in', '08:00', jobId);
    const [next] = work('12:00', '16:00', otherJobId);
    // The calendar closes such a block with the next start, which stays.
    return removeToday([start, next]);
  },
  "today's work deleted before running work": () => {
    const early = work('08:00', '10:00', jobId);
    enter('clock_in', '12:00', otherJobId);
    return removeToday(early);
  },
  'a break removed whose end starts other work': async () => {
    const block = sharedBreakEnd();
    enter('clock_out', '16:00');
    return removeLastBreak(block);
  },
  'a break removed whose end starts running work': async () => {
    goTo('17:00');
    return removeLastBreak(sharedBreakEnd());
  },
  'a break removed before work with its own start': async () => {
    const block: [string, string, string] = [
      enter('clock_in', '08:00', jobId),
      enter('break_start', '12:00'),
      enter('break_end', '12:30', jobId),
    ];
    work('13:00', '16:00', otherJobId);
    return removeLastBreak(block);
  },
  'a rejected start removed with a save': async () => {
    const block = work('08:00', '12:00');
    const rejected = enter('clock_in', '09:00');
    for (const row of rowsOf('time_entries')) if (row.id === rejected) row.status = 'rejected';
    const answer = await save([...block, rejected], { removedIds: [rejected] });
    return `${answer}, ${rowsOf('time_entries').length} entries`;
  },
  'a break removed that the clock-out closed': async () => {
    const start = enter('clock_in', '08:00');
    const breakStart = enter('break_start', '12:00');
    return save([start, breakStart, enter('clock_out', '12:30')], { removedIds: [breakStart] });
  },
  'a running break removed': async () => {
    const start = enter('clock_in', '08:00');
    const breakStart = enter('break_start', '16:00');
    goTo('17:00');
    return `${await save([start, breakStart], { removedIds: [breakStart] })}, clock ${(await readClock()).shows.since}`;
  },
  'an end made the end of a break': async () => {
    const { end } = await startCorrected();
    return save([end], { changes: [{ id: end, entryType: 'break_end' }] });
  },
  'the job of a corrected start': async () => {
    const { start } = await startCorrected();
    return save([start], { changes: [{ id: start, jobId }] });
  },
  'start before a break corrected and split, the break earlier': async () => {
    const times = ['08:01', '10:00', '10:00', '12:00'];
    return breakEarlierAfter({
      kind: 'split',
      proposedFacts: times.map((time, index) =>
        boundary(index % 2 ? 'clock_out' : 'clock_in', time, { jobId, activityKind: 'work' }),
      ),
    });
  },
  'start before a break corrected and on another job, the break earlier': async () =>
    breakEarlierAfter({
      kind: 'reallocate',
      proposedFacts: [boundary('clock_in', '08:01', { jobId: null })],
    }),
  'start before a break corrected and made a call-out, the break earlier': () => earlierCalloutBreak(null),
  'the same call-out with an internal break, the break earlier': () => earlierCalloutBreak(jobId),
};
for (const [evening, enterEvening] of Object.entries(evenings)) {
  cases[`${evening}, the next day's start earlier`] = async () =>
    saveTime((await enterEvening())[0], '30:00');
  cases[`${evening}, only the next day's job`] = async () => {
    const [start, end] = await enterEvening();
    return save([start, end], { changes: [{ id: start, jobId: otherJobId }] });
  };
  cases[`${evening}, a new break on the next day`] = async () =>
    addBreak((await enterEvening())[0], '31:30', '31:45');
  cases[`${evening}, the next day's end before its start`] = async () =>
    saveTime((await enterEvening())[1], '30:00');
}

const results: Record<string, unknown> = {};
for (const [name, play] of Object.entries(cases)) {
  startCase();
  goTo('42:00');
  const answer = await play();
  goTo('42:00');
  const { week, zeitkonto, blockedBy } = await minutes();
  assert.deepEqual(week, zeitkonto, `${name}: the week and the Zeitkonto differ`);
  results[name] = [answer, week.work, week.break, ...blockedBy];
}
console.info(JSON.stringify(results));
