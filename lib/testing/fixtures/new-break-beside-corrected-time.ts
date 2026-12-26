// A new break of the calendar's block save on a day with approved corrections, in the block itself, in
// the corrected work and outside both (werk-flow/werkflow-planning#1188), through the real action.
// Each day's time is written down by hand below. A saved break takes its 20 minutes from the work it
// interrupts and changes nothing else in the week, the Zeitkonto and each job's billed hours; a refused
// one changes nothing. Prints for every day what each hour's break answered as JSON, and what the
// Zeitkorrekturen answered that record the break where the block save refuses it.
import assert from 'node:assert/strict';
import { ORGANIZATION_A } from './action-boundary-world';
import { correct, enter, move, save, storeForBlock, work } from './entered-day-world';
import {
  at,
  boundary,
  correctListed,
  goTo,
  jobId as jobA,
  minutes,
  now,
  otherJobId as jobB,
  startCase,
} from './running-time-correction-world';

const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { readCorrectedJobTime } = await import('@/lib/time-tracking/job-entry-read');

type Kind = 'work' | 'break' | 'travel';
/** Counted time of the day in hours. */
type Span = { from: number; until: number; kind: Kind; job: string | null };
const span = (from: number, until: number, job: string | null, kind: Kind = 'work'): Span => ({
  from,
  until,
  kind,
  job,
});
/** A day: the block that takes the break, and the time that counts. */
type Day = { block: string[]; spans: Span[] };

const DRIVE = {
  kind: 'travel',
  allocationKind: 'job',
  travelRoute: 'company_to_site',
  travelRole: 'driver',
} as const;
/** Work on job A from 05:00 to 07:00, and a later block on job B from 08:00 to 12:00 that a correction changed. */
const besideLater = async (
  change: (block: [string, string]) => void | Promise<void>,
  spans: Span[],
): Promise<Day> => {
  const block = work('05:00', '07:00', jobA);
  await change(work('08:00', '12:00', jobB));
  return { block, spans: [span(5, 7, jobA), ...spans] };
};

const days: Record<string, () => Promise<Day>> = {
  // The recorded start of the later work lies after the new break, its corrected one before it.
  'work without an end before an earlier start': async () => {
    const block = [
      enter('clock_in', '07:30', jobA),
      enter('break_start', '08:00'),
      enter('break_end', '08:30', jobA),
    ];
    const [start] = work('09:30', '10:30', jobA);
    await move(start, 'clock_in', '09:00');
    return { block, spans: [span(7.5, 8, jobA), span(8, 8.5, null, 'break'), span(9, 10.5, jobA)] };
  },
  'block moved': () =>
    besideLater(
      (block) =>
        storeForBlock('edit', block, [boundary('clock_in', '13:00'), boundary('clock_out', '17:00')], {
          recorded: jobB,
          proposed: jobB,
        }),
      [span(13, 17, jobB)],
    ),
  'block moved to the other job': () =>
    besideLater(
      (block) =>
        storeForBlock('reallocate', block, [boundary('clock_in', '08:00'), boundary('clock_out', '12:00')], {
          recorded: jobB,
          proposed: jobA,
        }),
      [span(8, 12, jobA)],
    ),
  'block made a break': () =>
    besideLater(
      (block) =>
        storeForBlock(
          'reclassify',
          block,
          [
            boundary('clock_in', '08:00', { activityKind: 'break' }),
            boundary('clock_out', '12:00', { activityKind: 'break' }),
          ],
          { recorded: jobB, proposed: null },
        ),
      [span(8, 12, null, 'break')],
    ),
  'block made a drive': () =>
    besideLater(
      (block) =>
        storeForBlock(
          'reclassify',
          block,
          (['clock_in', 'clock_out'] as const).map((entryType, index) => ({
            ...boundary(entryType, index === 0 ? '08:00' : '12:00'),
            activityKind: 'travel',
            activity: { ...DRIVE, jobId: jobB },
          })),
          { recorded: jobB, proposed: jobB },
        ),
      [span(8, 12, jobB, 'travel')],
    ),
  'missing start added': async () => {
    const end = enter('clock_out', '12:00');
    await correct(null, {
      kind: 'missed_clock',
      proposedFacts: [boundary('clock_in', '08:00', { activityKind: 'work', jobId: jobB })],
    });
    return { block: [end], spans: [span(8, 12, jobB)] };
  },
};

const BREAK = 20 / 60;
/** The day's time with a break of 20 minutes from `start` on; null when it lies in no work, or leaves none beside it. */
function withBreak(spans: readonly Span[], start: number): Span[] | null {
  const interrupted = spans.find(
    ({ from, until, kind }) => kind === 'work' && from < start && start + BREAK < until,
  );
  if (!interrupted) return null;
  return [
    ...spans.filter((other) => other !== interrupted),
    { ...interrupted, until: start },
    span(start, start + BREAK, null, 'break'),
    { ...interrupted, from: start + BREAK },
  ];
}

