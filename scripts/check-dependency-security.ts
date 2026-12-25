import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_ATTEMPTS,
  firstAuditAnswer,
  inspectDependencyAudit,
  runBunAudit,
} from '../lib/testing/publication/dependency-audit';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';

const root = process.cwd();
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
    const result = inspectDependencyAudit({
      stdout: answer.stdout,
      exitCode: answer.exitCode,
      manifest: readFileSync(resolve(root, 'package.json'), 'utf8'),
      lockfile: readFileSync(resolve(root, 'bun.lock'), 'utf8'),
      policy: JSON.parse(readFileSync(resolve(root, 'lib/security/dependency-exceptions.json'), 'utf8')),
      today: startedAt.slice(0, 10),
    });
    const blocked = result.findings.filter((finding) => finding.disposition === 'blocked');
    const { passed, ...evidence } = result;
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
      `[security:dependencies] ${passed ? 'passed' : 'failed'}; ${blocked.length} unreviewed affected installations; ${result.findings.length - blocked.length} reviewed exceptions; ${result.notes.length} cleanup notes; report ${reportPath}`,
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
