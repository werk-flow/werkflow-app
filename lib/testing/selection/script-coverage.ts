import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { scriptTestImports } from '../evidence/group-evidence';
import type { TestGroup } from './test-groups';
import { SCRIPT_UNIT_COVERAGE, type ScriptUnitCoverage } from './unit-script-inputs';

function referencesScript(file: string, text: string, path: string): boolean {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  function visit(node: ts.Node): boolean | undefined {
    if (ts.isStringLiteralLike(node) && (node.text === path || node.text.endsWith('/' + path))) return true;
    return ts.forEachChild(node, visit);
  }
  return visit(source) === true;
}

/** Each explicit script trigger must name a tracked unit test and the delegation or script it tests. */
export function scriptCoverageProblems({
  repositoryRoot,
  tracked,
  groups,
  coverage = SCRIPT_UNIT_COVERAGE,
}: {
  repositoryRoot: string;
  tracked: ReadonlySet<string>;
  groups: readonly TestGroup[];
  coverage?: readonly ScriptUnitCoverage[];
}): string[] {
  const unitFiles = new Set(groups.filter(({ kind }) => kind === 'unit').flatMap(({ files }) => files));
  const scripts = coverage.filter((entry) => 'coveredBy' in entry);
  const imports = scriptTestImports(
    repositoryRoot,
    tracked,
    scripts.map(({ path }) => path),
    scripts.flatMap(({ coveredBy }) => coveredBy.map(({ test }) => test)),
  );
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const entry of coverage) {
    const { path } = entry;
    if (seen.has(path))
      problems.push(`Duplicate script coverage for ${path}. Combine its tests in one entry.`);
    seen.add(path);
    if (!tracked.has(path)) {
      problems.push(`Script coverage names missing or untracked ${path}. Update or remove the entry.`);
      continue;
    }
    const testFiles = 'coveredBy' in entry ? entry.coveredBy.map(({ test }) => test) : entry.tests;
    for (const test of new Set(testFiles))
      if (!tracked.has(test) || !unitFiles.has(test))
        problems.push(`Script ${path} names ${test}, which must exist in the tracked unit suite.`);

    if ('coveredBy' in entry) {
      if (!path.endsWith('.ts'))
        problems.push(`Script ${path} must name unit tests that reference its path directly.`);
      for (const { module, test } of entry.coveredBy) {
        if (!module.startsWith('lib/') || !imports.get(path)?.has(module))
          problems.push(
            `Script ${path} does not statically import ${module}. Name the lib module it delegates to.`,
          );
        if (unitFiles.has(test) && tracked.has(test) && !imports.get(test)?.has(module))
          problems.push(
            `Script ${path} names ${test}, which does not import ${module}. Name a unit test that exercises the module.`,
          );
      }
    } else {
      for (const test of entry.tests)
        if (
          unitFiles.has(test) &&
          tracked.has(test) &&
          !referencesScript(test, readFileSync(resolve(repositoryRoot, test), 'utf8'), path)
        )
          problems.push(
            `Script ${path} is absent from ${test}. Name a unit test that exercises the script and references its path.`,
          );
    }
  }
  return problems;
}
