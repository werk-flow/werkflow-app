// A shard of the merge queue's run ends at its first failed group, and Check fails; every other run
// still runs the later groups. The real job.ts and verify.ts run in a small repository of their own.
// check:changed scans scripts/verify.ts scripts/ci/{job,run}.ts
import { expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  EMPTY_OUTPUTS,
  git,
  inFolder,
  repository,
  RUN_URL,
  runJob,
  writePlan,
} from '../fixtures/ci-job-repository';
import { CI_JOBS, type CiEvent } from './dag';
import { readResult, resultFileName } from './results';

const GROUPS = 'ui:contracts:calendar,ui:contracts:customers';
/** The import closure of the two scripts, so the fixture copies no more than they load. */
const BUILD = await Bun.build({
  // The failure counter is reached through package.json "imports", which the bundler leaves external.
  entrypoints: ['scripts/verify.ts', 'scripts/ci/job.ts', 'lib/failure-metric/server.ts'].map((file) =>
    join(repository, file),
  ),
  root: repository,
  target: 'bun',
  packages: 'external',
  metafile: true,
});

/** A repository with the two scripts, every module they import and two component areas; the first area's contracts fail. */
function verifyRepository(folder: string): string {
  const root = join(folder, 'repository');
  for (const directory of ['app/(app)', 'apps/mobile/src', 'packages', 'tests/golden', 'tests/ui-contracts'])
    mkdirSync(join(root, directory), { recursive: true });
  const modules = Object.keys(BUILD.metafile?.inputs ?? {});
  for (const file of [...modules, 'lib/testing/selection/group-durations.json', 'tsconfig.json']) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(join(repository, file), join(root, file));
  }
  // The group registry reads the audit and canary specs' timing.
  const links = ['node_modules', 'tests/audit', 'tests/canary'];
  for (const link of links) symlinkSync(join(repository, link), join(root, link));
  writeFileSync(join(root, '.gitignore'), ['.agent-logs', ...links].join('\n'));
  for (const spec of ['calendar', 'customer'])
    writeFileSync(join(root, `tests/ui-contracts/${spec}.spec.ts`), 'export {};\n');
  writeFileSync(
    join(root, 'contracts.ts'),
    "process.exit(process.argv.some((argument) => argument.includes('calendar')) ? 1 : 0);\n",
  );
  const { imports } = z
    .object({ imports: z.unknown() })
    .parse(JSON.parse(readFileSync(join(repository, 'package.json'), 'utf8')));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ imports, scripts: { 'test:ui': 'bun contracts.ts' } }),
  );
  git(root, 'init', '--quiet');
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '--message', 'fixture');
  return root;
}

test.each([
  ['integration', 'blocked'],
  ['full', 'passed'],
] as const satisfies readonly (readonly [CiEvent, string])[])(
  'after a failed group of a %s run the later one is %s, and the shard and Check fail',
  (event, later) => {
    inFolder((folder) => {
      const root = verifyRepository(folder);
      const run = join(folder, 'run');
      const planned = ['plan', 'components', 'check'];
      writePlan(root, run, {
        event,
        plan: {
          jobs: CI_JOBS.filter((job) => planned.includes(job)),
          skips: Object.fromEntries(
            CI_JOBS.filter((job) => !planned.includes(job)).map((job) => [job, 'None.']),
          ),
          shards: [],
          outputs: { ...EMPTY_OUTPUTS, component_shards: JSON.stringify([{ shard: 1, groups: GROUPS }]) },
        },
      });
      const env = {
        CI_EVENT: event,
        CI_RESULTS_DIR: run,
        CI_PRODUCER: 'github-actions',
        CI_RUN_URL: RUN_URL,
        CI_SHARD: '1',
      };
      expect(runJob(root, 'components', env)).toBe(1);
      expect(readResult(join(run, resultFileName('components', 1)))).toMatchObject({
        status: 'failed',
        groups: [
          { id: 'ui:contracts:calendar', outcome: 'failed' },
          { id: 'ui:contracts:customers', outcome: later },
        ],
      });
      expect(runJob(root, 'check', env)).toBe(1);
    });
  },
);
