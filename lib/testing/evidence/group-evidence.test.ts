import { describe, expect, test } from 'bun:test';
import { BROWSER_INPUT_DRIFT_MESSAGE } from './test-evidence';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  sourceImportGraph,
  UNKNOWN_IMPORT_DEPENDENCY,
  changedInputs,
  groupAttemptKey,
  groupAttemptProblem,
  groupFingerprint,
  groupInputFiles,
  hashValue,
  INPUT_DRIFT_REASON,
  inputsUnchangedBetween,
  isDocumentationInput,
  reusableGroupResult,
  type EvidenceGroup,
  type GroupResult,
  type InputSnapshot,
} from './group-evidence';
import { temporaryDirectory } from '../temporary-directory';

const groups: [EvidenceGroup, EvidenceGroup] = [
  { id: 'people', files: ['tests/people.ts'], sourcePrefixes: ['lib/people'] },
  { id: 'inventory', files: ['tests/inventory.ts'], sourcePrefixes: ['lib/inventory'] },
];
const files = [
  'lib/people/save.ts',
  'lib/inventory/read.ts',
  'tests/people.ts',
  'tests/inventory.ts',
  'lib/auth.ts',
];
const snapshot: InputSnapshot = {
  version: 1,
  environment: hashValue('local'),
  files: Object.fromEntries(files.map((file) => [file, hashValue(file)])),
};
const pass: GroupResult = {
  groupId: 'people',
  fingerprint: hashValue('inputs'),
  status: 'passed',
  startedAt: '2026-09-06T10:00:00.000Z',
  completedAt: '2026-09-06T10:01:00.000Z',
  durationMs: 60000,
  runKey: 'run-one',
  buildId: 'build-one',
  logPath: 'log',
  reason: null,
};

test('runtime Markdown remains qualified while agent guidance uses current static checks', () => {
  expect(isDocumentationInput('app/help/page.mdx')).toBe(false);
  expect(isDocumentationInput('content/help.md')).toBe(false);
  expect(isDocumentationInput('docs/technical/testing.md')).toBe(true);
  expect(isDocumentationInput('AGENTS.md')).toBe(true);
  expect(isDocumentationInput('.agents/skills/testing/SKILL.md')).toBe(true);
  // Tooling no test executes (2026-09-14: an .mcp.json edit invalidated every browser proof).
  // The files that wire verification and review are inputs (audit finding B10, 2026-10-16).
  // The MCP configurations are inputs: a rule test pins them to the staging wrapper.
  for (const file of [
    '.mcp.json',
    '.codex/config.toml',
    '.claude/settings.json',
    '.claude/hooks/any-hook.ts',
    '.codex/hooks.json',
    '.coderabbit.yaml',
  ])
    expect(isDocumentationInput(file)).toBe(false);
  expect(isDocumentationInput('.claude/skills/werkflow-design/SKILL.md')).toBe(true);
  for (const file of [
    't3.json',
    '.gitignore',
    'supabase/.gitignore',
    'tests/audit/README.md',
    'tests/golden/support/notes.md',
  ])
    expect(isDocumentationInput(file)).toBe(true);
  for (const file of [
    'eslint-rules/ui-rules.mjs',
    'bunfig.toml',
    'tests/audit/fixtures/readme.txt',
    'lib/.gitignore-loader.ts',
    'app/mcp.json',
  ])
    expect(isDocumentationInput(file)).toBe(false);
});

