// Since when the clock says a person is clocked in, over the real submission, approval, clock and week
// (werk-flow/werkflow-planning#1254). The arguments are the seed and the run count of the random shifts.
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { addLocalDays, formatBerlinLocalDateTime, getLocalDayStart } from '@werkflow/domain/berlin';
import {
  berlinDateArbitrary,
  berlinMidnightMs,
  berlinTransitions,
} from '@werkflow/domain/fixtures/berlin-arbitraries';
import { entryCorrectionSource } from '@/lib/time-corrections/entry-source';
import { clockDayTotals } from '@/lib/time-tracking/clock-day-totals';
import type { TimeEntry } from '@/lib/time-tracking/types';
import {
  approveLatest,
  as,
  boundary,
  clock,
  correct,
  correctListed,
  correctRunning,
  endAt,
  goTo,
  jobId,
  onTheWeb,
  otherJobId,
  readClock,
  rowsOf,
  startAt,
  startCase,
  text,
  weekEntries,
  type Submission,
} from './running-time-correction-world';

const seed = Number(process.argv[2]);
const numRuns = Number(process.argv[3]);
const MINUTE_MS = 60_000;

type Change = Pick<Submission, 'kind' | 'proposedFacts'>;
const removal: Change = { kind: 'delete', proposedFacts: [] };
const toBreak = (from: string): Change => ({
  kind: 'reclassify',
  proposedFacts: [boundary('clock_in', from, { activityKind: 'break' })],
});
async function accept(time: string, entryType: 'clock_in' | 'clock_out', of: string, change: Change) {
  assert.equal(await correctListed(time, { entryType, at: of }, change), 'approved');
}

/** Corrects the one segment that started then, by its id: the week lists no entry of an activity without time. */
async function acceptSegment(time: string, startedAt: string, change: Change) {
  const segment = rowsOf('time_segments').find(
    (row) => formatBerlinLocalDateTime(text(row.started_at)).slice(11, 16) === startedAt,
  );
  await correct(time, { ...change, source: { kind: 'canonical_segment', id: text(segment?.id) } });
}

