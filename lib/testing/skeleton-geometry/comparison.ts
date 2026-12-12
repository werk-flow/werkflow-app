import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '../../zod';

export const SKELETON_EVIDENCE_DIRECTORY = 'skeleton-geometry';

const measurement = z.object({ key: z.string().min(1), breaches: z.array(z.string()) }).strict();

function readMeasurements(runDirectory: string): Map<string, Set<string>> {
  const directory = resolve(runDirectory, SKELETON_EVIDENCE_DIRECTORY);
  const records = new Map<string, Set<string>>();
  for (const file of readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .sort()) {
    const record = measurement.parse(JSON.parse(readFileSync(resolve(directory, file), 'utf8')));
    if (records.has(record.key)) throw new Error(`Duplicate geometry capture: ${record.key}`);
    if (record.breaches.some((breach) => !breach.startsWith(record.key)))
      throw new Error(`A geometry breach belongs to its capture: ${record.key}`);
    records.set(record.key, new Set(record.breaches));
  }
  if (!records.size) throw new Error(`No skeleton geometry measurements in ${directory}`);
  return records;
}

/** Compare every observed key, including known exceptions in two passing runs. */
export function compareSkeletonMeasurements(leftRun: string, rightRun: string) {
  const left = readMeasurements(leftRun);
  const right = readMeasurements(rightRun);
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  const changes = keys.flatMap((key) => {
    const before = left.get(key);
    const after = right.get(key);
    const removed = [...(before ?? [])].filter((breach) => !after?.has(breach)).sort();
    const added = [...(after ?? [])].filter((breach) => !before?.has(breach)).sort();
    return !before || !after || removed.length || added.length
      ? [{ key, missing: !before ? 'left' : !after ? 'right' : null, removed, added }]
      : [];
  });
  return { captures: keys.length, changes };
}
