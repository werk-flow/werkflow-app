// Rule test: two pull requests that change different bounds of one lab step merge with plain git; two that change the same bound conflict.
// check:changed scans .prettierrc.json lib/testing/lab-count-references.json
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'bun:test';
import { format, resolveConfig } from 'prettier';

import committedFile from './lab-count-references.json';
import type { LabStepReference } from './lab-counts';
import { ungateLabMetric } from './lab-gate';
import { replayProblems, type LabHistoryEntry } from './lab-history';
import { labReferencesSource, parseLabReferences } from './lab-reference-file';
import { LAB_METRICS } from './lab-steps';
import { temporaryDirectory } from './temporary-directory';

const FILE = 'lab-count-references.json';
const committedPath = resolve(import.meta.dir, FILE);
const references = parseLabReferences(committedFile);

/** The step with the most bounds, so with the most neighbours that could touch. */
const [STEP] = references.steps.toSorted((left, right) => boundsOf(right) - boundsOf(left));
if (!STEP) throw new Error('the reference file holds no step');

function boundsOf(step: LabStepReference): number {
  return Object.keys(step.counts).length + Object.keys(step.payloads).length;
}

/** The text of a file that holds this step alone, as scripts/lab-counts.ts writes it over the base. */
function textOf(step: LabStepReference, base: LabStepReference): Promise<string> {
  const written = { ...references, steps: [step] };
  return formatted(labReferencesSource(written, { ...references, steps: [base] }));
}

async function formatted(source: string): Promise<string> {
  const config = resolve(import.meta.dir, '../../.prettierrc.json');
  return format(source, { ...(await resolveConfig(committedPath, { config })), filepath: committedPath });
}

function onlyStep(text: string): LabStepReference {
  const [step] = parseLabReferences(JSON.parse(text)).steps;
  if (!step) throw new Error('the file lost its step');
  return step;
}

type Change = { bound: string; apply: (step: LabStepReference) => LabStepReference };

/** One accepted change for every count, every payload shape and both digests of the step. */
function changeOfEveryBound(runKey: string, by: number): Change[] {
  const evidence = { runKeys: [runKey], reason: `accepted from ${runKey}` };
  const add = (step: LabStepReference, bounds: Partial<LabStepReference>, entry: LabHistoryEntry) => ({
    ...step,
    ...bounds,
    history: [...step.history, entry],
  });
  const digest = { toDigest: String(by).repeat(64), reason: evidence.reason };
  return [
    ...LAB_METRICS.filter((metric) => STEP?.counts[metric]).map(
      (target): Change => ({
        bound: target,
        apply: (step) => {
          const from = step.counts[target];
          if (!from) throw new Error(`${target} has no bound`);
          const to = { ...from, reference: from.reference + by };
          const counts = { ...step.counts, [target]: to };
          return add(step, { counts }, { kind: 'raise', target, from, to, ...evidence });
        },
      }),
    ),
    ...Object.keys(STEP?.payloads ?? {}).map(
      (target): Change => ({
        bound: target,
        apply: (step) => {
          const from = step.payloads[target];
          if (!from) throw new Error(`${target} has no bound`);
          const encodedBytes = { ...from.encodedBytes, reference: from.encodedBytes.reference + by };
          const to = { ...from, encodedBytes };
          const payloads = { ...step.payloads, [target]: to };
          return add(step, { payloads }, { kind: 'ceiling-accept', target, from, to, ...evidence });
        },
      }),
    ),
    {
      bound: 'measurement digest',
      apply: (step) =>
        add(
          step,
          { context: { ...step.context, measurementDigest: digest.toDigest } },
          { kind: 'carry-over', fromDigest: step.context.measurementDigest, ...digest },
        ),
    },
    {
      bound: 'workload digest',
      apply: (step) =>
        add(
          step,
          { context: { ...step.context, workloadDigest: digest.toDigest } },
          { kind: 'workload-carry-over', fromDigest: step.context.workloadDigest, ...digest },
        ),
    },
  ];
}

const applyAll = (step: LabStepReference, changes: readonly Change[]) =>
  changes.reduce((current, change) => change.apply(current), step);