/** Each case ends with the time at which the clock is read. */
const cases: Record<string, () => Promise<void>> = {
  'an earlier start': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '07:30' });
    goTo('11:00');
  },
  'a later start': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '08:30' });
    goTo('11:00');
  },
  // The server takes a start up to five minutes ahead, for a device whose clock runs fast.
  'a later start two minutes ahead': async () => {
    await clock('08:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '10:02' });
    goTo('10:01');
  },
  'an earlier start, then a break and work again': async () => {
    await clock('08:00', 'start', 'work');
    await clock('09:00', 'switch', 'break');
    await clock('09:30', 'switch', 'work');
    await accept('10:00', 'clock_in', '08:00', startAt('07:30'));
    goTo('11:00');
  },
  'two activities that both start later': async () => {
    await clock('08:00', 'start', 'work');
    await clock('09:00', 'switch', 'work on the job');
    await clock('10:00', 'switch', 'work');
    await accept('10:30', 'clock_in', '09:00', startAt('09:30'));
    await accept('10:40', 'clock_out', '09:00', endAt('09:30'));
    await accept('10:50', 'clock_in', '08:00', startAt('09:00'));
    goTo('11:00');
  },
  'a gap between the evening and a break at midnight': async () => {
    await clock('20:00', 'start', 'work');
    await clock('24:00', 'switch', 'break');
    await accept('24:30', 'clock_out', '24:00', endAt('23:30'));
    goTo('25:00');
  },
  'a deleted activity beside one that became a break': async () => {
    await clock('08:00', 'start', 'work');
    await clock('09:00', 'switch', 'work on the job');
    await clock('10:00', 'switch', 'work');
    await acceptSegment('10:30', '08:00', toBreak('08:00'));
    await acceptSegment('10:40', '09:00', removal);
    goTo('11:00');
  },
  'work without any time after a break': async () => {
    await clock('08:00', 'start', 'work');
    await clock('10:00', 'switch', 'break');
    await clock('11:00', 'switch', 'work');
    await clock('12:00', 'switch', 'work on the job');
    await acceptSegment('12:30', '11:00', endAt('11:00'));
    goTo('13:00');
  },
  'a break without any time, and work that then started later': async () => {
    await clock('08:00', 'start', 'work');
    await clock('10:00', 'switch', 'break');
    await clock('10:00', 'switch', 'work');
    await correctRunning('11:00', { entryType: 'clock_in', to: '10:30' });
    goTo('12:00');
  },
  'an evening corrected after midnight': async () => {
    await clock('20:00', 'start', 'work');
    await clock('22:00', 'switch', 'work on the job');
    await accept('25:00', 'clock_in', '20:00', startAt('19:30'));
    goTo('26:00');
  },
  'an evening of work that became a break, over midnight': async () => {
    await clock('20:00', 'start', 'work');
    await clock('22:00', 'switch', 'break');
    await clock('22:15', 'switch', 'work');
    await accept('25:00', 'clock_out', '24:00', toBreak('22:15'));
    goTo('26:00');
  },
  'an hour added before the start': async () => {
    await clock('08:00', 'start', 'work');
    await correct('09:00', {
      kind: 'add',
      source: null,
      proposedFacts: [
        boundary('clock_in', '07:00', { activityKind: 'work' }),
        boundary('clock_out', '08:00', { activityKind: 'work' }),
      ],
    });
    goTo('10:00');
  },
  // The clock reads from the second midnight on: the gap lies inside that read, the start before it.
  'a gap in the second of two nights': async () => {
    await clock('20:00', 'start', 'work');
    await clock('26:00', 'switch', 'work on the job');
    await accept('27:00', 'clock_in', '26:00', startAt('26:15'));
    goTo('49:00');
  },
  'a break read in the instant it starts': async () => {
    await clock('08:00', 'start', 'work');
    await clock('10:00', 'switch', 'break');
  },
  // The read begins at this midnight, so the start stands exactly on its edge.
  'a start moved to midnight, read the night after': async () => {
    await clock('01:00', 'start', 'work');
    await correctRunning('10:00', { entryType: 'clock_in', to: '00:00' });
    goTo('25:00');
  },
};

const since: Record<string, string> = {};
for (const [name, play] of Object.entries(cases)) {
  startCase();
  await play();
  const { state } = await readClock();
  since[name] = formatBerlinLocalDateTime(text(state.clockInTime)).slice(5, 16).replace('T', ' ');
  assert.equal(state.recoveryReason, name.includes('two nights') ? 'unusually_long' : null);
}

/** Where the entries last go on after a gap, or begin: a clock-in at the instant of a clock-out goes on. */
function startOfBlock(entries: readonly TimeEntry[]): string {
  let start = '';
  let endedAt: string | null = '';
  for (const { entryType, timestamp } of entries) {
    if (endedAt !== null && endedAt !== timestamp) start = timestamp;
    endedAt = entryType === 'clock_out' ? timestamp : null;
  }
  return start;
}

const KINDS = ['work', 'work on the job', 'break'] as const;
const changeArbitrary = fc.record({
  entry: fc.nat(),
  kind: fc.constantFrom('edit', 'edit', 'edit', 'rest', 'callout', 'job', 'delete'),
  minutes: fc.oneof(fc.constantFrom(-60, -30, 0, 30, 60), fc.integer({ min: -180, max: 180 })),
});
const shiftArbitrary = fc.record({
  // The clock changes in some shifts, in the night they start or the one they end.
  localDate: fc.oneof(
    berlinDateArbitrary,
    fc
      .record({
        year: fc.integer({ min: 2020, max: 2040 }),
        autumn: fc.boolean(),
        before: fc.integer({ min: 0, max: 1 }),
      })
      .map(({ year, autumn, before }) => {
        const change = berlinTransitions(year)[autumn ? 'fallBack' : 'springForward'];
        return addLocalDays(new Date(change).toISOString().slice(0, 10), -before);
      }),
  ),
  start: fc.oneof(fc.integer({ min: 0, max: 24 * 60 - 1 }), fc.constantFrom(0, 20 * 60, 22 * 60, 23 * 60)),
  activities: fc.array(
    fc.record({
      kind: fc.constantFrom(...KINDS),
      minutes: fc.oneof(fc.constantFrom(0, 30, 60, 120, 240), fc.integer({ min: 0, max: 240 })),
    }),
    { minLength: 1, maxLength: 5 },
  ),
  changes: fc.array(changeArbitrary, { maxLength: 4 }),
});

