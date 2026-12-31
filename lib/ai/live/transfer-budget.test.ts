// check:changed scans lib/ai/**
// Rule test: the WerkFlow KI transfer budget (check 1 of werk-flow/werkflow-planning#20,
// werk-flow/werkflow-planning#532). lib/testing/fixtures/ki-transfer-budget.ts runs a fixed,
// synthetic, heavy thread through the real route, reader, live broadcast and follow logic and
// measures what each flow costs. Each number has a ceiling beside the value measured when it was
// set. A run over a ceiling fails, and so does a ceiling or a recorded value that leaves more room than
// HEADROOM: a raised ceiling needs a flow that really costs more, and both changed numbers show it in
// the diff.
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
 * Measured at the commit that set the ceilings, on the fixture's thread: 60 turns, 40 shown, and
 * answers of 60 parts 25 ms apart (lib/ai/replay.ts, `langsam`).
 * Bytes are what the client receives (JSON of each response, stream line and live event, the sending
 * tab's own copy of its turn and the first join's catch-up included), rows what the database
 * returned, messages the responses, stream lines and live events.
 */
const TRANSFER_MEASURED: Readonly<Record<Flow, Readonly<Record<Metric, number>>>> = {
  'thread open': { bytes: 39_953, rows: 43, messages: 2 },
  'live turn, sending tab': { bytes: 8_179, rows: 21, messages: 39 },
  'live turn, other tab': { bytes: 4_182, rows: 0, messages: 9 },
  'resume after reload': { bytes: 46_452, rows: 46, messages: 10 },
  'idle reconnect': { bytes: 58, rows: 1, messages: 1 },
};

/**
 * The live turn's messages follow two timers, the replay's pace and the channel's throttle, which a
 * loaded machine stretches, so those flows carry about 30 % headroom; per-delta sending would triple
 * them. Every other number repeats exactly.
 */
const TRANSFER_CEILINGS: Readonly<Record<Flow, Readonly<Record<Metric, number>>>> = {
  'thread open': { bytes: 44_000, rows: 43, messages: 2 },
  'live turn, sending tab': { bytes: 9_600, rows: 24, messages: 48 },
  'live turn, other tab': { bytes: 5_000, rows: 0, messages: 12 },
  'resume after reload': { bytes: 52_000, rows: 50, messages: 13 },
  'idle reconnect': { bytes: 64, rows: 1, messages: 1 },
};

/** The most a ceiling may lie above its recorded value, and a recorded value above today's. */
const HEADROOM = 1.34;

/** Each number that is over its ceiling, or whose ceiling no longer holds what the flow really costs. */
function budgetProblems(
  report: Readonly<Record<string, Readonly<Record<Metric, number>>>>,
  recorded: typeof TRANSFER_MEASURED,
  ceilings: typeof TRANSFER_CEILINGS,
): string[] {
  return FLOWS.flatMap((flow) =>
    METRICS.flatMap((metric) => {
      const value = report[flow]?.[metric] ?? Number.POSITIVE_INFINITY;
      const known = recorded[flow][metric];
      const ceiling = ceilings[flow][metric];
      return [
        ...(value > ceiling ? [`${flow} ${metric}: ${value} > ${ceiling}`] : []),
        ...(ceiling > known * HEADROOM
          ? [`${flow} ${metric}: the ceiling ${ceiling} leaves too much room above the recorded ${known}`]
          : []),
        ...(known > value * HEADROOM
          ? [`${flow} ${metric}: ${known} is recorded, but the flow sends ${value}`]
          : []),
      ];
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

test('thread open, a live turn, resume after a reload and an idle reconnect stay within their transfer ceilings', async () => {
  const report = await measure();
  expect(
    Object.keys(report).toSorted(),
    'the fixture measures each flow with a ceiling, and no other',
  ).toEqual([...FLOWS].toSorted());
  const rows = FLOWS.flatMap((flow) =>
    METRICS.map(
      (metric) =>
        `${flow} ${metric}: ${report[flow]?.[metric]} (recorded ${TRANSFER_MEASURED[flow][metric]}, ceiling ${TRANSFER_CEILINGS[flow][metric]})`,
    ),
  );
  process.stdout.write(`${rows.join('\n')}\n`);
  expect(
    budgetProblems(report, TRANSFER_MEASURED, TRANSFER_CEILINGS),
    'A flow that sends more than its ceiling has a cause: find it, never raise the ceiling. Lower the recorded value and the ceiling of a flow that sends less.',
  ).toEqual([]);
});

test('a raised ceiling fails, alone or with an invented recorded value', () => {
  const flow = 'idle reconnect';
  const raised = (table: typeof TRANSFER_MEASURED, bytes: number): typeof TRANSFER_MEASURED => ({
    ...table,
    [flow]: { ...table[flow], bytes },
  });
  const problems = (recorded: typeof TRANSFER_MEASURED, ceilings: typeof TRANSFER_CEILINGS) =>
    budgetProblems(TRANSFER_MEASURED, recorded, ceilings);
  expect(problems(TRANSFER_MEASURED, TRANSFER_CEILINGS)).toEqual([]);
  expect(problems(TRANSFER_MEASURED, raised(TRANSFER_CEILINGS, 155))).toEqual([
    'idle reconnect bytes: the ceiling 155 leaves too much room above the recorded 58',
  ]);
  expect(problems(raised(TRANSFER_MEASURED, 150), raised(TRANSFER_CEILINGS, 155))).toEqual([
    'idle reconnect bytes: 150 is recorded, but the flow sends 58',
  ]);
  // #1209: the flow itself sent more.
  expect(budgetProblems(raised(TRANSFER_MEASURED, 155), TRANSFER_MEASURED, TRANSFER_CEILINGS)).toEqual([
    'idle reconnect bytes: 155 > 64',
  ]);
});
