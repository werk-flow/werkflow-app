// check:changed scans tests/{ui-contracts,golden}/**/*.spec.ts {lib,packages}/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { changedSince } from '../../../scripts/ci/selection';
import { queueCostNotices } from '../../../scripts/ci/cost-guard';
import { temporaryDirectory } from '../temporary-directory';
import { lockfileChange, packageJsonChange } from '../selection/dependency-change';
import { ciPlan, type CiGroup } from '../selection/ci-plan';
import { fastTierPlan } from '../selection/fast-tier';
import { readGroupDurations } from '../selection/group-durations';
import limit from '../selection/ci-cost-limit.json';
import { integrationCost } from '../selection/integration-cost';
import { getTestGroups } from '../selection/test-groups';
import { verifyIntegrationCost } from './cost-guard';
import type { GitHubRead } from './list-growth-approval';

const root = resolve(import.meta.dir, '../../..');
const repository = 'werk-flow/werkflow-app';
const realGroups = getTestGroups(root);
const durations = readGroupDurations(root);
const limitText = `limit ${(limit.seconds / 60).toFixed(2)}`;
const forbidGitHub = (): never => {
  throw new Error('This verdict needs no GitHub request.');
};
const actualGroup = (group: (typeof realGroups)[number]): CiGroup => ({
  ...group,
  executionInputs: group.files,
  trigger: group.changeTrigger,
});

function replay(
  changedFiles: string[] | undefined,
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
    lintOnly: plan.tooling.lintOnly,
    fullRun: undefined,
    fullReason: plan.fullReason,
    everyGroupOf: plan.tooling.fast,
    rowChanges: [],
    tailwindScans: () => false,
  });
  return { cost: integrationCost(plan, fast, durations), exemption: plan.costExemption };
}

const lock = (version: string, orphan = '1.0.0'): string =>
  JSON.stringify({
    workspaces: { '': { dependencies: { next: '16.0.0' } } },
    packages: {
      next: ['next@16.0.0', '', { dependencies: { semver: '^7' } }],
      semver: [`semver@${version}`, '', {}],
      orphan: [`orphan@${orphan}`, '', {}],
    },
  });

test.each([
  {
    file: 'bun.lock',
    changes: { 'bun.lock': lockfileChange(lock('7.0.0'), lock('7.0.1')) },
    kind: 'runtime-dependency',
  },
  {
    file: 'package.json',
    changes: {
      'package.json': packageJsonChange(
        '{"dependencies":{"next":"16.0.0"}}',
        '{"dependencies":{"next":"16.0.1"}}',
      ),
    },
    kind: 'runtime-dependency',
  },
  { file: 'next.config.ts', changes: {}, kind: 'integration-config' },
])('$file explains a verified integration input', ({ file, changes, kind }) => {
  const plan = replay([file], changes);
  expect(plan.exemption?.kind).toBe(kind);
  const line = verifyIntegrationCost({ ...plan, repository, pull: forbidGitHub, read: forbidGitHub });
  expect(line).toContain(limitText);
  expect(line).toContain(file);
});

test.each([
  {
    file: 'package.json',
    changes: { 'package.json': packageJsonChange('{"description":"before"}', '{"description":"after"}') },
  },
  {
    file: 'package.json',
    changes: {
      'package.json': packageJsonChange('{}', '{"devDependencies":{"playwright-aws-lambda":"1.0.0"}}'),
    },
  },
  { file: 'playwright.canary.config.ts', changes: {} },
  { file: 'bun.lock', changes: { 'bun.lock': lockfileChange(lock('7.0.0'), lock('7.0.0', '2.0.0')) } },
  { file: 'bun.lock', changes: {} },
])('$file keeps full selection for a conservative input without explaining the cost', ({ file, changes }) => {
  const plan = replay([file], changes);
  expect(plan.exemption).toBeUndefined();
  expect(() => verifyIntegrationCost({ ...plan, repository, pull: () => 860, read: metadata('') })).toThrow(
    limitText,
  );
});

test.each(['malformed', 'unreadable'])(
  'unavailable patch metadata (%s) preserves its readable diff without a cost exemption',
  (failure) => {
    const file = 'patches/unverified.patch';
    const change = changedSince(
      (...args) => {
        if (args[0] === 'merge-base') return 'base';
        if (args[0] === 'diff') return `${file}\0`;
        if (args[0] === 'show' && failure === 'malformed') return '{invalid';
        throw new Error('The manifest cannot be read.');
      },
      'base',
      'head',
    );
    expect(change?.files).toEqual([file]);
    expect(change?.installedPatches).toEqual([]);
    const plan = replay(change?.files);
    expect(plan.exemption).toBeUndefined();
    expect(() => verifyIntegrationCost({ ...plan, repository, pull: () => 860, read: metadata('') })).toThrow(
      'needs a CI cost',
    );
  },
);

