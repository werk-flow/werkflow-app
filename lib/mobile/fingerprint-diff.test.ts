// Expo drops the sources behind a command that failed, so two broken fingerprints are equal. Each
// one is refused before it can read as "no native change".
import { expect, test } from 'bun:test';
import { changedSources, type Fingerprint, fingerprintProblems, parseFingerprint } from './fingerprint-diff';

const contents = (id: string, hash = '1') => ({ type: 'contents' as const, id, reasons: [id], hash });
const file = (filePath: string, hash: string | null = '1', reason = 'expoConfigPlugins') => ({
  type: 'file' as const,
  filePath,
  reasons: [reason],
  hash,
});
const COMPLETE = [
  contents('expoConfig'),
  contents('expoAutolinkingConfig:ios'),
  contents('rncoreAutolinkingConfig:ios'),
  file('src/variant.ts'),
  file('../../node_modules/react-native', '1', 'nativeBuilder'),
];
const fingerprint = (sources: Fingerprint['sources']): Fingerprint => ({ hash: 'x', sources });

test('a fingerprint without a part Expo failed to read is no proof', () => {
  expect(fingerprintProblems(fingerprint(COMPLETE), 'ios', true)).toEqual([]);
  for (const missing of COMPLETE.slice(0, 3)) {
    const rest = COMPLETE.filter((source) => source !== missing);
    expect(fingerprintProblems(fingerprint(rest), 'ios', true)).toEqual([
      expect.stringContaining('the command behind it failed'),
    ]);
  }
  // The other platform's sources do not stand in.
  expect(fingerprintProblems(fingerprint(COMPLETE), 'android', true)).toHaveLength(2);
});

test('a config file that failed to load is no proof on the head, and the base may lack it', () => {
  const unconfigured = fingerprint(COMPLETE.slice(0, 4));
  expect(fingerprintProblems(unconfigured, 'ios', true)).toEqual([
    expect.stringContaining('fingerprint.config.js: the file failed to load'),
  ]);
  expect(fingerprintProblems(unconfigured, 'ios', false)).toEqual([]);
});

test('a source outside the files that start the check is refused, compiled by Expo or not', () => {
  const path = '../../packages/design-tokens/src/colors';
  const compiled = { ...contents(`${path}.js`), reasons: ['expoConfigPlugins'] };
  const sources = [...COMPLETE, file(`${path}.ts`), compiled];
  expect(fingerprintProblems(fingerprint(sources), 'ios', true)).toEqual([
    'packages/design-tokens/src/colors.ts is part of the fingerprint, but lib/mobile/native-change.ts does not name it',
    'packages/design-tokens/src/colors.js is part of the fingerprint, but lib/mobile/native-change.ts does not name it',
  ]);
});

test('the summary names each source that is new, gone or changed', () => {
  const head = [...COMPLETE.slice(1), file('src/variant.ts', '2'), file('plugins/with-camera.ts')];
  expect(changedSources(fingerprint(COMPLETE), fingerprint(head))).toEqual([
    'apps/mobile/plugins/with-camera.ts (new)',
    'apps/mobile/src/variant.ts (changed)',
    'expoConfig (gone)',
  ]);
});

test('output that is no fingerprint is refused', () => {
  expect(() => parseFingerprint('{"hash":"","sources":[]}')).toThrow();
  expect(() => parseFingerprint('Error: no Expo project')).toThrow();
});
