// Direct changes of entered time on a day that approved corrections changed
// (werk-flow/werkflow-planning#1188 and #1227), in the world of running-time-correction-world.ts: the
// calendar's block save and the edit of one entry, through the real actions. Prints the answer and
// the minutes of every case as JSON.
import assert from 'node:assert/strict';
import { correct, enter, move, save, storeForBlock, work } from './entered-day-world';
import {
  adminRecordId,
  as,
  at,
  boundary,
  clock,
  correctListed,
  goTo,
  jobId,
  jobMinutes,
  minutes,
  otherJobId,
  startCase,
} from './running-time-correction-world';

const { updateEntry } = await import('@/lib/time-tracking/entry-write-actions');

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

/** The office changes the type or the job of one entry. */
async function edit(id: string, fields: Parameters<typeof updateEntry>[1]): Promise<string> {
  as('admin');
  const result = await updateEntry(id, fields);
  return result.success ? 'saved' : result.error;
}
/** What the details do with a running block that starts where a break ended: its deletion ends the work there. */
const endAtBreakEnd = (breakEnd: string) => edit(breakEnd, { entryType: 'clock_out', jobId: null });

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

/**
 * Entered work from 08:00 to 16:00, on a job up to its break from 12:00 to 12:30. Corrections move its start
 * to 08:01 and change that work once more, then a save moves the break to 09:00 until 09:30.
 */
async function breakEarlierAfter(change: Parameters<typeof correctListed>[2]): Promise<string> {
  const start = enter('clock_in', '08:00', jobId);
  const pause: [string, string] = [enter('break_start', '12:00'), enter('break_end', '12:30')];
  enter('clock_out', '16:00');
  await move(start, 'clock_in', '08:01');
  const answer = await correctListed('42:00', { entryType: 'clock_in', at: '08:01' }, change);
  const saved = await saveBlock(pause, '09:00', '09:30');
  const { card, billing } = await jobMinutes(jobId);
  return `${answer}, ${saved}, on the job ${card} and ${billing}`;
}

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

const cases: Record<string, () => Promise<string>> = {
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
  'running work deleted at its break end': async () => {
    goTo('14:00');
    enter('clock_in', '08:00');
    enter('break_start', '12:00');
    return endAtBreakEnd(enter('break_end', '12:30'));
  },
  'running work deleted at its break end, its start corrected': async () => {
    const start = enter('clock_in', '08:00');
    enter('break_start', '12:00');
    const breakEnd = enter('break_end', '12:30');
    await move(start, 'clock_in', '09:00');
    return endAtBreakEnd(breakEnd);
  },
  'running work deleted at its break end, its start added': async () => {
    enter('break_start', '12:00');
    const breakEnd = enter('break_end', '12:30');
    await correct(null, {
      kind: 'missed_clock',
      proposedFacts: [boundary('clock_in', '09:00', { activityKind: 'work' })],
    });
    return endAtBreakEnd(breakEnd);
  },
  'an end made the end of a break': async () =>
    edit((await startCorrected()).end, { entryType: 'break_end' }),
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
  'start before a break corrected and made a call-out, the break earlier': async () =>
    breakEarlierAfter({
      kind: 'reclassify',
      proposedFacts: [boundary('clock_in', '08:01', { activityKind: 'callout' })],
    }),
  'the job of a corrected start': async () => edit((await startCorrected()).start, { jobId }),
};
for (const [evening, enterEvening] of Object.entries(evenings)) {
  cases[`${evening}, the next day's start earlier`] = async () =>
    saveTime((await enterEvening())[0], '30:00');
  cases[`${evening}, only the next day's job`] = async () => {
    const [start, end] = await enterEvening();
    return save([start, end], { changes: [{ id: start, jobId: otherJobId }] });
  };
  cases[`${evening}, only the next day's job, of one entry`] = async () =>
    edit((await enterEvening())[0], { jobId: otherJobId });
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
