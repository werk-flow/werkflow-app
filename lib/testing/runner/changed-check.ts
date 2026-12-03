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
   * Changed unit test files, the test files beside changed modules, and the unit tests that name a
   * changed source outside lib/ by path or glob, in the runner's sorted order.
   */
  unitTests: string[];
};

/**
 * The source of each unit test git lists that is still on disk: `git ls-files` keeps listing a
 * tracked test deleted or moved before it is staged.
 */
export function unitTestSourcesOf(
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

/** A literal Bun.Glob pattern can name repository paths that a test scans at runtime. */
function namesGlob(source: string, files: readonly string[]): boolean {
  for (const [, , pattern] of source.matchAll(/\bnew\s+Bun\.Glob\(\s*(['"`])([^'"`\\\r\n]+)\1\s*\)/g)) {
    if (pattern === undefined) continue;
    const glob = new Bun.Glob(pattern);
    if (files.some((file) => glob.match(file))) return true;
  }
  return false;
}

/** What `check:changed` runs for a set of changed files, each relative to the repository root. */
export function changedCheckPlan(
  changed: readonly string[],
  exists: (file: string) => boolean,
  unitTestSources: ReadonlyMap<string, string> = new Map(),
): ChangedCheckPlan {
  const unitTests = new Set<string>();
  for (const file of changed) {
    if (UNIT_TEST.test(file)) {
      unitTests.add(file);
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
  if (outsideLib.length)
    for (const [test, source] of unitTestSources)
      if (outsideLib.some((file) => namesPath(source, file)) || namesGlob(source, outsideLib))
        unitTests.add(test);
  return {
    formatted: changed.filter((file) => FORMATTED.test(file)),
    linted: changed.filter((file) => LINTED.test(file)),
    unitTests: [...unitTests].map((file) => `./${file}`).sort(),
  };
}
