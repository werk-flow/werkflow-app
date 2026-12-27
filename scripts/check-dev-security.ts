import { getDevSecurityProblems } from '../lib/testing/spec-support/cloud-security';

/**
 * `bun --no-install scripts/check-dev-security.ts`: the canary's C10 (tests/canary/security-boundaries.spec.ts)
 * runs after staging migrations without a browser or install. The check reads catalogs
 * with SUPABASE_DEV_READ_TOKEN. The public log names tables, functions and roles, never rows.
 * Findings and incomplete checks both exit 1.
 */
async function main(): Promise<number> {
  const token = process.env.SUPABASE_DEV_READ_TOKEN;
  if (!token) {
    console.log('::error title=Staging security::Unverified: SUPABASE_DEV_READ_TOKEN is not set.');
    return 1;
  }
  let problems: string[];
  try {
    problems = await getDevSecurityProblems(token);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'the check failed';
    console.log(`::error title=Staging security::Unverified: ${reason}`);
    return 1;
  }
  for (const problem of problems) console.log(`::error title=Staging security::${problem}`);
  if (problems.length === 0) console.log("Staging's live schema follows the security rules.");
  return problems.length === 0 ? 0 : 1;
}

process.exitCode = await main();