describe('independent group proof', () => {
  test("unrelated owned changes preserve a group's proof; shared and imported changes invalidate it", () => {
    const selected = groupInputFiles({ group: groups[0], groups, files, graph: new Map() });
    expect(selected).toEqual(['lib/auth.ts', 'lib/people/save.ts', 'tests/people.ts']);
    const original = groupFingerprint(groups[0], snapshot, selected);
    const change = (file: string): InputSnapshot => ({
      ...snapshot,
      files: { ...snapshot.files, [file]: hashValue('changed') },
    });
    expect(groupFingerprint(groups[0], change('lib/inventory/read.ts'), selected)).toBe(original);
    expect(groupFingerprint(groups[0], change('lib/auth.ts'), selected)).not.toBe(original);
    const imported = groupInputFiles({
      group: groups[0],
      groups,
      files,
      graph: new Map([['lib/people/save.ts', ['lib/inventory/read.ts']]]),
    });
    expect(groupFingerprint(groups[0], change('lib/inventory/read.ts'), imported)).not.toBe(
      groupFingerprint(groups[0], snapshot, imported),
    );
  });
  test('unknown additions, deletion, environment and group definition changes invalidate evidence', () => {
    const selected = groupInputFiles({ group: groups[0], groups, files, graph: new Map() });
    const original = groupFingerprint(groups[0], snapshot, selected);
    const unknownFiles = [...files, 'new-server-entry.ts'];
    expect(groupInputFiles({ group: groups[0], groups, files: unknownFiles, graph: new Map() })).toContain(
      'new-server-entry.ts',
    );
    const removed = { ...snapshot, files: { ...snapshot.files } };
    delete removed.files['lib/people/save.ts'];
    expect(changedInputs(snapshot, removed)).toEqual(['lib/people/save.ts']);
    expect(groupFingerprint(groups[0], removed, selected)).not.toBe(original);
    expect(groupFingerprint(groups[0], { ...snapshot, environment: hashValue('cloud') }, selected)).not.toBe(
      original,
    );
    expect(
      groupFingerprint(
        { ...groups[0], sourcePrefixes: [...groups[0].sourcePrefixes, 'lib/inventory'] },
        snapshot,
        selected,
      ),
    ).not.toBe(original);
  });
  test('never reuses a failed or blocked result, or an older pass hidden by a later failure', () => {
    expect(reusableGroupResult({ groupId: 'people', fingerprint: pass.fingerprint, results: [pass] })).toBe(
      pass,
    );
    const failed: GroupResult = { ...pass, startedAt: '2026-09-06T11:00:00.000Z', status: 'failed' };
    expect(
      reusableGroupResult({ groupId: 'people', fingerprint: pass.fingerprint, results: [pass, failed] }),
    ).toBeUndefined();
    expect(
      reusableGroupResult({ groupId: 'people', fingerprint: hashValue('new'), results: [pass] }),
    ).toBeUndefined();
    expect(
      groupAttemptProblem({ groupId: 'people', fingerprint: pass.fingerprint, results: [pass, failed] }),
    ).toContain('unchanged inputs');
    expect(
      groupAttemptProblem({ groupId: 'people', fingerprint: hashValue('fixed'), results: [failed] }),
    ).toBeUndefined();
  });
  test('a recorded environment diagnosis allows one retry of an attempt without a run; product or harness does not', () => {
    // 2026-10-03: a leftover local row failed sql:security, and nothing could record the diagnosis of a group without a run.
    const failed: GroupResult = {
      ...pass,
      runKey: null,
      startedAt: '2026-09-06T11:00:00.000Z',
      status: 'failed',
    };
    const match = { groupId: 'people', fingerprint: pass.fingerprint };
    expect(groupAttemptProblem({ ...match, results: [failed] })).toContain(
      'test:runs classify people environment',
    );
    expect(
      groupAttemptProblem({ ...match, results: [failed], recoveredAttemptKeys: [groupAttemptKey(failed)] }),
    ).toBeUndefined();
    // The diagnosis names one attempt: a second failure on the same inputs needs a change.
    const again: GroupResult = { ...failed, startedAt: '2026-09-06T12:00:00.000Z' };
    expect(
      groupAttemptProblem({
        ...match,
        results: [failed, again],
        recoveredAttemptKeys: [groupAttemptKey(failed)],
      }),
    ).toContain('unchanged inputs');
    expect(
      groupAttemptProblem({
        ...match,
        results: [failed, again],
        recoveredAttemptKeys: [groupAttemptKey(failed), groupAttemptKey(again)],
      }),
    ).toContain('unchanged inputs');
    // A run key is recovered through its run, never through an attempt diagnosis.
    const browserFailure: GroupResult = { ...failed, runKey: 'run-two' };
    expect(
      groupAttemptProblem({
        ...match,
        results: [browserFailure],
        recoveredAttemptKeys: [groupAttemptKey(browserFailure)],
      }),
    ).toContain('unchanged inputs');
  });
  test('an attempt voided by an input change neither proves nor blocks the group', () => {
    const voided: GroupResult = {
      ...pass,
      startedAt: '2026-09-06T12:00:00.000Z',
      status: 'failed',
      reason: `${INPUT_DRIFT_REASON}: tests/other.spec.ts`,
    };
    expect(
      reusableGroupResult({ groupId: 'people', fingerprint: pass.fingerprint, results: [pass, voided] }),
    ).toBe(pass);
    expect(
      groupAttemptProblem({ groupId: 'people', fingerprint: pass.fingerprint, results: [voided] }),
    ).toBeUndefined();
    // The group runner voids on its candidate fingerprint; its message reaches the result as the reason (2026-09-25: a1 was blocked by one).
    const voidedByRunner: GroupResult = { ...voided, reason: BROWSER_INPUT_DRIFT_MESSAGE };
    expect(
      reusableGroupResult({
        groupId: 'people',
        fingerprint: pass.fingerprint,
        results: [pass, voidedByRunner],
      }),
    ).toBe(pass);
    expect(
      groupAttemptProblem({ groupId: 'people', fingerprint: pass.fingerprint, results: [voidedByRunner] }),
    ).toBeUndefined();
  });
});

