// Direct changes of entered time on a day that approved corrections changed
// (werk-flow/werkflow-planning#1188 and #1227), in the world of running-time-correction-world.ts: the
// calendar's block save and the edit of one entry, through the real actions. Prints the answer and
// the minutes of every case as JSON.
import assert from 'node:assert/strict';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { ORGANIZATION_A } from './action-boundary-world';
import { createInMemoryAdmin } from './in-memory-admin';
import {
  adminId,
  adminRecordId,
  approveLatest,
  approveRequest,
  as,
  at,
  boundary,
  fileRequest,
  goTo,
  jobId,
  minutes,
  newId,
  onTheWeb,
  otherJobId,
  rowsOf,
  startCase,
  text,
  workerId,
  workerRecordId,
  world,
  type Submission,
} from './running-time-correction-world';

const { saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');
const { updateEntry } = await import('@/lib/time-tracking/entry-write-actions');

const correctionFunctions = world.rpc;
world.rpc = async (call) => {
  if (call.name !== 'save_time_entry_block' && call.name !== 'update_time_entry')
    return correctionFunctions(call);
  const { data, error } = await createInMemoryAdmin(world.tables).rpc(call.name, call.args);
  // The table's default for a new break.
  for (const row of rowsOf('time_entries')) row.operation_id ??= null;
  return { data, error: error && { ...error, message: error.message ?? error.code } };
};

/** Records one entered time and answers its id. */
function enter(entryType: TimeEntryType, time: string): string {
  const id = newId();
  rowsOf('time_entries').push({
    id,
    organization_id: ORGANIZATION_A,
    user_id: workerId,
    entry_type: entryType,
    timestamp: at(time),
    job_id: null,
    is_manual: true,
    status: 'approved',
    operation_id: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: at('00:00'),
    updated_at: at('00:00'),
  });
  return id;
}
/** Records a block and answers the ids of its start and its end. */
const work = (from: string, until: string): [string, string] => [
  enter('clock_in', from),
  enter('clock_out', until),
];

type Change = Pick<Submission, 'kind' | 'proposedFacts'>;

/** Files a correction the next evening, of an entered time or without one, and the office approves it. */
async function correct(entry: string | null, change: Change): Promise<void> {
  goTo('42:00');
  as('employee');
  const source = entry === null ? null : { kind: 'legacy_entry' as const, id: entry };
  assert.equal(await onTheWeb({ ...change, source }), 'accepted');
  assert.equal(await approveLatest(), 'approved');
}
const move = (entry: string, entryType: TimeEntryType, to: string) =>
  correct(entry, { kind: 'edit', proposedFacts: [boundary(entryType, to)] });

type Edit = Parameters<typeof saveEntryBlock>[0];

/** The office saves a block, in the calendar's details. */
async function save(
  ids: readonly string[],
  edit: Partial<Pick<Edit, 'changes' | 'addedBreaks' | 'removedIds'>>,
): Promise<string> {
  as('admin');
  const result = await saveEntryBlock({
    organizationId: ORGANIZATION_A,
    userId: workerId,
    entries: ids.map((id) => ({
      id,
      version: text(rowsOf('time_entries').find((row) => row.id === id)?.updated_at),
    })),
    changes: [],
    addedBreaks: [],
    removedIds: [],
    ...edit,
  });
  return result.success ? 'saved' : result.error;
}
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

/** An approved correction of a whole entered block, stored as the database holds one. */
function storeForBlock(
  kind: 'delete' | 'reassign',
  [start, end]: [string, string],
  proposed: Submission['proposedFacts'],
): void {
  const snapshot = (facts: Submission['proposedFacts'], userId: string) => ({
    schemaVersion: 1,
    facts: facts.map((fact) => ({ ...fact, userId, jobId: null, activityKind: 'work', isManual: true })),
  });
  const { requestId } = fileRequest({
    p_subject_employee_record_id: workerRecordId,
    p_kind: kind,
    p_before_snapshot: snapshot([boundary('clock_in', '08:00'), boundary('clock_out', '12:00')], workerId),
    p_proposed_snapshot: snapshot(proposed, adminId),
    p_source_fingerprint: '',
    p_sources: [start, end].map((id) => ({ kind: 'legacy_entry', id, version: 'v1' })),
  });
  approveRequest({ p_request_id: requestId });
}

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
/** Work from 08:00 to 16:00 whose break from 12:00 to 12:30 corrections moved to 10:00 until 10:30. */
const breakMoved = async () => {
  const start = enter('clock_in', '08:00');
  const [breakStart, breakEnd] = [enter('break_start', '12:00'), enter('break_end', '12:30')];
  enter('clock_out', '16:00');
  await move(breakStart, 'break_start', '10:00');
  await move(breakEnd, 'break_end', '10:30');
  return start;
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
  'missing end added, the start later': async () => saveTime(await endAdded(), '09:00'),
  'missing end added, the start after it': async () => saveTime(await endAdded(), '12:30'),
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
