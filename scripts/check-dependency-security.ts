import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_ATTEMPTS,
  firstAuditAnswer,
  inspectDependencyAudit,
  runBunAudit,
} from '../lib/testing/publication/dependency-audit';
import { carriedDependencyPaths } from '../lib/testing/selection/dependency-change';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';

const root = process.cwd();
/**
 * Production's lockfile, whose advisories pass: the release audit names it as an argument, a full run
 * of main in the environment (.github/workflows/ci.yml). Without it every finding blocks.
 */
const productionLock =
  process.argv[2] === '--release-lock'
    ? (process.argv[3] ?? '')
    : process.env.CI_PRODUCTION_LOCK || undefined;
const reportPath = resolve(
  root,
  '.agent-logs/security/dependencies',
  `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.json`,
);
mkdirSync(resolve(reportPath, '..'), { recursive: true });

/**
 * scripts/verify.ts keeps a group's output in a log that CI uploads only on failure, so a passing
 * check reaches a reader through the job summary. A summary that cannot be written fails no gate.
 */
function publishNotes(notes: readonly string[]): void {
  for (const note of notes) console.log(`[security:dependencies] note: ${note}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (!summary || !notes.length) return;
  try {
    const items = notes.map((note) => `- ${note}\n`).join('');
    appendFileSync(summary, `### Dependency exceptions to clean up\n\n${items}\n`);
  } catch {
    // -- The optional job-summary write cannot alter dependency validation or its exit code.
    console.error('[security:dependencies] the job summary could not take the notes');
  }
}

await withWorkspaceTestLock({ operation: 'dependency security audit' }, async () => {
  const startedAt = new Date().toISOString();
  /** No security result: the check fails and says why. */
  const block = (reason: string): void => {
    writeFileSync(
      reportPath,
      JSON.stringify(
        { startedAt, completedAt: new Date().toISOString(), status: 'blocked', reason },
        null,
        2,
      ),
    );
    console.error(`[security:dependencies] blocked: ${reason} Report ${reportPath}`);
    process.exitCode = 1;
  };
  try {
    const answer = await firstAuditAnswer(
      () => runBunAudit(root),
      () => Bun.sleep(20_000),
    );
    if (!answer) {
      block(`The registry gave no answer in ${AUDIT_ATTEMPTS} attempts, so the advisories are unverified.`);
      return;
    }
    const lockfile = readFileSync(resolve(root, 'bun.lock'), 'utf8');
    const result = inspectDependencyAudit({
      ...(productionLock === undefined
        ? {}
        : { carriedPaths: carriedDependencyPaths(lockfile, readFileSync(productionLock, 'utf8')) }),
      stdout: answer.stdout,
      exitCode: answer.exitCode,
      manifest: readFileSync(resolve(root, 'package.json'), 'utf8'),
      lockfile,
      policy: JSON.parse(readFileSync(resolve(root, 'lib/security/dependency-exceptions.json'), 'utf8')),
      today: startedAt.slice(0, 10),
    });
    const blocked = result.findings.filter((finding) => finding.disposition === 'blocked');
    const carried = result.findings.filter((finding) => finding.disposition === 'carried');
    const { passed, ...evidence } = result;
    if (productionLock !== undefined && passed) {
      for (const finding of carried) {
        const warning = `${finding.package}@${finding.version} ${finding.advisory} passes because production already has it.`;
        console.log(`::warning::${warning}`);
        if (process.env.GITHUB_STEP_SUMMARY)
          appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${warning}\n`);
      }
      if (process.env.GITHUB_OUTPUT)
        appendFileSync(process.env.GITHUB_OUTPUT, `carried=${carried.length > 0}\n`);
    }
    writeFileSync(
      reportPath,
      JSON.stringify(
        {
          startedAt,
          completedAt: new Date().toISOString(),
          status: passed ? 'passed' : 'failed',
          ...evidence,
        },
        null,
        2,
      ),
    );
    console.log(
      `[security:dependencies] ${passed ? 'passed' : 'failed'}; ${blocked.length} unreviewed affected installations; ${result.findings.length - blocked.length - carried.length} reviewed exceptions; ${result.notes.length} cleanup notes; report ${reportPath}`,
    );
    for (const finding of blocked) console.log(`${finding.package}@${finding.version}: ${finding.advisory}`);
    for (const problem of result.problems) console.log(problem);
    publishNotes(result.notes);
    process.exitCode = passed ? 0 : 1;
  } catch {
    block(
      'The audit could not run, or is malformed or incompatible with its lockfile or policy. No security result was accepted.',
    );
  }
}).catch(() => {
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        completedAt: new Date().toISOString(),
        status: 'blocked',
        reason: 'Audit process or workspace lock could not start. No security result was accepted.',
      },
      null,
      2,
    ),
  );
  console.error(`[security:dependencies] blocked; report ${reportPath}`);
  process.exitCode = 1;
});
