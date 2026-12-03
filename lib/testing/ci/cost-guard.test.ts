import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { ciPlan, type CiGroup } from '../selection/ci-plan';
import { fastTierPlan } from '../selection/fast-tier';
import { readGroupDurations } from '../selection/group-durations';
import { integrationCost } from '../selection/integration-cost';
import { getTestGroups } from '../selection/test-groups';
import { verifyIntegrationCost } from './cost-guard';
import type { GitHubRead } from './list-growth-approval';

const root = resolve(import.meta.dir, '../../..');
const repository = 'werk-flow/werkflow-app';
const realGroups = getTestGroups(root);
const durations = readGroupDurations(root);
const forbidGitHub = (): never => {
  throw new Error('This verdict needs no GitHub request.');
};
const actualGroup = (group: (typeof realGroups)[number]): CiGroup => ({
  ...group,
  executionInputs: group.files,
  trigger: group.changeTrigger,
});

function replay(
  changedFiles: string[],
  dependencies: Parameters<typeof ciPlan>[0]['dependencies'] = {},
  groups: CiGroup[] = realGroups.map(actualGroup),
) {
  const plan = ciPlan({
    groups,
    changedFiles,
    dependencies,
    durations,
    fullRun: undefined,
    runnerModules: [],
    rowChanges: [],
    actionJobs: {},
  });
  const fast = fastTierPlan({
    groups: realGroups,
    changedFiles,
    graph: new Map(),
    fullReason: plan.fullReason,
    everyGroupOf: plan.tooling.fast,
    rowChanges: [],
    tailwindScans: () => false,
  });
  return { cost: integrationCost(plan, fast, durations), fullReason: plan.fullReason };
}

test.each([
  // #780, #716 and #773, with their decisive changed files and the Step 1 lockfile classifications.
  { pr: 780, file: 'bun.lock', reason: 'bun.lock: semver through runtime dependency next' },
  { pr: 716, file: 'next.config.ts', reason: 'next.config.ts' },
  { pr: 773, file: 'bun.lock', reason: 'bun.lock: its overrides, patches or other settings changed' },
])('#$pr explains its costly integration plan from the real full-selection rule', ({ file, reason }) => {
  const dependencies: Parameters<typeof ciPlan>[0]['dependencies'] =
    file === 'bun.lock' ? { [file]: { effect: 'every-group', reason } } : {};
  const plan = replay([file], dependencies);
  const line = verifyIntegrationCost({ ...plan, repository, pulls: forbidGitHub, read: forbidGitHub });
  expect(line).toContain('limit 118.35');
  expect(line).toContain(`Every group runs for ${reason}`);
});

function broadScopes() {
  const changed = 'lib/jobs/read.ts';
  const groups = Array.from(
    { length: 76 },
    (_, index): CiGroup => ({
      id: `audit:scope:${index}`,
      kind: 'audit',
      files: [`tests/audit/scope-${index}.spec.ts`],
      scopes: ['work'],
      executionInputs: [],
      trigger: 'scope',
    }),
  );
  return replay([changed], {}, groups);
}

const issueEvent = (login: string, event: 'labeled' | 'unlabeled', id: number) => ({
  actor: { login },
  event,
  id,
  label: { name: 'approved: ci cost' },
  created_at: '2026-12-03T10:00:00Z',
});
function metadata(body: string, login?: string, openAlerts: number[] = []): GitHubRead {
  return (...args) => {
    const endpoint = args.at(-1);
    if (endpoint?.endsWith('/pulls/861')) return JSON.stringify({ body: '', labels: [] });
    if (endpoint?.endsWith('/pulls/860'))
      return JSON.stringify({ body, labels: login ? [{ name: 'approved: ci cost' }] : [] });
    if (endpoint?.endsWith('/events?per_page=100') && login)
      return JSON.stringify([
        [issueEvent('tamaycbn', 'labeled', 100), issueEvent('tamaycbn', 'unlabeled', 101)],
        [issueEvent(login, 'labeled', 102)],
      ]);
    if (endpoint?.includes('labels=ci-alert'))
      return JSON.stringify([openAlerts.map((number) => ({ number }))]);
    throw new Error(`Unexpected GitHub request ${String(endpoint)}`);
  };
}

test('broad scopes over the limit name their costly groups and require a stated reason and the current owner label', () => {
  const plan = broadScopes();
  expect(plan.fullReason).toBeUndefined();
  const verdict = (read: GitHubRead): string =>
    verifyIntegrationCost({ ...plan, repository, pulls: () => [860], read });
  expect(() => verdict(metadata(''))).toThrow('limit 118.35');
  expect(() => verdict(metadata(''))).toThrow(
    /Largest selected groups:[\s\S]*scope:[\s\S]*lib\/jobs\/read.ts/,
  );
  expect(() => verdict(metadata('CI cost: covers dispatch and time'))).toThrow('needs a CI cost');
  expect(() => verdict(metadata('<!-- CI cost: hidden -->', 'tamaycbn'))).toThrow('needs a CI cost');
  expect(() => verdict(metadata('CI cost: covers dispatch and time', 'someone-else'))).toThrow(
    'needs a CI cost',
  );
  expect(verdict(metadata('CI cost: covers dispatch and time', 'tamaycbn'))).toContain('owner approval');
});

test('the open nightly alert named in #773 would also explain expensive scope selection without a label', () => {
  const plan = broadScopes();
  const verdict = (body: string, openAlerts: number[]): string =>
    verifyIntegrationCost({
      ...plan,
      repository,
      pulls: () => [860],
      read: metadata(body, undefined, openAlerts),
    });
  expect(verdict('The nightly alert (#768) stays open.', [768])).toContain('open CI alert #768');
  expect(() => verdict('The nightly alert (#768) stays open.', [])).toThrow('needs a CI cost');
  expect(() => verdict('<!-- #768 --> Fixes another/project#768.', [768])).toThrow('needs a CI cost');
});

test("one PR's alert does not explain an unexplained batch for the other PR", () => {
  expect(() =>
    verifyIntegrationCost({
      ...broadScopes(),
      repository,
      pulls: () => [860, 861],
      read: metadata('Fixes #768', undefined, [768]),
    }),
  ).toThrow('#861 needs a CI cost');
});

test('a normal field-sync feature diff like #809 needs no explanation', () => {
  const plan = replay(['app/api/field-sync/v1/today/route.ts', 'lib/field-sync/caller.ts']);
  expect(verifyIntegrationCost({ ...plan, repository, pulls: forbidGitHub, read: forbidGitHub })).toBe('');
});
