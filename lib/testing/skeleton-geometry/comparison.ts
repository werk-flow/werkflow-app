import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '../../zod';
import { baselineFailures, type SkeletonBaseline } from './baseline';

export const SKELETON_EVIDENCE_DIRECTORY = 'skeleton-geometry';
const measurement = z
  .object({
    key: z.string().min(1),
    breaches: z.array(z.string()),
    mayAppear: z.array(z.string()).default([]),
  })
  .strict();
type Measurement = z.infer<typeof measurement>;

function readMeasurements(runDirectory: string): Map<string, Measurement> {
  const directory = resolve(runDirectory, SKELETON_EVIDENCE_DIRECTORY);
  const records = new Map<string, Measurement>();
  for (const file of readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .sort()) {
    const record = measurement.parse(JSON.parse(readFileSync(resolve(directory, file), 'utf8')));
    if (records.has(record.key)) throw new Error(`Duplicate geometry capture: ${record.key}`);
    if (record.breaches.some((breach) => !breach.startsWith(record.key)))
      throw new Error(`A geometry breach belongs to its capture: ${record.key}`);
    if (record.mayAppear.some((breach) => !record.breaches.includes(breach)))
      throw new Error(`Optional keys need a recorded witness: ${record.key}`);
    records.set(record.key, record);
  }
  if (!records.size) throw new Error(`No skeleton geometry measurements in ${directory}`);
  return records;
}

/** Compare exact keys; only baseline-listed, witnessed optional server keys may disappear. */
export function compareSkeletonMeasurements(leftRun: string, rightRun: string, baseline?: SkeletonBaseline) {
  const left = readMeasurements(leftRun);
  const right = readMeasurements(rightRun);
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  const changes = keys.flatMap((key) => {
    const before = left.get(key);
    const after = right.get(key);
    const mayDisappear = (key: string, record: Measurement | undefined): boolean =>
      baseline?.mayAppear.includes(key) === true && record?.mayAppear.includes(key) === true;
    const removed = [...new Set(before?.breaches ?? [])]
      .filter((breach) => !after?.breaches.includes(breach) && !mayDisappear(breach, before))
      .sort();
    const added = [...new Set(after?.breaches ?? [])]
      .filter((breach) => !before?.breaches.includes(breach) && !mayDisappear(breach, after))
      .sort();
    return !before || !after || removed.length || added.length
      ? [{ key, missing: !before ? 'left' : !after ? 'right' : null, removed, added }]
      : [];
  });
  const failures = baseline
    ? [...left.values(), ...right.values()].map((record) => baselineFailures(record, baseline))
    : [];
  return {
    captures: keys.length,
    changes,
    unknown: [...new Set(failures.flatMap((failure) => failure.unknown))].sort(),
    missing: [...new Set(failures.flatMap((failure) => failure.missing))].sort(),
    unprovenOptional: [...new Set(failures.flatMap((failure) => failure.unprovenOptional))].sort(),
  };
}
