import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { conventionTestsFor } from './convention-test-inputs';
import { errorCode } from './error-code';
import { unitScanMatches } from './unit-scan-paths';

/** The branch `check:changed` compares with: the merge base of HEAD and this ref. */
export const CHANGED_CHECK_BASE = 'origin/main';

const FORMATTED = /\.(?:ts|tsx|mjs|js|cjs|json|jsonc|css)$/;
const LINTED = /\.(?:ts|tsx|mjs|js|cjs)$/;
const UNIT_TEST = /^lib\/.+\.test\.(?:ts|tsx|mjs)$/;
const SOURCE = /^(lib\/.+)\.(?:ts|tsx|mjs)$/;

export type ChangedCheckPlan = {
  formatted: string[];
  linted: string[];
  /**
   * Changed tests, tests beside changed modules, and tests that name changed files by glob or
   * by path outside lib/, in the runner's sorted order.
   */
  unitTests: string[];
};

/** Only regular files can be read as test sources or passed to a check. */
export function isChangedCheckFile(repositoryRoot: string, file: string): boolean {
  try {
    return statSync(resolve(repositoryRoot, file), { throwIfNoEntry: false })?.isFile() ?? false;
  } catch (error) {
    if (errorCode(error) === 'ENOTDIR') return false;
    throw error;
  }
}

/**
 * Read listed tests and scanner helpers that are still on disk. A tracked file can be deleted or
 * moved before it is staged.
 */
export function testSelectionSourcesOf(
  listed: readonly string[],
  exists: (file: string) => boolean,
  read: (file: string) => string,
): Map<string, string> {
  return new Map(listed.filter(exists).map((file) => [file, read(file)]));
}

/** Whether a test's source names `file`, or a folder of it two levels deep or more, as a string literal. */
function namesPath(source: string, file: string): boolean {
  const segments = file.split('/');
  const paths = [file, ...segments.slice(2).map((_, index) => segments.slice(0, index + 2).join('/'))];
  return paths.some((path) =>
    ["'", '"', '`'].some(
      (quote) => source.includes(`${quote}${path}${quote}`) || source.includes(`${quote}${path}/`),
    ),
  );
}

/** What `check:changed` runs for a set of changed files, each relative to the repository root. */
export function changedCheckPlan(
  changed: readonly string[],
  exists: (file: string) => boolean,
  selectionSources: ReadonlyMap<string, string> = new Map(),
  repositoryRoot = process.cwd(),
): ChangedCheckPlan {
  const unitTests = new Set<string>();
  for (const file of changed) {
    if (UNIT_TEST.test(file)) {
      if (exists(file)) unitTests.add(file);
      continue;
    }
    const stem = SOURCE.exec(file)?.[1];
    if (!stem) continue;
    for (const extension of ['ts', 'tsx', 'mjs']) {
      const candidate = `${stem}.test.${extension}`;
      if (exists(candidate)) unitTests.add(candidate);
    }
  }
  // Convention tests can read files or scan whole folders at runtime.
  const outsideLib = changed.filter((file) => !file.startsWith('lib/'));
  if (changed.length)
    for (const [test, source] of selectionSources)
      if (
        UNIT_TEST.test(test) &&
        (outsideLib.some((file) => namesPath(source, file)) ||
          unitScanMatches({ test, source, files: changed, repositoryRoot }))
      )
        unitTests.add(test);
  for (const test of conventionTestsFor(changed, selectionSources)) unitTests.add(test);
  const present = changed.filter(exists);
  return {
    formatted: present.filter((file) => FORMATTED.test(file)),
    linted: present.filter((file) => LINTED.test(file)),
    unitTests: [...unitTests].map((file) => `./${file}`).sort(),
  };
}