test('global entries invalidate consumers through owned transitive imports', () => {
  const extendedFiles = [...files, 'lib/inventory/permission.ts'];
  const graph = new Map([
    ['lib/auth.ts', ['lib/inventory/read.ts']],
    ['lib/inventory/read.ts', ['lib/inventory/permission.ts']],
  ]);
  const selected = groupInputFiles({ group: groups[0], groups, files: extendedFiles, graph });
  expect(selected).toContain('lib/inventory/read.ts');
  expect(selected).toContain('lib/inventory/permission.ts');
  expect(selected).not.toContain('tests/inventory.ts');
  const original = groupFingerprint(groups[0], snapshot, selected);
  const changed = {
    ...snapshot,
    files: { ...snapshot.files, 'lib/inventory/permission.ts': hashValue('changed-permission') },
  };
  expect(groupFingerprint(groups[0], changed, selected)).not.toBe(original);
});

test('already-selected shared imports are traversed and cycles terminate', () => {
  const graph = new Map([
    ['lib/people/save.ts', ['lib/auth.ts']],
    ['lib/auth.ts', ['lib/inventory/read.ts']],
    ['lib/inventory/read.ts', ['lib/auth.ts']],
  ]);
  const selected = groupInputFiles({ group: groups[0], groups, files, graph });
  expect(selected).toContain('lib/inventory/read.ts');
  expect(selected.filter((file) => file === 'lib/auth.ts')).toHaveLength(1);
  expect(selected).not.toContain('tests/inventory.ts');
});

