import { loadEnvLocal } from '../tests/golden/support/env';
import { readDevProject } from '../lib/security/dev-management-api';
import {
  HOSTED_ADVISOR_EXCEPTIONS,
  advisorProblems,
  advisorResponseSchema,
  authConfigProblems,
} from '../lib/security/supabase-project-checks';
import { isJsonRecord } from '../lib/supabase/json';

/**
 * Compare staging's Auth settings or advisor findings with the reviewed state.
 * Both checks only read. Print only reviewed fields and report failed reads as unverified.
 */
async function problemsFor(mode: string): Promise<string[]> {
  if (mode === 'auth') {
    const config = await readDevProject('config/auth');
    if (!isJsonRecord(config)) throw new Error('The Auth configuration is not an object.');
    return authConfigProblems(config);
  }
  if (mode === 'advisors') {
    const [security, performance] = await Promise.all([
      readDevProject('advisors/security'),
      readDevProject('advisors/performance'),
    ]);
    return advisorProblems(
      [...advisorResponseSchema.parse(security).lints, ...advisorResponseSchema.parse(performance).lints],
      HOSTED_ADVISOR_EXCEPTIONS,
    );
  }
  throw new Error(`Unknown mode "${mode}". Use auth or advisors.`);
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? '';
  const label = `[${mode}:check]`;
  try {
    loadEnvLocal();
    const problems = await problemsFor(mode);
    for (const problem of problems) console.error(`${label} ${problem}`);
    console.log(`${label} staging ${problems.length === 0 ? 'matches the reviewed state' : 'differs'}.`);
    process.exitCode = problems.length === 0 ? 0 : 1;
  } catch (error) {
    console.error(`${label} unverified: ${error instanceof Error ? error.message : 'request failed'}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) void main();