function changeOf(entry: TimeEntry, { kind, minutes }: { kind: string; minutes: number }): Change {
  const moved = new Date(Date.parse(entry.timestamp) + minutes * MINUTE_MS).toISOString();
  const facts = (change: Parameters<typeof boundary>[2], time = entry.timestamp) => [
    boundary(entry.entryType, time, change),
  ];
  if (kind === 'delete') return removal;
  if (kind === 'rest') return { kind: 'reclassify', proposedFacts: facts({ activityKind: 'break' }) };
  if (kind === 'callout') return { kind: 'reclassify', proposedFacts: facts({ activityKind: 'callout' }) };
  if (kind === 'job')
    return { kind: 'reallocate', proposedFacts: facts({ jobId: minutes < 0 ? jobId : otherJobId }) };
  return { kind: 'edit', proposedFacts: facts({}, moved) };
}

await fc.assert(
  fc.asyncProperty(shiftArbitrary, async ({ localDate, start, activities, changes }) => {
    startCase();
    const recorded = berlinMidnightMs(localDate) + start * MINUTE_MS;
    let instant = recorded;
    const iso = () => new Date(instant).toISOString();
    for (const [index, { kind, minutes }] of activities.entries()) {
      await clock(iso(), index === 0 ? 'start' : 'switch', kind);
      const { state } = await readClock();
      assert.equal(Date.parse(text(state.clockInTime)), recorded, 'the recorded start at every switch');
      instant += minutes * MINUTE_MS;
    }
    instant += MINUTE_MS;
    const read = async () => {
      goTo(iso());
      const { state } = await readClock();
      const week = await weekEntries(
        new Date(berlinMidnightMs(addLocalDays(localDate, -1))).toISOString(),
        new Date(berlinMidnightMs(addLocalDays(localDate, 3))).toISOString(),
      );
      return { shown: Date.parse(text(state.clockInTime)), week, state };
    };
    assert.equal((await read()).shown, recorded, 'the recorded start without a correction');
    for (const change of changes) {
      const { week } = await read();
      const entry = week[change.entry % week.length];
      const source = entry && entryCorrectionSource(entry);
      if (!entry || !source) continue;
      as('employee');
      if ((await onTheWeb({ ...changeOf(entry, change), source })) === 'accepted') await approveLatest();
    }
    const { shown, week, state } = await read();
    if (shown === recorded) assert.ok(!('recoveryMeasuredFrom' in state));
    else assert.equal(Date.parse(text(state.recoveryMeasuredFrom)), recorded);
    // Corrections can leave two ends of a break in a row around an activity that had no time. The week
    // counts nothing between them, so where the time goes on is open there.
    fc.pre(
      !week.some(
        ({ entryType }, index) => entryType === 'break_end' && week[index - 1]?.entryType === entryType,
      ),
    );
    assert.equal(new Date(shown).toISOString(), new Date(startOfBlock(week)).toISOString());
    // The clock reads the evening before too, and still counts today alone, as a week from today does.
    const today = getLocalDayStart(new Date(instant)).toISOString();
    const { presenceMinutes, breakMinutes, calloutMinutes } = clockDayTotals(
      await weekEntries(today, new Date(instant + MINUTE_MS).toISOString()),
      true,
    );
    assert.deepEqual(
      [state.todayMinutes, state.trackedBreakMinutes, state.calloutMinutes],
      [presenceMinutes, breakMinutes, calloutMinutes],
    );
  }),
  { seed, numRuns },
);

process.stdout.write(JSON.stringify(since));
