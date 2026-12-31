// check:changed scans lib/ai/**
// Rule test: the WerkFlow KI transfer budget (check 1 of werk-flow/werkflow-planning#20,
// werk-flow/werkflow-planning#532). lib/testing/fixtures/ki-transfer-budget.ts runs a fixed,
// synthetic, heavy thread through the real route, reader, live broadcast and follow logic and
// measures what each flow costs. The one table below records those numbers; every ceiling follows
// from it, so none can be raised without a flow that really costs more.
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { z } from '@/lib/zod';

const METRICS = ['bytes', 'rows', 'messages'] as const;
type Metric = (typeof METRICS)[number];
const FLOWS = [
  'thread open',
  'live turn, sending tab',
  'live turn, other tab',
  'resume after reload',
  'idle reconnect',
] as const;
type Flow = (typeof FLOWS)[number];

/**
 * What each flow costs on the fixture's thread: 60 turns, 40 shown, and answers of 60 parts 25 ms
 * apart (lib/ai/replay.ts, `langsam`).
 * Bytes are what the client receives (JSON of each response, stream line and live event, the sending
 * tab's own copy of its turn and the first join's catch-up included), rows what the database
 * returned, messages the responses, stream lines and live events.
 */
const RECORDED: Readonly<Record<Flow, Readonly<Record<Metric, number>>>> = {
  'thread open': { bytes: 39_953, rows: 43, messages: 2 },
  'live turn, sending tab': { bytes: 8_336, rows: 23, messages: 40 },
  'live turn, other tab': { bytes: 4_142, rows: 0, messages: 8 },
  'resume after reload': { bytes: 46_540, rows: 46, messages: 9 },
  'idle reconnect': { bytes: 58, rows: 1, messages: 1 },
};

/**
 * The numbers that follow two timers, the replay's pace and the channel's throttle, which a loaded
 * machine stretches. With 200 ms more between two sends, `resume after reload` takes 6 messages
 * instead of 9 and 44 rows instead of 46. Every other number repeats exactly.
 */
const TIMED: Readonly<Record<Flow, readonly Metric[]>> = {
  'thread open': [],
  'live turn, sending tab': ['bytes', 'messages'],
  'live turn, other tab': ['bytes', 'messages'],
  'resume after reload': METRICS,
  'idle reconnect': [],
};
/** The most a timed number may rise above the recorded one, and the recorded one above the measured. */
const TIMED_ROOM = { above: 1.34, below: 2 };

/** Each number that differs from the recorded one, a timed number by more than its room. */
function budgetProblems(
  report: Readonly<Record<string, Readonly<Record<Metric, number>>>>,
  recorded: typeof RECORDED = RECORDED,
): string[] {
  return FLOWS.flatMap((flow) =>
    METRICS.flatMap((metric) => {
      const value = report[flow]?.[metric] ?? Number.POSITIVE_INFINITY;
      const known = recorded[flow][metric];
      const room = TIMED[flow].includes(metric) ? TIMED_ROOM : { above: 1, below: 1 };
      return value > known * room.above || known > value * room.below
        ? [`${flow} ${metric}: ${value}, recorded ${known}`]
        : [];
    }),
  );
}

const measureSchema = z.object({ bytes: z.number(), rows: z.number(), messages: z.number() });
const reportSchema = z.record(z.string(), measureSchema);

async function measure(): Promise<z.infer<typeof reportSchema>> {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../../testing/fixtures/ki-transfer-budget.ts')],
    {
      cwd: resolve(import.meta.dir, '../../..'),
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  const line = stdout.split('\n').find((entry) => entry.startsWith('TRANSFER '));
  expect(line, 'the fixture must print its measurements').toBeDefined();
  return reportSchema.parse(JSON.parse(line?.slice('TRANSFER '.length) ?? '{}'));
}

test('thread open, a live turn, resume after a reload and an idle reconnect cost what is recorded', async () => {
  const report = await measure();
  expect(Object.keys(report).toSorted(), 'the fixture measures each recorded flow, and no other').toEqual(
    [...FLOWS].toSorted(),
  );
  const rows = FLOWS.flatMap((flow) =>
    METRICS.map(
      (metric) => `${flow} ${metric}: ${report[flow]?.[metric]} (recorded ${RECORDED[flow][metric]})`,
    ),
  );
  process.stdout.write(`${rows.join('\n')}\n`);
  expect(
    budgetProblems(report),
    'A flow that sends more than recorded has a cause: find it, never record the higher number. Record the lower number of a flow that sends less.',
  ).toEqual([]);
});

test('an exact number must be the recorded one, and a timed one stays near it', () => {
  const change = (flow: Flow, metric: Metric, value: number): typeof RECORDED => ({
    ...RECORDED,
    [flow]: { ...RECORDED[flow], [metric]: value },
  });
  expect(budgetProblems(RECORDED)).toEqual([]);
  // Exact, whether the flow sends it or the table claims it. #1209: an idle reconnect of 155 bytes.
  for (const [flow, metric, value] of [
    ['idle reconnect', 'bytes', 155],
    ['thread open', 'bytes', 44_000],
    ['thread open', 'bytes', 39_952],
    ['live turn, sending tab', 'rows', 24],
    ['live turn, other tab', 'rows', 1],
  ] as const) {
    expect(budgetProblems(change(flow, metric, value))).toEqual([
      `${flow} ${metric}: ${value}, recorded ${RECORDED[flow][metric]}`,
    ]);
    expect(budgetProblems(RECORDED, change(flow, metric, value))).toEqual([
      `${flow} ${metric}: ${RECORDED[flow][metric]}, recorded ${value}`,
    ]);
  }
  // Timed: a slow machine sends fewer, larger messages. Sending each part on its own takes 63.
  const resumed = (messages: number) => change('resume after reload', 'messages', messages);
  expect(budgetProblems(resumed(5))).toEqual([]);
  expect(budgetProblems(resumed(12))).toEqual([]);
  expect(budgetProblems(resumed(13))).toEqual(['resume after reload messages: 13, recorded 9']);
  expect(budgetProblems(RECORDED, resumed(18))).toEqual([]);
  expect(budgetProblems(RECORDED, resumed(19))).toEqual(['resume after reload messages: 9, recorded 19']);
  expect(budgetProblems(resumed(63), resumed(18))).toEqual(['resume after reload messages: 63, recorded 18']);
});
