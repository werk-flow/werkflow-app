// A landing builds the phone app on Android and iOS when its diff can change the app, and whenever it cannot tell.
// check:changed scans **
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { workspaceLockChange } from './dependency-change';
import { deviceGraphRoots, deviceReason, PHONE_WORKSPACE } from './device-selection';
import { sourceImportGraph, UNKNOWN_IMPORT_DEPENDENCY } from '../evidence/group-evidence';

const repository = resolve(import.meta.dir, '../../..');
const files = execFileSync('git', ['ls-files', '-z'], { cwd: repository, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const graph = sourceImportGraph(repository, files, deviceGraphRoots(files));
const reason = (changedFiles: readonly string[] | undefined, imports = graph) =>
  deviceReason({
    graph: imports,
    changedFiles,
    dependency: undefined,
    actionJobs: { mobile: ['android', 'ios'], setup: ['fast', 'android'], playwright: ['browser'] },
  });

test('a change to the app or to a workspace package it imports selects the device jobs', () => {
  for (const file of [
    'apps/mobile/app.config.ts',
    'apps/mobile/src/app/ueber.tsx',
    'apps/mobile/e2e/flows/shell.yaml',
    'apps/mobile/assets/icon.png',
    'packages/contracts/src/index.ts',
    'packages/contracts/package.json',
  ])
    expect(reason(['app/page.tsx', file]), file).toContain(`(${file})`);
});

test('a migration with its generated types, a web-only change and a docs change select nothing', () => {
  for (const changed of [
    ['supabase/migrations/20261216000000_x.sql', 'packages/database-types/database.types.ts'],
    ['app/(app)/auftraege/page.tsx', 'components/ui/button.tsx', 'lib/jobs/status.ts', 'package.json'],
    // The shell calls no server yet (werk-flow/werkflow-planning#698).
    ['app/api/field-sync/route.ts', 'lib/field-sync/commands.ts', 'lib/org/action-context.ts'],
    ['docs/technical/architecture.md', 'apps/mobile/README.md'],
    ['.github/actions/playwright/action.yml', 'scripts/ci-plan.ts'],
    [],
  ])
    expect(reason(changed), changed.join()).toBe(undefined);
});

test('the workflow, the actions and the job body of the device jobs select them, and so does an unreadable diff or import', () => {
  for (const file of [
    '.github/workflows/mobile.yml',
    '.github/workflows/ci.yml',
    '.github/actions/mobile/action.yml',
    '.github/actions/setup/action.yml',
    'scripts/ci/job.ts',
    'patches/expo@58.1.1.patch',
  ])
    expect(reason([file]), file).toContain(`(${file})`);
  expect(reason(undefined)).toBe('The diff against the base could not be read');
  const [root] = deviceGraphRoots(files);
  const unresolved = new Map([...graph, ['packages/contracts/src/index.ts', [UNKNOWN_IMPORT_DEPENDENCY]]]);
  unresolved.set(root!, ['packages/contracts/src/index.ts']);
  expect(reason(['packages/database-types/database.types.ts'], unresolved)).toContain('packages/');
});

test("a moved package selects them only when the app's own tree installs it", () => {
  const lock = readFileSync(join(repository, 'bun.lock'), 'utf8');
  const bump = (name: string): string => {
    const entry = `    "${name}": ["${name}@`;
    expect(lock).toContain(entry);
    return lock.replace(entry, `${entry}99.`);
  };
  const change = (after: string) => workspaceLockChange(lock, after, PHONE_WORKSPACE);
  expect(change(lock)).toBe(undefined);
  // expo-router is a dependency of the app, react-native-screens' helper one of a dependency.
  for (const name of ['expo-router', 'react-native', '@react-native/codegen', 'zod'])
    expect(change(bump(name)), name).toBe(`bun.lock: ${name}`);
  for (const name of ['next', '@playwright/test', 'knip']) expect(change(bump(name)), name).toBe(undefined);
  expect(change('{')).toBe('bun.lock cannot be read');
  expect(workspaceLockChange(lock, lock, '@werkflow/absent')).toBe('bun.lock does not hold @werkflow/absent');
  expect(
    deviceReason({ graph, changedFiles: ['bun.lock'], dependency: 'bun.lock: expo', actionJobs: {} }),
  ).toContain('(bun.lock: expo)');
});
