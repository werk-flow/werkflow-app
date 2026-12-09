// Rule test: every unit test in the repository that lists repository files declares what it scans, so check:changed selects it.
// check:changed scans lib/**/*.{ts,tsx,mjs} apps/mobile/src/**/*.{ts,tsx} {tests,scripts}/**/*.ts
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SELECTION_SOURCES,
  changedCheckPlan,
  isChangedCheckFile,
  testSelectionSourcesOf,
} from './changed-check';
import { trackedFiles } from './tracked-files';

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('every unit test that lists repository files declares its inputs', () => {
  const sources = testSelectionSourcesOf(
    trackedFiles(repositoryRoot, ...SELECTION_SOURCES),
    (file) => isChangedCheckFile(repositoryRoot, file),
    (file) => readFileSync(resolve(repositoryRoot, file), 'utf8'),
  );
  // Any change makes the selector read every scanner; one without a declaration throws.
  expect(() => changedCheckPlan(['lib/any.ts'], () => false, sources)).not.toThrow();
});
