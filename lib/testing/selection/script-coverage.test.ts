import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import { testExecutionPaths } from './test-execution-paths';
import { scriptCoverageProblems } from './script-coverage';
import type { TestGroup } from './test-groups';
import type { ScriptUnitCoverage } from './unit-script-inputs';

const script = 'scripts/run.ts';
const shell = 'scripts/run.sh';
const modulePath = 'lib/run.ts';
const unit = 'lib/run.test.ts';
const moduleCoverage: ScriptUnitCoverage = { path: script, coveredBy: [{ module: modulePath, test: unit }] };

function check(
  input: {
    scriptText?: string;
    testText?: string;
    unitFiles?: string[];
    coverage?: readonly ScriptUnitCoverage[];
  } = {},
): string[] {
  const repositoryRoot = temporaryDirectory('script-coverage-');
  const files = {
    [script]: input.scriptText ?? "import { run } from '../lib/run'; run();",
    [shell]: '#!/bin/sh\nexit 0\n',
    [modulePath]: 'export function run() { return 1; }',
    [unit]: input.testText ?? "import { run } from './run'; expect(run()).toBe(1);",
  };
  for (const [file, text] of Object.entries(files)) {
    const target = join(repositoryRoot, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const groups: TestGroup[] = [
    {
      id: 'unit:all',
      kind: 'unit',
      files: input.unitFiles ?? [unit],
      scopes: ['*'],
      isolation: 'process',
      timing: { requireFreshness: false, requireReadiness: false, exclusive: false },
    },
  ];
  return scriptCoverageProblems({
    repositoryRoot,
    tracked: new Set(Object.keys(files)),
    groups,
    coverage: input.coverage ?? [moduleCoverage],
  });
}

test('repository scripts need an actual unit test of a statically imported module', () => {
  expect(check()).toEqual([]);
  expect(check({ testText: "const { run } = await import('./run'); expect(run()).toBe(1);" })).toEqual([]);
  expect(check({ scriptText: "await import('../lib/run');" })).toEqual([
    `Script ${script} does not statically import ${modulePath}. Name the lib module it delegates to.`,
  ]);
  expect(check({ scriptText: "import { type Run } from '../lib/run';" })).toEqual([
    `Script ${script} does not statically import ${modulePath}. Name the lib module it delegates to.`,
  ]);
  expect(check({ testText: "import type { Run } from './run';" })).toEqual([
    `Script ${script} names ${unit}, which does not import ${modulePath}. Name a unit test that exercises the module.`,
  ]);
});

test('each named test must be tracked and registered in the unit suite', () => {
  const missing = 'lib/missing.test.ts';
  expect(check({ unitFiles: [] })).toEqual([
    `Script ${script} names ${unit}, which must exist in the tracked unit suite.`,
  ]);
  expect(check({ unitFiles: [missing], coverage: [{ path: script, tests: [missing] }] })).toEqual([
    `Script ${script} names ${missing}, which must exist in the tracked unit suite.`,
  ]);
});

test('direct tests reference the actual shell path in executable source', () => {
  const coverage: readonly ScriptUnitCoverage[] = [{ path: shell, tests: [unit] }];
  expect(check({ coverage, testText: `Bun.spawn(['bash', '${shell}']);` })).toEqual([]);
  expect(
    check({
      coverage,
      testText: `Bun.spawn(['bash', './${shell}'], { cwd: resolve(import.meta.dir, '..') });`,
    }),
  ).toEqual([]);
  expect(check({ coverage, testText: `const label = '${shell}';` })).toEqual([
    `Script ${shell} is absent from ${unit}. Pass its path to an import, invocation or file read in the unit test.`,
  ]);
  expect(check({ coverage, testText: `// ${shell}` })).toEqual([
    `Script ${shell} is absent from ${unit}. Pass its path to an import, invocation or file read in the unit test.`,
  ]);
});

test('a file read consumes the inner declaration and leaves the shadowed path unused', () => {
  const paths = testExecutionPaths(
    unit,
    `
    const path = "scripts/run.sh";
    {
      const path = "scripts/other.sh";
      readFileSync(path);
    }
  `,
  );
  expect([...paths]).toEqual(['scripts/other.sh']);
});