function withImportFiles<T>(
  sources: Readonly<Record<string, string>>,
  check: (root: string, files: string[]) => T,
): T {
  const root = temporaryDirectory('werkflow-import-graph-');
  for (const [file, contents] of Object.entries(sources)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  return check(root, Object.keys(sources));
}

test('computed and unresolved local imports invalidate all group inputs', () => {
  for (const source of [
    'export const load = (name: string) => import(name);',
    'export const load = () => import(`./${moduleName}`);',
    'export { value } from "./missing";',
    'import module = require("./missing");',
    'const module = require(moduleName);',
  ]) {
    withImportFiles(
      { 'lib/people/save.ts': source, 'lib/inventory/read.ts': 'export const value = 1;' },
      (root, listed) => {
        const graph = sourceImportGraph(root, listed);
        expect(graph.get('lib/people/save.ts')).toContain(UNKNOWN_IMPORT_DEPENDENCY);
        expect(groupInputFiles({ group: groups[0], groups, files: listed, graph })).toEqual(
          [...listed].sort(),
        );
      },
    );
  }
});

test('static relative and root imports follow source files including emitted extensions', () => {
  withImportFiles(
    {
      'lib/people/save.ts':
        'import { value } from "../inventory/read.js"; export const load = () => import(`@/lib/inventory/other`);',
      'lib/inventory/read.ts': 'export const value = 1;',
      'lib/inventory/other.ts': 'export const other = 2;',
    },
    (root, listed) => {
      expect(sourceImportGraph(root, listed).get('lib/people/save.ts')).toEqual([
        'lib/inventory/read.ts',
        'lib/inventory/other.ts',
      ]);
    },
  );
});

test('a static import header retains type dependencies and ignores commented-out imports', () => {
  withImportFiles(
    {
      'lib/work.ts':
        "// import './missing';\nimport type { Status } from './status';\nexport type Work = { status: Status };",
      'lib/status.ts': "export type Status = 'open';",
    },
    (root, listed) => {
      expect(sourceImportGraph(root, listed).get('lib/work.ts')).toEqual(['lib/status.ts']);
    },
  );
});

test('an entry-limited import graph parses only the modules its entries reach', () => {
  withImportFiles(
    {
      'tests/support/live.ts': 'import { value } from "../../lib/people/save";',
      'lib/people/save.ts': 'import { value } from "../inventory/read"; export { value };',
      'lib/inventory/read.ts': 'export const value = 1;',
    },
    (root, listed) => {
      // A listed directory with a source extension throws if traversal tries to read it.
      const unreachable = 'tests/support/scenario.ts';
      mkdirSync(join(root, unreachable));
      listed.push(unreachable);
      expect(() => sourceImportGraph(root, listed)).toThrow();
      expect([...sourceImportGraph(root, listed, ['tests/support/live.ts'])]).toEqual([
        ['tests/support/live.ts', ['lib/people/save.ts']],
        ['lib/people/save.ts', ['lib/inventory/read.ts']],
        ['lib/inventory/read.ts', []],
      ]);
    },
  );
});

test('a workspace package import follows the package export to its source file', () => {
  withImportFiles(
    {
      'packages/contracts/package.json': JSON.stringify({
        name: '@werkflow/contracts',
        exports: { '.': './src/index.ts', './today': './src/today.ts' },
      }),
      'packages/contracts/src/index.ts': 'export const value = 1;',
      'packages/contracts/src/today.ts': 'export const today = 1;',
      'lib/people/save.ts':
        'import { value } from "@werkflow/contracts"; import { today } from "@werkflow/contracts/today";',
      'lib/people/read.ts': 'import { other } from "@werkflow/contracts/other";',
    },
    (root, listed) => {
      const graph = sourceImportGraph(root, listed);
      // The manifest maps each import to its file, so an export remap reaches every importer too.
      expect(graph.get('lib/people/save.ts')).toEqual([
        'packages/contracts/src/index.ts',
        'packages/contracts/package.json',
        'packages/contracts/src/today.ts',
      ]);
      // A subpath the package does not export cannot be followed, so it qualifies broadly.
      expect(graph.get('lib/people/read.ts')).toEqual([
        UNKNOWN_IMPORT_DEPENDENCY,
        'packages/contracts/package.json',
      ]);
    },
  );
});

test('a conditional export qualifies broadly, and the package keeps its manifest and plain exports', () => {
  withImportFiles(
    {
      'packages/contracts/package.json': JSON.stringify({
        name: '@werkflow/contracts',
        exports: {
          './today': './src/today.ts',
          './zod': { types: './src/zod.d.ts', default: './src/zod.ts' },
        },
      }),
      'packages/contracts/src/today.ts': 'export const today = 1;',
      'packages/contracts/src/zod.ts': 'export const zod = 1;',
      'lib/people/save.ts': 'import { today } from "@werkflow/contracts/today";',
      'lib/people/read.ts': 'import { zod } from "@werkflow/contracts/zod";',
    },
    (root, listed) => {
      const graph = sourceImportGraph(root, listed);
      expect(graph.get('lib/people/save.ts')).toEqual([
        'packages/contracts/src/today.ts',
        'packages/contracts/package.json',
      ]);
      expect(graph.get('lib/people/read.ts')).toEqual([
        UNKNOWN_IMPORT_DEPENDENCY,
        'packages/contracts/package.json',
      ]);
    },
  );
});

test('ordinary calls and static external packages do not create false import dependencies', () => {
  withImportFiles(
    {
      'lib/people/save.ts':
        'import React from "react"; import { readFile } from "node:fs"; object.require(name); load(name); const text = "import(name)";',
    },
    (root, listed) => {
      expect(sourceImportGraph(root, listed).get('lib/people/save.ts')).toEqual([]);
    },
  );
});

test('additional TypeScript aliases fail broad rather than pretending to be external packages', () => {
  withImportFiles(
    {
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { 'domain/*': ['lib/*'] } } }),
      'lib/people/save.ts': 'import { value } from "domain/inventory/read";',
      'lib/inventory/read.ts': 'export const value = 1;',
    },
    (root, listed) => {
      const graph = sourceImportGraph(root, listed);
      expect(graph.get('lib/people/save.ts')).toContain(UNKNOWN_IMPORT_DEPENDENCY);
      expect(groupInputFiles({ group: groups[0], groups, files: listed, graph })).toEqual([...listed].sort());
    },
  );
});

