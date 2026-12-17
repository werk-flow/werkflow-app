// Reads what `@expo/fingerprint` prints, for scripts/ci/native-fingerprint.ts. Expo swallows most of
// its own failures: an app.config.ts, an autolinking run or a fingerprint.config.js that throws
// only leaves its sources out. Two incomplete fingerprints are equal, so each one is checked first.
import { join } from 'node:path/posix';
import { z } from '../zod';
import { isNativeInput, type Platform } from './native-change';

const source = z.object({
  type: z.enum(['file', 'dir', 'contents', 'package']),
  id: z.string().optional(),
  filePath: z.string().optional(),
  reasons: z.array(z.string()),
  hash: z.string().nullable(),
});
const fingerprintSchema = z.object({ hash: z.string().min(1), sources: z.array(source) });
export type Fingerprint = z.infer<typeof fingerprintSchema>;

export const parseFingerprint = (output: string): Fingerprint => fingerprintSchema.parse(JSON.parse(output));

/** The file or folder behind a source, from the repository's root. Expo names a module it compiled, such as a TypeScript plugin, by `id`. */
function pathOf({ id, filePath, reasons }: Fingerprint['sources'][number]): string | undefined {
  const path = filePath ?? (reasons.includes('expoConfigPlugins') ? id : undefined);
  return path === undefined ? undefined : join('apps/mobile', path);
}
const sourceName = (entry: Fingerprint['sources'][number]): string => pathOf(entry) ?? entry.id ?? entry.type;

/** Why a fingerprint misses a part of the app, or is built from a file that does not start the check. */
export function fingerprintProblems(
  { sources }: Fingerprint,
  platform: Platform,
  /** Whether fingerprint.config.js must have added its sources. The base's version may know others. */
  configured: boolean,
): string[] {
  const ids = new Set(sources.map(sourceName));
  const missing = ['expoConfig', `expoAutolinkingConfig:${platform}`, `rncoreAutolinkingConfig:${platform}`]
    .filter((id) => !ids.has(id))
    .map((id) => `Expo left out ${id}: the command behind it failed`);
  if (configured && !sources.some(({ reasons }) => reasons.includes('nativeBuilder')))
    missing.push('Expo left out the sources of apps/mobile/fingerprint.config.js: the file failed to load');
  const unwatched = sources
    .flatMap((entry) => pathOf(entry) ?? [])
    .filter((file) => !/(^|\/)node_modules\//.test(file) && !isNativeInput(file))
    .map((file) => `${file} is part of the fingerprint, but lib/mobile/native-change.ts does not name it`);
  return [...missing, ...unwatched];
}

/** The sources that differ between two fingerprints, named from the repository's root and sorted. */
export function changedSources(base: Fingerprint, head: Fingerprint): string[] {
  const hashes = ({ sources }: Fingerprint) =>
    new Map(sources.map((entry) => [sourceName(entry), entry.hash]));
  const before = hashes(base);
  const after = hashes(head);
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((name) => before.get(name) !== after.get(name))
    .map((name) => `${name} (${!before.has(name) ? 'new' : !after.has(name) ? 'gone' : 'changed'})`)
    .sort();
}
