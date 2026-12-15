import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { advisorProblems, cliAdvisorResponseSchema } from '../lib/security/supabase-project-checks';
import { getSpawnFailureDetail } from '../lib/testing/runner/spawn-result';

/**
 * `bun run advisors:check:local` runs the Supabase advisors on the local stack, with no token,
 * against the reviewed exceptions. CI's SQL job runs it on the stack that applied the tree's
 * migrations, so a migration the advisors flag fails its pull request instead of the PROD
 * inspection after a release. A workstation's shared stack holds `main`'s migrations, not the
 * tree's. A run that fails leaves the check unverified, never passed.
 */
const LABEL = '[advisors:check:local]';

function main(): void {
  const run = spawnSync(
    process.execPath,
    [
      'x',
      'supabase',
      'db',
      'advisors',
      '--local',
      '--type',
      'all',
      '--level',
      'info',
      '--output-format',
      'json',
    ],
    { cwd: resolve(import.meta.dir, '..'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.error || run.status !== 0) {
    console.error(`${LABEL} unverified: ${getSpawnFailureDetail(run, 'the Supabase CLI failed')}`);
    process.exitCode = 1;
    return;
  }
  const problems = advisorProblems(cliAdvisorResponseSchema.parse(JSON.parse(run.stdout)).results);
  for (const problem of problems) console.error(`${LABEL} ${problem}`);
  if (problems.length === 0) {
    console.log(`${LABEL} The local stack matches the reviewed advisor state.`);
    return;
  }
  console.error(
    `${LABEL} Fix the migration, or add a reviewed exception with its reason to ADVISOR_EXCEPTIONS in lib/security/supabase-project-checks.ts; remove an exception the advisor no longer reports.`,
  );
  process.exitCode = 1;
}

if (import.meta.main) main();
