// The calendar's entry details save a recorded block as a whole or not at all
// (docs/features/time-tracking.md, "Calendar edits"). The dialog's real save runs the real actions;
// only identity, membership, the connection and the database are replaced. The file spawns itself:
// module mocks stay in the child.
import assert from 'node:assert/strict';
import { expect, mock, setSystemTime, test } from 'bun:test';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import type { ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { TimeEntryRow, TimeEntryType } from '@/lib/time-tracking/types';

const FIXTURE_FLAG = 'CALENDAR_BLOCK_SAVE_CASE';

const organization = '10000000-0000-4000-8000-000000000001';
const caller = '20000000-0000-4000-8000-000000000001';
const employee = '20000000-0000-4000-8000-000000000002';
const clockInId = '40000000-0000-4000-8000-000000000001';
const breakStartId = '40000000-0000-4000-8000-000000000002';
const breakEndId = '40000000-0000-4000-8000-000000000003';
const clockOutId = '40000000-0000-4000-8000-000000000004';

const entry = (id: string, entryType: TimeEntryType, timestamp: string): TimeEntryRow => ({
  id,
  organization_id: organization,
  user_id: employee,
  entry_type: entryType,
  timestamp,
  job_id: null,
  is_manual: true,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  created_at: timestamp,
  updated_at: timestamp,
  capture_source: null,
  operation_id: null,
  recovery_reason: null,
});
const BLOCK = [
  entry(clockInId, 'clock_in', '2026-07-15T05:00:00.000Z'),
  entry(breakStartId, 'break_start', '2026-07-15T10:00:00.000Z'),
  entry(breakEndId, 'break_end', '2026-07-15T10:30:00.000Z'),
  entry(clockOutId, 'clock_out', '2026-07-15T14:00:00.000Z'),
];
/** The break lasts until the clock-out, as the clock writes it for a day ended from a break. */
const BREAK_UNTIL_CLOCK_OUT = BLOCK.map((row) =>
  row.id === breakEndId ? entry(breakEndId, 'break_end', '2026-07-15T14:00:00.000Z') : row,
);
const CLOCKED_OUT_IN_BREAK = BLOCK.filter((row) => row.id !== breakEndId);
const times = (rows: readonly { timestamp?: unknown }[]) => rows.map((row) => row.timestamp);
const movedByDays = (days: number, rows: readonly TimeEntryRow[] = BLOCK) =>
  rows.map((row) => new Date(Date.parse(row.timestamp) + days * 86_400_000).toISOString());

/** Saves an edited block through the dialog's save, two days after it was recorded; `lostCall` is the action call whose request is lost. */
async function setUp(
  rows: readonly TimeEntryRow[],
  options: {
    blockIndex?: number;
    lostCall?: number;
    breakMode?: 'automatic';
    closedPeriods?: readonly ClosedTimePeriod[];
  } = {},
) {
  setSystemTime(new Date('2026-07-17T12:00:00.000Z'));
  const { getDefaultTimeTrackingSettings } = await import('@/lib/time-tracking/settings');
  const settings: OrganizationTimeTrackingSettings = {
    ...getDefaultTimeTrackingSettings(organization),
    breakMode: options.breakMode ?? 'manual',
  };
  const tables: InMemoryTables = {
    organization_members: [
      { user_id: caller, organization_id: organization, role: 'admin' },
      { user_id: employee, organization_id: organization, role: 'employee' },
    ],
    time_entries: rows.map((row) => ({ ...row })),
  };
  mock.module('server-only', () => ({}));
  mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: organization }) }) }));
  mock.module('next/cache', () => ({ revalidatePath: () => {}, updateTag: () => {} }));
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => createInMemoryAdmin(tables),
  }));
  mock.module('@/lib/data/cached', () => ({
    CACHE_TAGS: {},
    getAuthenticatedUser: async () => ({ id: caller }),
    getUserWithMemberships: async () => ({ user: { id: caller }, memberships: null }),
    getCachedMemberships: async () => [{ orgId: organization, role: 'admin' }],
    getCachedOrganizationSettings: async () => settings,
    getCachedOrganizationCalendar: async () => null,
  }));
  const actions = await import('@/lib/time-tracking/entry-block-actions');
  const requests: unknown[] = [];
  mock.module('@/lib/time-tracking/entry-block-actions', () =>
    Object.fromEntries(
      Object.entries({ ...actions }).map(([name, action]) => [
        name,
        async (...args: unknown[]) => {
          requests.push(args[0]);
          if (options.lostCall !== undefined && requests.length >= options.lostCall)
            throw new Error('connection lost');
          return Reflect.apply(action, undefined, args);
        },
      ]),
    ),
  );

  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { calculateCalendarWorkBlocks, createSessionFromCalendarBlock } = await import(
    '@/lib/time-tracking/calendar-blocks'
  );
  const { toTimeEntries } = await import('@/lib/time-tracking/types');
  const { useEntryDetailsSession } = await import('@/components/kalender/use-entry-details-session');
  const { useEntryDetailsDraft } = await import('@/components/kalender/use-entry-details-draft');
  const { buildEditableBreaks } = await import('@/components/kalender/entry-details-timeline');
  const { saveEntryDetailsEdit } = await import('@/components/kalender/entry-details-save');

  const block = calculateCalendarWorkBlocks(toTimeEntries([...rows]))[options.blockIndex ?? 0];
  assert.ok(block);
  const session = createSessionFromCalendarBlock(block, undefined, settings);
  const openDraft = (day?: Date) => {
    let read: ReturnType<typeof useEntryDetailsSession> | undefined;
    let openedDraft: ReturnType<typeof useEntryDetailsDraft> | undefined;
    renderToStaticMarkup(
      createElement(function Reader() {
        read = useEntryDetailsSession(session);
        openedDraft = useEntryDetailsDraft({ open: true, startInEditMode: false, snapshot: read });
        if (!openedDraft.isEditing) {
          openedDraft.handleStartEdit();
          if (day) openedDraft.handleBlockDateChange(day);
        }
        return null;
      }),
    );
    assert.ok(read && openedDraft);
    const { editedClockIn, editedClockOut, editedBreaks, editedBlockDate } = openedDraft;
    return { snapshot: read, edit: { editedClockIn, editedClockOut, editedBreaks, editedBlockDate } };
  };
  const { snapshot, edit: asOpened } = openDraft();
  type Draft = Parameters<typeof saveEntryDetailsEdit>[0]['draft'];
  type Edit = Partial<
    Pick<Draft, 'editedClockIn' | 'editedClockOut' | 'editedBreaks' | 'removedBreaks' | 'editedBlockDate'>
  >;
  const recordedBreaks = buildEditableBreaks(snapshot.sessionBreaks);

  /** The save's message: the error under the form, or the success banner. */
  const save = async (edit: Edit): Promise<string> => {
    let error: string | null = null;
    let banner = '';
    let closed = false;
    let done: Promise<unknown> = Promise.resolve();
    const nothing = () => {};
    const setError: Draft['setError'] = (next) => {
      error = typeof next === 'function' ? next(error) : next;
    };
    const draft: Draft = {
      isEditing: true,
      setIsEditing: nothing,
      error: null,
      setError,
      editedClockIn: snapshot.clockInDate,
      setEditedClockIn: nothing,
      editedClockOut: snapshot.clockOutDate,
      setEditedClockOut: nothing,
      editedBreaks: recordedBreaks,
      removedBreaks: [],
      editedBlockDate: null,
      readOpenedEntries: () => snapshot.sessionEntriesForReview,
      handleStartEdit: nothing,
      handleCancelEdit: nothing,
      handleAddBreak: nothing,
      handleStartEditWithBreak: nothing,
      handleRemoveBreak: nothing,
      handleBreakChange: nothing,
      handleBlockDateChange: nothing,
      ...edit,
    };
    saveEntryDetailsEdit({
      context: {
        runAction: (_id, task) => {
          const result = task();
          done = result;
          return result;
        },
        showBanner: ({ message }) => {
          banner = message;
          return nothing;
        },
        setError,
        onOpenChange: (open) => {
          closed = !open;
        },
        onRefresh: nothing,
      },
      snapshot,
      draft,
      displayedBreaks: draft.editedBreaks,
      closedPeriods: options.closedPeriods ?? [],
    });
    await done;
    if (error) {
      assert.equal(banner, '');
      assert.equal(closed, false);
    }
    return error ?? banner;
  };
  const moveTo = (day: Date): Edit => openDraft(day).edit;
  const recorded = () => tables.time_entries ?? [];
  const calls = () => requests.length;
  return { snapshot, save, moveTo, asOpened, recordedBreaks, recorded, requests, calls };
}