const hours = (spans: readonly Span[], counts: (counted: Span) => boolean) =>
  spans.filter(counts).reduce((sum, { from, until }) => sum + until - from, 0);
/** What the readers must count of the day. */
function expectedOf(spans: readonly Span[]) {
  const total = {
    work: Math.round(hours(spans, ({ kind }) => kind !== 'break') * 60),
    break: Math.round(hours(spans, ({ kind }) => kind === 'break') * 60),
  };
  const billed = (job: string, kind: Kind) =>
    Math.round(hours(spans, (counted) => counted.job === job && counted.kind === kind) * 1000);
  return {
    week: total,
    zeitkonto: total,
    ...Object.fromEntries(
      [jobA, jobB].map((job) => [job, { work: billed(job, 'work'), travel: billed(job, 'travel') }]),
    ),
  };
}
async function countedNow() {
  goTo('42:00');
  const { week, zeitkonto } = await minutes();
  const read = await readCorrectedJobTime(createSupabaseAdminClient(), {
    organizationId: ORGANIZATION_A,
    jobIds: [jobA, jobB],
    onlyUserId: null,
  });
  assert.ok(read);
  const billed = read.map(({ jobId, entries }) => {
    const sources = approvedTimeOfJob(jobId, entries, new Date(now()));
    const of = (kind: string) => sources.find((source) => source.kind === kind)?.thousandths ?? 0;
    return [jobId, { work: of('time'), travel: of('travel') }] as const;
  });
  return { week, zeitkonto, ...Object.fromEntries(billed) };
}

const wallTime = (hour: number) => {
  const total = Math.round(hour * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
/** The end that a save gives the early block together with its new break, over the old place of the moved block. */
const LONGER_UNTIL = 12 + 50 / 60;
/** In the early block, in the later one or where it was recorded, in the moved one, and after all work. */
const HOURS = [6, 9, 14, 17];
const results: Record<string, string[]> = {};
for (const [name, enterDay] of Object.entries(days))
  for (const isLonger of name === 'block moved' ? [false, true] : [false]) {
    const day = `${name}${isLonger ? ', the early block longer' : ''}`;
    results[day] = [];
    for (const hour of HOURS) {
      startCase();
      goTo('42:00');
      const { block, spans } = await enterDay();
      const before = await countedNow();
      assert.deepEqual(before, expectedOf(spans), day);
      const start = hour + 10 / 60;
      const [first, ...others] = spans;
      const end = block.at(-1);
      assert.ok(first && end);
      const answer = await save(block, {
        changes: isLonger ? [{ id: end, timestamp: at(wallTime(LONGER_UNTIL)) }] : [],
        addedBreaks: [{ start: at(wallTime(start)), end: at(wallTime(start + BREAK)) }],
      });
      const expected = withBreak(isLonger ? [{ ...first, until: LONGER_UNTIL }, ...others] : spans, start);
      const after = await countedNow();
      const isRight =
        answer === 'saved'
          ? expected !== null && Bun.deepEquals(after, expectedOf(expected))
          : Bun.deepEquals(after, before);
      results[day].push(isRight ? answer : `WRONG ${answer}`);
    }
  }

/** The break as the correction dialog records it: the time split where it starts and ends, the middle made a break. */
async function breakByCorrections({ from, until, kind, job }: Span, start: number): Promise<string[]> {
  const change = { activityKind: kind, jobId: job };
  const correctFrom = (hour: number, correction: Parameters<typeof correctListed>[2]) =>
    correctListed('42:00', { entryType: 'clock_in', at: wallTime(hour) }, correction);
  const splitAt = (first: number, middle: number) =>
    correctFrom(first, {
      kind: 'split',
      proposedFacts: [
        boundary('clock_in', wallTime(first), change),
        boundary('clock_out', wallTime(middle), change),
        boundary('clock_in', wallTime(middle), change),
        boundary('clock_out', wallTime(until), change),
      ],
    });
  return [
    await splitAt(from, start),
    await splitAt(start, start + BREAK),
    await correctFrom(start, {
      kind: 'reclassify',
      proposedFacts: [boundary('clock_in', wallTime(start), { activityKind: 'break' })],
    }),
  ];
}
const corrected: Record<string, string[]> = {};
for (const name of ['block moved to the other job', 'block made a drive']) {
  startCase();
  goTo('42:00');
  const day = await days[name]?.();
  const target = day?.spans.at(-1);
  assert.ok(day && target);
  const start = target.from + 1;
  corrected[name] = await breakByCorrections(target, start);
  const expected = [
    ...day.spans.slice(0, -1),
    { ...target, until: start },
    span(start, start + BREAK, null, 'break'),
    { ...target, from: start + BREAK },
  ];
  assert.deepEqual(await countedNow(), expectedOf(expected), name);
}
console.info(JSON.stringify({ saves: results, corrected }));