test('the committed file is what the writer writes, so its layout keeps neighbouring bounds apart', async () => {
  const text = await formatted(labReferencesSource(references, committedFile));
  expect(text).toBe(readFileSync(committedPath, 'utf8'));
});

test.each([
  ['whose bounds have no later entry yet', STEP],
  ['whose bounds each have one', applyAll(STEP, changeOfEveryBound('run-0', 3))],
])(
  'one branch per bound of a step %s all merge and replay; a second branch for a bound conflicts',
  async (_, before) => {
    const folder = temporaryDirectory('lab-reference-merge-');
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgSign=false'];
    const statusOf = (args: readonly string[], input = '') =>
      spawnSync('git', [...identity, ...args], { cwd: folder, input }).status;
    const git = (args: readonly string[], input?: string) => {
      if (statusOf(args, input) !== 0) throw new Error(`git ${args.join(' ')} failed`);
    };
    const baseText = await textOf(before, STEP);
    const base = onlyStep(baseText);
    const first = changeOfEveryBound('run-1', 1);
    const second = changeOfEveryBound('run-2', 2);
    // One process writes `main` and every branch from it; a commit of each would take most of the test's time.
    const commit = (branch: string, text: string, from = '') =>
      `commit refs/heads/${branch}\ncommitter t <t@example.test> 0 +0000\ndata 0\n${from}M 100644 inline ${FILE}\ndata ${Buffer.byteLength(text)}\n${text}\n`;
    const history = [commit('main', baseText)];
    for (const [prefix, changes] of Object.entries({ first, second }))
      for (const [index, change] of changes.entries())
        history.push(
          commit(`${prefix}-${index}`, await textOf(change.apply(base), STEP), 'from refs/heads/main\n'),
        );
    git(['init', '--quiet', '--initial-branch=main']);
    git(['fast-import', '--quiet'], history.join(''));
    git(['reset', '--hard']);

    const conflicts = first.filter((_change, index) => {
      if (statusOf(['merge', '--no-edit', `first-${index}`]) === 0) return false;
      // An open merge would fail every later one, and the list would name bounds that do merge.
      git(['merge', '--abort']);
      return true;
    });
    expect(conflicts.map((change) => change.bound)).toEqual([]);
    const merged = readFileSync(join(folder, FILE), 'utf8');
    expect(replayProblems(onlyStep(merged))).toEqual([]);
    expect(merged).toBe(await textOf(applyAll(base, first), STEP));

    // Exit code 1 is a conflict; any other code but 0 is a broken call.
    const silent = second.filter(
      (_change, index) => statusOf(['merge-tree', '--write-tree', 'main', `second-${index}`]) !== 1,
    );
    expect(silent.map((change) => change.bound)).toEqual([]);
  },
);

test('a missing, changed or reordered entry of a bound does not replay', async () => {
  const change = (run: string, by: number) =>
    changeOfEveryBound(run, by).filter(({ bound }) => bound === 'requests');
  const step = onlyStep(await textOf(applyAll(STEP, [...change('run-1', 1), ...change('run-2', 2)]), STEP));
  expect(replayProblems(step)).toEqual([]);
  const kept = step.history.slice(0, -2);
  const [first, last] = step.history.slice(-2);
  if (first?.kind !== 'raise' || last?.kind !== 'raise') throw new Error('the bound lost its entries');
  const changed = { ...first, to: { ...first.to, reference: first.to.reference + 1 } };
  for (const entries of [[first], [last], [changed, last], [last, first]])
    expect(replayProblems({ ...step, history: [...kept, ...entries] })).not.toEqual([]);
});

test('a removed bound keeps its entry, and a recalibrated step starts a new list from its snapshot', async () => {
  const ungated = ungateLabMetric({
    reference: STEP,
    metric: 'requests',
    runKeys: ['r'],
    reason: 'took two',
  });
  expect(onlyStep(await textOf(ungated, STEP))).toEqual(ungated);
  const [snapshot] = STEP.history;
  if (snapshot?.kind !== 'initial') throw new Error('the step does not open with a calibration');
  const { context, counts, payloads } = snapshot;
  const recalibrated = { ...STEP, context, counts, payloads, history: [snapshot] };
  expect(onlyStep(await textOf(recalibrated, STEP))).toEqual(recalibrated);
});