test('an unreadable Git diff explains the full selection', () => {
  const plan = replay(undefined);
  expect(plan.exemption?.kind).toBe('unreadable-diff');
  expect(verifyIntegrationCost({ ...plan, repository, pull: forbidGitHub, read: forbidGitHub })).toContain(
    'diff against the base could not be read',
  );
});

function broadScopes() {
  const changed = 'lib/jobs/read.ts';
  const groups = Array.from(
    { length: Math.floor(limit.seconds / durations.defaultSeconds) + 1 },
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
  expect(plan.exemption).toBeUndefined();
  const verdict = (read: GitHubRead): string =>
    verifyIntegrationCost({ ...plan, repository, pull: () => 860, read });
  expect(() => verdict(metadata(''))).toThrow(limitText);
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
      pull: () => 860,
      read: metadata(body, undefined, openAlerts),
    });
  expect(verdict('The nightly alert (#768) stays open.', [768])).toContain('open CI alert #768');
  expect(() => verdict('The nightly alert (#768) stays open.', [])).toThrow('needs a CI cost');
  expect(() => verdict('<!-- #768 --> Fixes another/project#768.', [768])).toThrow('needs a CI cost');
});

test('the queue replans each squash against its own parent, even when the combined selection exceeds the limit', () => {
  const checkout = temporaryDirectory('cost-queue-');
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Cost replay');
  git('config', 'user.email', 'cost@example.test');
  git('commit', '-qm', 'main', '--allow-empty');
  const base = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', base);
  const files = ['work.test.ts', 'stock.test.ts'];
  const commits = files.map((file) => {
    writeFileSync(join(checkout, file), 'test');
    git('add', file);
    git('commit', '-qm', file);
    return git('rev-parse', 'HEAD');
  });
  const groups = files.flatMap((file) =>
    Array.from(
      // Each squash alone stays under the limit; together, or one doubled, they exceed it.
      { length: Math.floor(limit.seconds / (2 * durations.defaultSeconds)) + 1 },
      (_, index): CiGroup => ({
        id: `audit:cost:${file}:${index}`,
        kind: 'audit',
        files: [file],
        scopes: [],
        executionInputs: [file],
        trigger: 'own-test',
      }),
    ),
  );
  expect(replay(files, {}, groups).cost.seconds).toBeGreaterThan(limit.seconds);
  const entries = commits.map((oid, index) => ({
    headCommit: { oid },
    pullRequest: { number: 860 + index, labels: { totalCount: 0, nodes: [] } },
  }));
  const selected: string[][] = [];
  const queue = { base, named: [861], githubActions: true, repository, git };
  const changedPaths = ({ base, head }: { base: string; head: string }): string[] =>
    git('diff', '--name-only', base, head).split('\n');
  expect(
    queueCostNotices({
      ...queue,
      select: (range) => {
        const changed = changedPaths(range);
        selected.push(changed);
        return replay(changed, {}, groups);
      },
      read: forbidGitHub,
    }),
  ).toEqual([]);
  expect(selected).toEqual([['stock.test.ts'], ['work.test.ts']]);

  const earlierGroups = groups.filter((group) => group.files.includes('work.test.ts'));
  const expanded = [...groups, ...earlierGroups.map((group) => ({ ...group, id: `${group.id}:extra` }))];
  // GitHub can send the preceding PR's squash as the event base for the tail PR.
  const eventBase = git('rev-parse', 'HEAD^');
  const checkHostedQueue = (body: string, openAlerts: number[] = []): string[] =>
    queueCostNotices({
      ...queue,
      base: eventBase,
      select: (range) => replay(changedPaths(range), {}, expanded),
      read: (...args) =>
        args[0] === 'graphql'
          ? JSON.stringify({
              data: { repository: { mergeQueue: { entries: { totalCount: 2, nodes: entries } } } },
            })
          : metadata(body, undefined, openAlerts)(...args),
    });
  expect(() => checkHostedQueue('')).toThrow('#860 needs a CI cost');
  expect(checkHostedQueue('Fixes #768', [768])).toEqual([expect.stringContaining('#860')]);
});

test('a normal field-sync feature diff like #809 needs no explanation', () => {
  const plan = replay(['app/api/field-sync/v1/today/route.ts', 'lib/field-sync/caller.ts']);
  expect(verifyIntegrationCost({ ...plan, repository, pull: forbidGitHub, read: forbidGitHub })).toBe('');
});