test('an unresolved import in an unrelated owned test does not select it', () => {
  withImportFiles(
    {
      'tests/people.ts': 'export const value = 1;',
      'tests/inventory.ts': 'export const load = () => import(unknownName);',
    },
    (root, listed) => {
      const selected = groupInputFiles({
        group: groups[0],
        groups,
        files: listed,
        graph: sourceImportGraph(root, listed),
      });
      expect(selected).toEqual(['tests/people.ts']);
    },
  );
});

test('a remapped root alias cannot preserve the former import graph', () => {
  withImportFiles(
    {
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['different-root/*'] } } }),
      'tests/people.ts': 'import { value } from "@/lib/people/save";',
      'lib/people/save.ts': 'export const value = 1;',
    },
    (root, listed) => {
      expect(sourceImportGraph(root, listed).get('tests/people.ts')).toContain(UNKNOWN_IMPORT_DEPENDENCY);
    },
  );
});

test('harness support modules qualify only the groups that import them; config-loaded helpers stay shared', () => {
  const harnessFiles = [
    ...files,
    'tests/golden/support/live.ts',
    'tests/audit/support/a1-steps.ts',
    'tests/golden/support/run-reporter.ts',
    'lib/testing/latency-evidence.ts',
  ];
  const graph = new Map([
    ['tests/people.ts', ['tests/golden/support/live.ts']],
    ['tests/golden/support/live.ts', ['lib/testing/latency-evidence.ts']],
  ]);
  const people = groupInputFiles({ group: groups[0], groups, files: harnessFiles, graph });
  expect(people).toContain('tests/golden/support/live.ts');
  expect(people).toContain('lib/testing/latency-evidence.ts');
  expect(people).not.toContain('tests/audit/support/a1-steps.ts');
  expect(people).toContain('tests/golden/support/run-reporter.ts');
  const inventory = groupInputFiles({ group: groups[1], groups, files: harnessFiles, graph });
  expect(inventory).not.toContain('tests/golden/support/live.ts');
  expect(inventory).not.toContain('lib/testing/latency-evidence.ts');
  expect(inventory).toContain('tests/golden/support/run-reporter.ts');
});