const SAVED = 'Arbeitszeit wurde gespeichert.';

/** Saves the edit of a recorded block and proves that nothing changed; answers the refusal. */
async function refused(
  rows: readonly TimeEntryRow[],
  edit: (dialog: Awaited<ReturnType<typeof setUp>>) => Parameters<typeof dialog.save>[0],
  options?: Parameters<typeof setUp>[1],
): Promise<string> {
  const dialog = await setUp(rows, options);
  const message = await dialog.save(edit(dialog));
  assert.deepEqual(times(dialog.recorded()), times(rows));
  return message;
}

const NEXT_DAY = new Date(2026, 6, 16);

const EVENING = [
  entry(clockInId, 'clock_in', '2026-07-15T16:00:00.000Z'),
  entry(breakStartId, 'break_start', '2026-07-15T21:30:00.000Z'),
  entry(breakEndId, 'break_end', '2026-07-15T22:00:00.000Z'),
  entry(clockOutId, 'clock_out', '2026-07-15T22:00:00.000Z'),
];

const CASES: Record<string, () => Promise<void>> = {
  'an edited end without a recorded clock-out refuses the entire save': async () => {
    const { formatActionError } = await import('@/components/kalender/entry-details-labels');
    const { save, calls } = await setUp(EVENING.slice(0, 3));
    const editedClockOut = new Date('2026-07-15T22:00:00.000Z');
    for (const editedClockIn of [undefined, new Date('2026-07-15T16:30:00.000Z')]) {
      const message = await save({ editedClockOut, ...(editedClockIn && { editedClockIn }) });
      assert.equal(message, formatActionError('invalid_input'));
      assert.equal(calls(), 0);
    }
  },
  'only open blocks are live, never a job switch or a midnight break end': async () => {
    const switched = BLOCK.map((row) => (row.id === breakEndId ? { ...row, job_id: caller } : row));
    const open = [entry(clockInId, 'clock_in', '2026-07-17T06:00:00.000Z')];
    const live = [];
    for (const rows of [switched, EVENING.slice(0, -1), open])
      live.push((await setUp(rows)).snapshot.isActiveBlock);
    assert.deepEqual(live, [false, false, true]);
  },
  'moving a complete block before an older start never gives the older start its end': async () => {
    const earlier = entry('40000000-0000-4000-8000-000000000005', 'clock_in', '2026-07-15T06:00:00.000Z');
    const rows = [
      earlier,
      ...BLOCK.map((row, index) => ({
        ...row,
        timestamp: '2026-07-15T' + ['10:00', '11:00', '11:30', '14:00'][index] + ':00.000Z',
      })),
    ];
    const { formatActionError } = await import('@/components/kalender/entry-details-labels');
    for (const remove of [true, false]) {
      const dialog = await setUp(rows, { blockIndex: 1 });
      const result = await dialog.save({
        editedClockIn: new Date('2026-07-15T05:00:00.000Z'),
        ...(remove ? { editedBreaks: [], removedBreaks: dialog.recordedBreaks } : {}),
      });
      assert.equal(dialog.calls(), 1);
      assert.equal(result, formatActionError('block_changes_other_time'));
      assert.deepEqual(dialog.recorded(), rows);
    }
    const shifts = [
      { ...earlier, timestamp: '2026-07-15T04:00:00.000Z' },
      entry(clockInId, 'clock_in', '2026-07-15T09:00:00.000Z'),
      entry(clockOutId, 'clock_out', '2026-07-15T10:00:00.000Z'),
      entry(breakStartId, 'clock_in', '2026-07-15T12:00:00.000Z'),
      entry(breakEndId, 'clock_out', '2026-07-15T14:00:00.000Z'),
    ];
    assert.equal(
      await refused(shifts, () => ({ editedClockIn: new Date('2026-07-15T03:00:00.000Z') }), {
        blockIndex: 1,
      }),
      formatActionError('block_changes_other_time'),
    );
  },
  'moving a shared break end cannot shorten the next block, even when removing another break': async () => {
    const rows = [
      entry(clockInId, 'clock_in', '2026-07-15T06:00:00.000Z'),
      entry('40000000-0000-4000-8000-000000000005', 'break_start', '2026-07-15T07:00:00.000Z'),
      entry('40000000-0000-4000-8000-000000000006', 'break_end', '2026-07-15T07:15:00.000Z'),
      ...BLOCK.slice(1).map((row) =>
        row.id === breakEndId ? { ...row, job_id: '30000000-0000-4000-8000-000000000001' } : row,
      ),
    ];
    const { formatActionError } = await import('@/components/kalender/entry-details-labels');
    for (const remove of [true, false]) {
      const dialog = await setUp(rows);
      const [early, late] = dialog.recordedBreaks;
      assert.ok(early && late);
      const result = await dialog.save({
        editedBreaks: [
          ...(remove ? [] : [early]),
          { ...late, breakEnd: new Date('2026-07-15T11:30:00.000Z') },
        ],
        removedBreaks: remove ? [early] : [],
      });
      assert.equal(dialog.calls(), 1);
      assert.equal(result, formatActionError('block_moves_shared_break_end'));
      assert.deepEqual(dialog.recorded(), rows);
    }
  },
  'a move keeps the closing midnight with no break, an explicit or implicit end, and hidden breaks':
    async () => {
      const closedPeriods = [{ startDate: '2026-07-17', endDate: '2026-07-31' }];
      for (const { rows, automatic } of [
        { rows: EVENING.filter((row) => row.entry_type.startsWith('clock')) },
        { rows: EVENING },
        { rows: EVENING.filter((row) => row.id !== breakEndId) },
        { rows: EVENING, automatic: true },
      ]) {
        const dialog = await setUp(rows, { closedPeriods, ...(automatic ? { breakMode: 'automatic' } : {}) });
        assert.equal(await dialog.save(dialog.moveTo(NEXT_DAY)), SAVED);
        assert.deepEqual(
          dialog.recorded().map(({ id, entry_type, timestamp }) => [id, entry_type, timestamp]),
          rows.map((row) => [row.id, row.entry_type, row.timestamp.replace('07-15', '07-16')]),
        );
        assert.equal(dialog.calls(), 1);
      }
    },
  "a break may reach its own midnight clock-out but cannot take the next job's last 15 minutes": async () => {
    const jobA = '30000000-0000-4000-8000-000000000001';
    const jobB = '30000000-0000-4000-8000-000000000002';
    const midnight = '2026-07-15T22:00:00.000Z';
    const { formatActionError } = await import('@/components/kalender/entry-details-labels');
    for (const job of [jobA, jobB]) {
      const rows = EVENING.map((row) => {
        if (row.id === clockInId) return { ...row, job_id: jobA };
        if (row.id === breakEndId) return { ...row, job_id: job, timestamp: '2026-07-15T21:45:00.000Z' };
        return row;
      });
      const { save, recordedBreaks, recorded, calls } = await setUp(rows, {
        closedPeriods: [{ startDate: '2026-07-16', endDate: '2026-07-31' }],
      });
      const editedBreaks = recordedBreaks.map((shown) => ({ ...shown, breakEnd: new Date(midnight) }));
      const message = await save({ editedBreaks });
      if (job === jobA) {
        assert.equal(message, SAVED);
        assert.equal(calls(), 1);
        assert.deepEqual(times(recorded()), times(EVENING));
        // The break still belongs to this block. It can end before midnight again.
        const reopened = await setUp(
          rows.map((row) => (row.id === breakEndId ? { ...row, timestamp: midnight } : row)),
        );
        const back = reopened.recordedBreaks.map((shown) => ({
          ...shown,
          breakEnd: new Date('2026-07-15T21:45:00.000Z'),
        }));
        assert.equal(await reopened.save({ editedBreaks: back }), SAVED);
        assert.deepEqual(times(reopened.recorded()), times(rows));
        continue;
      }
      const refusal = { error: 'entry_minute_taken', at: midnight };
      assert.equal(message, formatActionError(refusal));
      assert.equal(calls(), 0);
      const { saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');
      const result = await saveEntryBlock({
        organizationId: organization,
        userId: employee,
        entries: rows.slice(0, 3).map((row) => ({ id: row.id, version: row.updated_at })),
        changes: [{ id: breakEndId, timestamp: midnight }],
        addedBreaks: [],
        removedIds: [],
      });
      assert.deepEqual(result, { success: false, ...refusal });
      assert.deepEqual(recorded(), rows);
    }
  },
  'removing the final break sends its midnight as the moved clock-out': async () => {
    const rows = EVENING.slice(0, 3);
    const dialog = await setUp(rows);
    assert.equal(
      await dialog.save({
        ...dialog.moveTo(NEXT_DAY),
        editedBreaks: [],
        removedBreaks: dialog.recordedBreaks,
      }),
      SAVED,
    );
    assert.deepEqual(
      dialog.recorded().map((row) => [row.entry_type, row.timestamp]),
      [
        ['clock_in', '2026-07-16T16:00:00.000Z'],
        ['clock_out', '2026-07-16T22:00:00.000Z'],
      ],
    );
    assert.deepEqual(dialog.requests, [
      {
        organizationId: organization,
        userId: employee,
        entries: rows.map(({ id, updated_at }) => ({ id, version: updated_at })),
        changes: [
          { id: clockInId, timestamp: '2026-07-16T16:00:00.000Z' },
          { id: breakEndId, entryType: 'clock_out', jobId: null, timestamp: '2026-07-16T22:00:00.000Z' },
        ],
        removedIds: [breakStartId],
        addedBreaks: [],
      },
    ]);
  },
  'the dialog lets a new break end at midnight before a closed day and refuses later work ends': async () => {
    const rows = EVENING.filter((row) => row.entry_type.startsWith('clock'));
    const dialog = await setUp(rows, { closedPeriods: [{ startDate: '2026-07-16', endDate: '2026-07-31' }] });
    const { formatActionError } = await import('@/components/kalender/entry-details-labels');
    for (const end of ['22:00:30', '22:01:00']) {
      const result = await dialog.save({ editedClockOut: new Date(`2026-07-15T${end}.000Z`) });
      assert.equal(result, formatActionError('manual_entries_span_days'));
      assert.equal(dialog.calls(), 0);
    }
    const { buildNewEditableBreak } = await import('@/components/kalender/entry-details-timeline');
    const end = new Date('2026-07-15T22:00:00.000Z');
    const added = { ...buildNewEditableBreak(new Date('2026-07-15T16:00:00.000Z'), end), breakEnd: end };
    assert.equal(await dialog.save({ editedBreaks: [added] }), SAVED);
    assert.equal(
      dialog.recorded().find((row) => row.entry_type === 'break_end')?.timestamp,
      end.toISOString(),
    );
  },
  'a block whose break lasts until the clock-out moves to another day': async () => {
    const { save, moveTo, recorded } = await setUp(BREAK_UNTIL_CLOCK_OUT);
    assert.equal(await save(moveTo(NEXT_DAY)), SAVED);
    assert.deepEqual(times(recorded()), movedByDays(1, BREAK_UNTIL_CLOCK_OUT));
  },
  'a block the person clocked out of during a break moves to another day, the break still without an end':
    async () => {
      const { save, moveTo, recorded } = await setUp(CLOCKED_OUT_IN_BREAK);
      assert.equal(await save(moveTo(NEXT_DAY)), SAVED);
      assert.deepEqual(times(recorded()), movedByDays(1, CLOCKED_OUT_IN_BREAK));
      assert.deepEqual(
        recorded().map((row) => row.entry_type),
        ['clock_in', 'break_start', 'clock_out'],
      );
    },
  'a recorded and a new break may be drawn out to the clock-out': async () => {
    const clockOut = new Date('2026-07-15T14:00:00.000Z');
    const recordedBreak = await setUp(BLOCK);
    const drawnOut = recordedBreak.recordedBreaks.map((shown) => ({ ...shown, breakEnd: clockOut }));
    assert.equal(await recordedBreak.save({ editedBreaks: drawnOut }), SAVED);
    assert.deepEqual(times(recordedBreak.recorded()), times(BREAK_UNTIL_CLOCK_OUT));

    const withoutBreak = await setUp(BLOCK.filter((row) => ![breakStartId, breakEndId].includes(row.id)));
    const { buildNewEditableBreak } = await import('@/components/kalender/entry-details-timeline');
    const added = {
      ...buildNewEditableBreak(new Date('2026-07-15T05:00:00.000Z'), clockOut),
      breakEnd: clockOut,
    };
    assert.equal(await withoutBreak.save({ editedBreaks: [added] }), SAVED);
    assert.equal(withoutBreak.recorded().length, 4);
  },
  "a shared break end cannot take the next job's 210 minutes by moving to its clock-out": async () => {
    const jobA = '30000000-0000-4000-8000-000000000001';
    const jobB = '30000000-0000-4000-8000-000000000002';
    const clockOut = '2026-07-15T14:00:00.000Z';
    const rows = [
      { ...entry(clockInId, 'clock_in', '2026-07-15T06:00:00.000Z'), job_id: jobA },
      entry(breakStartId, 'break_start', '2026-07-15T10:00:00.000Z'),
      { ...entry(breakEndId, 'break_end', '2026-07-15T10:30:00.000Z'), job_id: jobB },
      entry(clockOutId, 'clock_out', clockOut),
    ];
    const { save, recordedBreaks, recorded, calls } = await setUp(rows);
    const { formatActionError } = await import('@/components/kalender/entry-details-labels');
    const refusal = { error: 'entry_minute_taken', at: clockOut };
    const editedBreaks = recordedBreaks.map((shown) => ({ ...shown, breakEnd: new Date(clockOut) }));
    const message = await save({ editedBreaks });
    const minutesOnB = () => {
      const start = recorded().find((row) => row.job_id === jobB);
      const end = recorded().find((row) => row.id === clockOutId);
      assert.ok(typeof start?.timestamp === 'string' && typeof end?.timestamp === 'string');
      return (Date.parse(end.timestamp) - Date.parse(start.timestamp)) / 60_000;
    };
    assert.equal(minutesOnB(), 210);
    assert.equal(message, formatActionError(refusal));
    assert.equal(calls(), 0);

    const { saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');
    const result = await saveEntryBlock({
      organizationId: organization,
      userId: employee,
      entries: rows.slice(0, 3).map((row) => ({ id: row.id, version: row.updated_at })),
      changes: [{ id: breakEndId, timestamp: clockOut }],
      addedBreaks: [],
      removedIds: [],
    });
    assert.deepEqual(result, { success: false, ...refusal });
    assert.equal(minutesOnB(), 210);
    assert.deepEqual(recorded(), rows);
  },
  'an overlap, a wrong order and a closed period still refuse both blocks': async () => {
    const other = [
      entry('40000000-0000-4000-8000-000000000006', 'clock_in', '2026-07-16T08:00:00.000Z'),
      entry('40000000-0000-4000-8000-000000000007', 'clock_out', '2026-07-16T09:00:00.000Z'),
    ];
    const july = { startDate: '2026-07-16', endDate: '2026-07-31' };
    for (const rows of [BREAK_UNTIL_CLOCK_OUT, CLOCKED_OUT_IN_BREAK]) {
      const { formatActionError } = await import('@/components/kalender/entry-details-labels');
      assert.equal(
        await refused([...rows, ...other], ({ moveTo }) => moveTo(NEXT_DAY)),
        formatActionError('overlapping_time_block'),
      );
      assert.equal(
        await refused(rows, ({ moveTo }) => moveTo(NEXT_DAY), { closedPeriods: [july] }),
        formatActionError('period_closed'),
      );
      const beforeTheBreak = { editedClockOut: new Date('2026-07-15T09:00:00.000Z') };
      assert.equal(
        await refused(rows, () => beforeTheBreak),
        rows === CLOCKED_OUT_IN_BREAK
          ? 'Der Pausenbeginn muss vor dem Arbeitsende liegen.'
          : 'Die Pause darf nicht nach dem Arbeitsende enden.',
      );
    }
  },
  'a break on a day nobody clocked out of keeps asking for its end': async () => {
    // The next day's work follows: the calendar closes the block at midnight.
    const forgotten = [
      ...BLOCK.slice(0, 2),
      entry(breakEndId, 'clock_in', '2026-07-16T05:00:00.000Z'),
      entry(clockOutId, 'clock_out', '2026-07-16T14:00:00.000Z'),
    ];
    const editedClockIn = new Date('2026-07-15T05:30:00.000Z');
    assert.equal(
      await refused(forgotten, () => ({ editedClockIn })),
      'Bitte gib für die Pause auch ein Pausenende an.',
    );
  },
  'a block with a break moves one day later': async () => {
    const { save, moveTo, recorded } = await setUp(BLOCK);
    assert.equal(await save(moveTo(new Date(2026, 6, 16))), SAVED);
    assert.deepEqual(times(recorded()), movedByDays(1));
  },
  'a block with a break moves one day earlier': async () => {
    const { save, moveTo, recorded } = await setUp(BLOCK);
    assert.equal(await save(moveTo(new Date(2026, 6, 14))), SAVED);
    assert.deepEqual(times(recorded()), movedByDays(-1));
  },
  'a recorded break moves with its block while the dialog shows automatic breaks': async () => {
    const { save, moveTo, recorded } = await setUp(BLOCK, { breakMode: 'automatic' });
    assert.equal(await save(moveTo(new Date(2026, 6, 16))), SAVED);
    assert.deepEqual(times(recorded()), movedByDays(1));
  },
  'a block that ends with its last break moves without that break': async () => {
    // Work resumes with a clock-in at the break's end, so the calendar shows two blocks.
    const resumed = entry('40000000-0000-4000-8000-000000000005', 'clock_in', '2026-07-15T10:30:00.000Z');
    const { save, moveTo, recordedBreaks, recorded } = await setUp([...BLOCK, resumed]);
    const edit = { ...moveTo(new Date(2026, 6, 16)), editedBreaks: [], removedBreaks: recordedBreaks };
    assert.equal(await save(edit), SAVED);
    assert.deepEqual(
      recorded().map((row) => [row.entry_type, row.timestamp]),
      [
        ['clock_in', '2026-07-16T05:00:00.000Z'],
        ['clock_out', '2026-07-16T10:30:00.000Z'],
        ['clock_out', '2026-07-15T14:00:00.000Z'],
        ['clock_in', '2026-07-15T10:30:00.000Z'],
      ],
    );
  },
  'an evening that ends at midnight keeps its end when it is saved as it opened': async () => {
    const evening = [
      entry(clockInId, 'clock_in', '2026-07-15T18:00:00.000Z'),
      entry(clockOutId, 'clock_out', '2026-07-15T22:00:00.000Z'),
    ];
    const { save, asOpened, recorded } = await setUp(evening);
    assert.equal(asOpened.editedClockOut?.toISOString(), '2026-07-15T22:00:00.000Z');
    const message = await save(asOpened);
    assert.equal(message, SAVED);
    assert.deepEqual(times(recorded()), times(evening));
  },
  "a new break goes into today's finished block": async () => {
    const { save, recorded } = await setUp(
      BLOCK.filter((row) => ![breakStartId, breakEndId].includes(row.id)),
    );
    setSystemTime(new Date('2026-07-15T17:00:00.000Z'));
    const { buildNewEditableBreak } = await import('@/components/kalender/entry-details-timeline');
    const newBreak = buildNewEditableBreak(
      new Date('2026-07-15T05:00:00.000Z'),
      new Date('2026-07-15T14:00:00.000Z'),
    );
    assert.equal(await save({ editedBreaks: [newBreak] }), SAVED);
    assert.equal(recorded().length, 4);
  },
  'an end the calendar made up is refused in the browser': async () => {
    // Nobody clocked out, and the next day's work follows: the calendar closes the block at midnight.
    const forgotten = [
      ...BLOCK.slice(0, 1),
      entry(breakStartId, 'clock_in', '2026-07-16T05:00:00.000Z'),
      entry(breakEndId, 'clock_out', '2026-07-16T14:00:00.000Z'),
    ];
    const { save, recorded, calls } = await setUp(forgotten);
    const message = await save({ editedClockOut: new Date('2026-07-15T14:00:00.000Z') });
    assert.notEqual(message, SAVED);
    assert.deepEqual(times(recorded()), times(forgotten));
    assert.equal(calls(), 0, `the made-up end reached the server, which answered: ${message}`);
  },
  'a lost connection leaves the whole block as it was or as it was edited': async () => {
    const { save, recorded } = await setUp(BLOCK, { lostCall: 1 });
    const message = await save({
      editedClockIn: new Date('2026-07-15T05:30:00.000Z'),
      editedClockOut: new Date('2026-07-15T14:30:00.000Z'),
    });
    const before = times(BLOCK);
    const after = ['2026-07-15T05:30:00.000Z', before[1], before[2], '2026-07-15T14:30:00.000Z'];
    assert.deepEqual(times(recorded()), message === SAVED ? after : before);
  },
};

const caseName = process.env[FIXTURE_FLAG];
if (caseName !== undefined) {
  test(caseName, async () => {
    await CASES[caseName]?.();
  });
} else {
  for (const name of Object.keys(CASES)) {
    test(name, async () => {
      const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
        env: { ...process.env, [FIXTURE_FLAG]: name },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(code, `${stdout}\n${stderr}`).toBe(0);
    });
  }
}
