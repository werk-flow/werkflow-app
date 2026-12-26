import { getDevSecurityProblems } from '../lib/testing/spec-support/cloud-security';

/**
 * `bun --no-install scripts/check-dev-security.ts`: the canary's C10 (tests/canary/security-boundaries.spec.ts)
 * without a browser or an install, run by staging.yml after each migration of DEV. It reads DEV's
 * catalogs with SUPABASE_DEV_READ_TOKEN, which may only read. The job's log is public: it prints
 * names of tables, functions and roles, never a row. Exit 1 means a problem, or a check that could
 * not finish, which proves nothing and never passes.
 */
async function main(): Promise<number> {
  const token = process.env.SUPABASE_DEV_READ_TOKEN;
  if (!token) {
    console.log('::error title=DEV security::Unverified: SUPABASE_DEV_READ_TOKEN is not set.');
    return 1;
  }
  let problems: string[];
  try {
    problems = await getDevSecurityProblems(token);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'the check failed';
    console.log(`::error title=DEV security::Unverified: ${reason}`);
    return 1;
  }
  for (const problem of problems) console.log(`::error title=DEV security::${problem}`);
  if (problems.length === 0) console.log("DEV's live schema follows the security rules.");
  return problems.length === 0 ? 0 : 1;
}

process.exitCode = await main();
