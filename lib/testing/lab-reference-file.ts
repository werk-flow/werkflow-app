import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { labReferencesSchema, type LabReferences, type LabStepReference } from './lab-counts';
import type { LabHistoryEntry } from './lab-history';
import { LAB_METRICS } from './lab-steps';

/**
 * The layout of lib/testing/lab-count-references.json, made so that git merges
 * two pull requests that change different bounds of one step, also in GitHub's
 * merge queue, which runs no merge driver. A step's `history` list opens with
 * its snapshot and keeps the entries it holds. Every later entry stands in the
 * `changes` list of the bound it changed, so two entries conflict when they
 * change the same bound. So do two new request shapes that sort next to each
 * other. Readers get one flat history: `replayProblems` proves the order within
 * a bound, because each entry starts from the bound the one before it wrote.
 */

const changesSchema = z.array(z.unknown()).default([]);
const slotsSchema = z.record(z.string(), z.looseObject({ changes: changesSchema }));
const fileSchema = z.looseObject({
  steps: z.array(
    z.looseObject({
      stepId: z.string(),
      context: z.looseObject({ measurementChanges: changesSchema, workloadChanges: changesSchema }),
      counts: slotsSchema,
      payloads: slotsSchema,
      history: z.array(z.unknown()),
    }),
  ),
});

/** Splits the slots into their bounds and their entries; a slot whose bound was removed holds entries only. */
function readSlots(slots: z.infer<typeof slotsSchema>) {
  const bounds: Record<string, unknown> = {};
  const entries: unknown[] = [];
  for (const [target, { changes, ...bound }] of Object.entries(slots)) {
    entries.push(...changes);
    if (Object.keys(bound).length) bounds[target] = bound;
  }
  return { bounds, entries };
}

/** The references of the parsed file. Each step's history is flat: its list, then the entries of each bound. */
export function parseLabReferences(raw: unknown): LabReferences {
  const file = fileSchema.parse(raw);
  return labReferencesSchema.parse({
    ...file,
    steps: file.steps.map((step) => {
      const { measurementChanges, workloadChanges, ...context } = step.context;
      const counts = readSlots(step.counts);
      const payloads = readSlots(step.payloads);
      return {
        ...step,
        context,
        counts: counts.bounds,
        payloads: payloads.bounds,
        history: [
          ...step.history,
          ...measurementChanges,
          ...workloadChanges,
          ...counts.entries,
          ...payloads.entries,
        ],
      };
    }),
  });
}

/** The name of the slot an entry belongs to: its count or payload shape, or the digest move it records. */
const slotOf = (entry: LabHistoryEntry): string => ('target' in entry ? entry.target : entry.kind);
const NO_SHAPE: ReadonlySet<string> = new Set([...LAB_METRICS, 'carry-over', 'workload-carry-over']);

/** Each target's bound behind the entries that changed it. A removed bound leaves its entries. */
function writeSlots(
  targets: readonly string[],
  bounds: Readonly<Record<string, object | undefined>>,
  changes: ReadonlyMap<string, LabHistoryEntry[]>,
) {
  return Object.fromEntries(
    targets
      .filter((target) => bounds[target] ?? changes.has(target))
      .map((target) => [target, { changes: changes.get(target), ...bounds[target] }]),
  );
}

function stepSource(step: LabStepReference, kept: number): string {
  const { workloadDigest, ...measured } = step.context;
  const changes = Map.groupBy(step.history.slice(kept), slotOf);
  const shapes = new Set([...Object.keys(step.payloads), ...changes.keys()]).difference(NO_SHAPE);
  const source = JSON.stringify({
    ...step,
    // The two digests stand apart, so a pull request that moves one merges with one that moves the other.
    context: {
      measurementChanges: changes.get('carry-over'),
      ...measured,
      workloadChanges: changes.get('workload-carry-over'),
      workloadDigest,
    },
    counts: null,
    payloads: writeSlots([...shapes].sort(), step.payloads, changes),
    history: step.history.slice(0, kept),
  });
  // Prettier keeps an object open when its source is. On one line each, two neighbouring counts would conflict.
  const counts = JSON.stringify(writeSlots(LAB_METRICS, step.counts, changes), null, 2);
  return source.replace('"counts":null', () => `"counts":${counts}`);
}

/**
 * The file's JSON, for Prettier to format. `stored` is the parsed file it
 * replaces: a step keeps the `history` list stored there, and a recalibrated
 * step starts a new one from its snapshot.
 */
export function labReferencesSource(references: LabReferences, stored: unknown): string {
  const lists = fileSchema.parse(stored).steps;
  const steps = references.steps.map((step) => {
    const list = lists.find(
      ({ stepId, history }) =>
        stepId === step.stepId && isDeepStrictEqual(step.history.slice(0, history.length), history),
    );
    return stepSource(step, list?.history.length ?? 1);
  });
  return JSON.stringify({ ...references, steps: [] }).replace(
    '"steps":[]',
    () => `"steps":[${steps.join()}]`,
  );
}
