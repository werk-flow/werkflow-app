// Rule test: a job that calls a reusable workflow grants every permission any job of the called workflow
// asks for. GitHub refuses to start a run whose called job asks for more than its caller grants
// (`startup_failure`), and no other check sees it: werk-flow/werkflow-app#825 gave ci.yml's Plan job
// `issues: read`, and the release, the nightly and the full run on main stopped starting.
// check:changed scans .github/{workflows,held-workflows}/*.{yml,yaml}
import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { readWorkflow, workflowsFolder } from './ci-workflow';

type Level = 'none' | 'read' | 'write';
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isLevel = (value: unknown): value is Level => value === 'none' || value === 'read' || value === 'write';

/**
 * GitHub's GITHUB_TOKEN scopes and what each wildcard grants (workflow syntax, "permissions"). A
 * read-only scope stays at read under `write-all`. A write-only scope gets nothing from `read-all`.
 */
const SCOPES: Readonly<Record<string, { readAll: Level; writeAll: Level }>> = {
  actions: { readAll: 'read', writeAll: 'write' },
  'artifact-metadata': { readAll: 'read', writeAll: 'write' },
  attestations: { readAll: 'read', writeAll: 'write' },
  checks: { readAll: 'read', writeAll: 'write' },
  'code-quality': { readAll: 'read', writeAll: 'write' },
  contents: { readAll: 'read', writeAll: 'write' },
  'copilot-requests': { readAll: 'none', writeAll: 'write' },
  deployments: { readAll: 'read', writeAll: 'write' },
  discussions: { readAll: 'read', writeAll: 'write' },
  'id-token': { readAll: 'none', writeAll: 'write' },
  issues: { readAll: 'read', writeAll: 'write' },
  packages: { readAll: 'read', writeAll: 'write' },
  pages: { readAll: 'read', writeAll: 'write' },
  'pull-requests': { readAll: 'read', writeAll: 'write' },
  'security-events': { readAll: 'read', writeAll: 'write' },
  statuses: { readAll: 'read', writeAll: 'write' },
  'vulnerability-alerts': { readAll: 'read', writeAll: 'read' },
};

/** The scopes a `permissions` value grants, with `read-all` and `write-all` expanded per scope. */
function grants(permissions: unknown): Map<string, Level> {
  const granted = new Map<string, Level>();
  if (permissions === 'read-all' || permissions === 'write-all') {
    for (const [scope, levels] of Object.entries(SCOPES)) {
      const level = permissions === 'read-all' ? levels.readAll : levels.writeAll;
      if (level !== 'none') granted.set(scope, level);
    }
  } else if (isRecord(permissions)) {
    for (const [scope, level] of Object.entries(permissions)) if (isLevel(level)) granted.set(scope, level);
  }
  return granted;
}

/** The highest level per scope across several grants. */
function highest(all: readonly Map<string, Level>[]): Map<string, Level> {
  const result = new Map<string, Level>();
  for (const granted of all)
    for (const [scope, level] of granted) {
      const known = result.get(scope);
      if (!known || RANK[level] > RANK[known]) result.set(scope, level);
    }
  return result;
}

/**
 * Every scope and the highest level any job of a workflow asks for. A job's own `permissions`, even `{}`,
 * replaces the workflow's; a job without one gets the workflow's.
 */
function asked(workflowPermissions: unknown, jobs: readonly Record<string, unknown>[]): Map<string, Level> {
  return highest(jobs.map((job) => grants('permissions' in job ? job.permissions : workflowPermissions)));
}

/** The scopes a caller grants too low for what the called workflow asks for, as `scope: level`. */
function missing(granted: Map<string, Level>, needed: Map<string, Level>): string[] {
  return [...needed]
    .filter(([scope, level]) => RANK[granted.get(scope) ?? 'none'] < RANK[level])
    .map(([scope, level]) => `${scope}: ${level}`);
}

const workflowFiles = readdirSync(resolve(import.meta.dir, '../..', workflowsFolder())).filter((name) =>
  /\.ya?ml$/.test(name),
);

/** What the workflow `file` asks for across its jobs. */
function askedBy(file: string): Map<string, Level> {
  const workflow = readWorkflow(file);
  const jobs = workflow.at('jobs');
  return asked(workflow.at('permissions'), isRecord(jobs) ? Object.values(jobs).filter(isRecord) : []);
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
  '%s declares its permissions and grants every scope the called workflow asks for',
  (_, { file, job, called }) => {
    // An omitted grant falls back to the repository default or, nested, to what the caller received; declaring
    // it on the calling job keeps every edge checkable here.
    expect('permissions' in job, `${file} must declare permissions on the job that calls ${called}`).toBe(
      true,
    );
    expect(
      missing(grants(job.permissions), askedBy(called)),
      `${file} must grant these to ${called}, or GitHub refuses to start the run`,
    ).toEqual([]);
  },
);

test('wildcards expand over every scope on both sides', () => {
  const plan = { permissions: 'read-all' };
  expect(missing(grants({ contents: 'read' }), asked(undefined, [plan]))).toContain('issues: read');
  expect(missing(grants('read-all'), asked(undefined, [plan]))).toEqual([]);
  expect(missing(grants('read-all'), asked(undefined, [{ permissions: 'write-all' }]))).toContain(
    'contents: write',
  );
  expect(missing(grants('write-all'), asked(undefined, [{ permissions: 'write-all' }]))).toEqual([]);
  // Read-only and write-only scopes keep their own levels under the wildcards.
  expect(grants('read-all').get('vulnerability-alerts')).toBe('read');
  expect(grants('write-all').get('vulnerability-alerts')).toBe('read');
  expect(grants('read-all').has('copilot-requests')).toBe(false);
  expect(missing(grants({}), asked(undefined, [{ permissions: 'write-all' }]))).toEqual(
    expect.arrayContaining(['artifact-metadata: write', 'code-quality: write', 'copilot-requests: write']),
  );
});

test("a job's own permissions replace the workflow's, even when empty", () => {
  const workflowLevel = { issues: 'write' };
  const jobs = [{ permissions: { issues: 'read' } }, { permissions: {} }];
  expect(asked(workflowLevel, jobs).get('issues')).toBe('read');
  expect(asked(workflowLevel, [{}]).get('issues')).toBe('write');
});