test('a domain support module qualifies only the groups whose specs import it', () => {
  // The monoliths steps.ts and db.ts qualified every browser group; the domain split of 2026-09-25 exists for this rule.
  const domainFiles = [
    ...files,
    'tests/golden/support/steps/calendar.ts',
    'tests/golden/support/steps/shared.ts',
    'tests/golden/support/db/customers.ts',
  ];
  const graph = new Map([
    ['tests/people.ts', ['tests/golden/support/steps/calendar.ts']],
    ['tests/golden/support/steps/calendar.ts', ['tests/golden/support/steps/shared.ts']],
    ['tests/inventory.ts', ['tests/golden/support/db/customers.ts']],
  ]);
  const people = groupInputFiles({ group: groups[0], groups, files: domainFiles, graph });
  expect(people).toContain('tests/golden/support/steps/calendar.ts');
  expect(people).toContain('tests/golden/support/steps/shared.ts');
  expect(people).not.toContain('tests/golden/support/db/customers.ts');
  const inventory = groupInputFiles({ group: groups[1], groups, files: domainFiles, graph });
  expect(inventory).toContain('tests/golden/support/db/customers.ts');
  expect(inventory).not.toContain('tests/golden/support/steps/calendar.ts');
});

test('a pass recorded under a wider input set is reused when every current input is unchanged', () => {
  const inputs = ['lib/people/save.ts', 'lib/auth.ts'];
  const recorded: GroupResult = { ...pass, fingerprint: hashValue('older-rule'), snapshot };
  expect(inputsUnchangedBetween(snapshot, snapshot, inputs)).toBe(true);
  expect(
    reusableGroupResult({
      groupId: 'people',
      fingerprint: hashValue('new-rule'),
      inputs,
      snapshot,
      results: [recorded],
    }),
  ).toBe(recorded);
  const changed = { ...snapshot, files: { ...snapshot.files, 'lib/auth.ts': hashValue('changed-auth') } };
  expect(inputsUnchangedBetween(snapshot, changed, inputs)).toBe(false);
  expect(
    reusableGroupResult({
      groupId: 'people',
      fingerprint: hashValue('new-rule'),
      inputs,
      snapshot: changed,
      results: [recorded],
    }),
  ).toBeUndefined();
  const otherEnvironment = { ...snapshot, environment: hashValue('cloud') };
  expect(
    reusableGroupResult({
      groupId: 'people',
      fingerprint: hashValue('new-rule'),
      inputs,
      snapshot: otherEnvironment,
      results: [recorded],
    }),
  ).toBeUndefined();
  const laterFailure: GroupResult = { ...recorded, startedAt: '2026-09-06T11:00:00.000Z', status: 'failed' };
  expect(
    reusableGroupResult({
      groupId: 'people',
      fingerprint: hashValue('new-rule'),
      inputs,
      snapshot,
      results: [recorded, laterFailure],
    }),
  ).toBeUndefined();
  expect(
    groupAttemptProblem({
      groupId: 'people',
      fingerprint: hashValue('new-rule'),
      inputs,
      snapshot,
      results: [recorded, laterFailure],
    }),
  ).toContain('unchanged inputs');
});

test('removing a file invalidates whole-repository unit proof and allows a repaired failure to run', () => {
  const removed = { ...snapshot, files: { ...snapshot.files } };
  delete removed.files['lib/people/save.ts'];
  const failed: GroupResult = { ...pass, groupId: 'unit:all', status: 'failed', runKey: null, snapshot };
  const match = {
    groupId: 'unit:all',
    fingerprint: hashValue('deleted-file'),
    inputs: Object.keys(removed.files),
    snapshot: removed,
  };
  expect(groupAttemptProblem({ ...match, results: [failed] })).toBeUndefined();
  expect(reusableGroupResult({ ...match, results: [{ ...failed, status: 'passed' }] })).toBeUndefined();
  expect(
    groupAttemptProblem({ ...match, inputs: Object.keys(snapshot.files), snapshot, results: [failed] }),
  ).toContain('unchanged inputs');
});
