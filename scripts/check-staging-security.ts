import { getDevSecurityProblems } from '../lib/testing/spec-support/cloud-security';

// After staging migrations, run canary C10 without a browser or install. Log only schema
// findings. Both findings and incomplete checks exit 1.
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
