// Rule test: a job that calls a reusable workflow grants every permission any job of the called workflow
// asks for. GitHub refuses to start a run whose called job asks for more than its caller grants
// (`startup_failure`), and no other check sees it: werk-flow/werkflow-app#825 gave ci.yml's Plan job
// `issues: read`, and the release, the nightly and the full run on main stopped starting.
import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { readWorkflow, workflowsFolder } from './ci-workflow';

type Level = 'none' | 'read' | 'write';
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isLevel = (value: unknown): value is Level => value === 'none' || value === 'read' || value === 'write';

/** The scopes a `permissions` value grants; `read-all` and `write-all` grant every scope named elsewhere. */
function grants(permissions: unknown, scopes: readonly string[]): Map<string, Level> {
  const granted = new Map<string, Level>();
  if (permissions === 'read-all' || permissions === 'write-all')
    for (const scope of scopes) granted.set(scope, permissions === 'read-all' ? 'read' : 'write');
  else if (isRecord(permissions))
    for (const [scope, level] of Object.entries(permissions)) if (isLevel(level)) granted.set(scope, level);
  return granted;
}

const workflowFiles = readdirSync(resolve(import.meta.dir, '../..', workflowsFolder())).filter((name) =>
  /\.ya?ml$/.test(name),
);

/** Every scope and the highest level any job of `file`, or the file itself, asks for. */
function asked(file: string): Map<string, Level> {
  const workflow = readWorkflow(file);
  const jobs = workflow.at('jobs');
  const all = new Map<string, Level>();
  const add = (permissions: unknown) => {
    for (const [scope, level] of grants(permissions, [])) {
      const known = all.get(scope);
      if (!known || RANK[level] > RANK[known]) all.set(scope, level);
    }
  };
  add(workflow.at('permissions'));
  if (isRecord(jobs)) for (const job of Object.values(jobs)) if (isRecord(job)) add(job.permissions);
  return all;
}

const calls = workflowFiles.flatMap((file) => {
  const jobs = readWorkflow(file).at('jobs');
  if (!isRecord(jobs)) return [];
  return Object.entries(jobs).flatMap(([name, job]) => {
    if (!isRecord(job) || typeof job.uses !== 'string') return [];
    const local = /^\.\/\.github\/workflows\/([^/@]+\.ya?ml)$/.exec(job.uses);
    return local?.[1] ? [{ file, name, job, called: local[1] }] : [];
  });
});

test('the workflows call reusable workflows the rule can check', () => {
  expect(calls.map(({ file, called }) => `${file} -> ${called}`)).toContain('release.yml -> ci.yml');
});

test.each(calls.map((call) => [`${call.file} job ${call.name} -> ${call.called}`, call] as const))(
  '%s grants every permission the called workflow asks for',
  (_, { file, job, called }) => {
    const needed = asked(called);
    const own = job.permissions ?? readWorkflow(file).at('permissions');
    const granted = grants(own, [...needed.keys()]);
    const missing = [...needed]
      .filter(([scope, level]) => RANK[granted.get(scope) ?? 'none'] < RANK[level])
      .map(([scope, level]) => `${scope}: ${level}`);
    expect(missing, `${file} must grant these to ${called}, or GitHub refuses to start the run`).toEqual([]);
  },
);
