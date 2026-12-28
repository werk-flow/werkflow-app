import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { z } from 'zod';
import { readLimitedText } from '../../http/response-body';

const packageName = z.string().regex(/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i);
const version = z.string().regex(/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i);
const advisoryUrl = z
  .string()
  .regex(/^https:\/\/github\.com\/advisories\/GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i);
const severity = z.enum(['low', 'moderate', 'high', 'critical']);
const auditSchema = z.record(
  packageName,
  z
    .array(
      z.object({
        url: advisoryUrl,
        severity,
        vulnerable_versions: z.string().min(1),
      }),
    )
    .min(1),
);
const exceptionSchema = z
  .object({
    package: packageName,
    version,
    advisory: advisoryUrl,
    severity,
    paths: z.array(z.string().min(1)).min(1),
    reviewedOn: z.iso.date(),
    expiresOn: z.iso.date(),
    rationale: z.string().min(30),
    evidence: z.array(z.string().min(1)).min(1),
  })
  .strict();
const dependencyPolicySchema = z
  .object({
    version: z.literal(1),
    dependencyDigest: z.string().regex(/^[a-f0-9]{64}$/),
    exceptions: z.array(exceptionSchema),
  })
  .strict();
export type DependencyFinding = {
  package: string;
  version: string;
  path: string;
  advisory: string;
  severity: z.infer<typeof severity>;
  disposition: 'reviewed-exception' | 'blocked' | 'carried';
};
type AffectedInstall = Omit<DependencyFinding, 'disposition'>;
type DependencyException = z.infer<typeof exceptionSchema>;

export function dependencyDigest(manifest: string, lockfile: string): string {
  // Only dependency declarations affect this digest, not an unrelated script edit.
  const parsed: unknown = JSON.parse(manifest);
  const declarations = z
    .object({
      dependencies: z.unknown().optional(),
      devDependencies: z.unknown().optional(),
      optionalDependencies: z.unknown().optional(),
      overrides: z.unknown().optional(),
      resolutions: z.unknown().optional(),
    })
    .parse(parsed);
  return createHash('sha256')
    .update(JSON.stringify(declarations))
    .update(lockfile.replaceAll('\r\n', '\n'))
    .digest('hex');
}

function covers(exception: DependencyException, install: AffectedInstall): boolean {
  return (
    exception.package === install.package &&
    exception.version === install.version &&
    exception.advisory === install.advisory &&
    exception.severity === install.severity &&
    exception.paths.includes(install.path)
  );
}

function reviewWindowOpen(exception: DependencyException, today: string): boolean {
  return exception.reviewedOn <= today && today <= exception.expiresOn;
}

/**
 * A lapsed or outgrown review fails unless the release carries that exact finding.
 * Only an exception nothing needs any more is a note: the registry can narrow or withdraw an
 * advisory with no change here, and that good news must not turn every run red. A note is output
 * only. Dispositions never read it, and its expiry still ends it as a failure.
 */
function exceptionFollowUps(
  exceptions: readonly DependencyException[],
  findings: readonly DependencyFinding[],
  today: string,
): { problems: string[]; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  for (const exception of exceptions) {
    const label = `Exception ${exception.package}@${exception.version} (${exception.advisory})`;
    const carried = findings.some(
      (finding) =>
        finding.disposition === 'carried' &&
        finding.package === exception.package &&
        finding.version === exception.version &&
        finding.advisory === exception.advisory,
    );
    if (carried && exception.reviewedOn <= today && exception.reviewedOn <= exception.expiresOn) continue;
    if (!reviewWindowOpen(exception, today)) {
      problems.push(
        `${label} is outside its review window, ${exception.reviewedOn} to ${exception.expiresOn}; review it again or remove it.`,
      );
    } else if (findings.some((finding) => covers(exception, finding))) {
      continue;
    } else if (
      findings.some(
        (finding) =>
          finding.disposition !== 'reviewed-exception' &&
          finding.package === exception.package &&
          finding.advisory === exception.advisory,
      )
    ) {
      problems.push(`${label} no longer covers a current finding of that advisory; review it again.`);
    } else {
      notes.push(
        `${label} matches no current finding; remove it from lib/security/dependency-exceptions.json. After ${exception.expiresOn} it fails this check.`,
      );
    }
  }
  return { problems, notes };
}

export type AuditRun = { stdout: string; exitCode: number; signal: string | null };

/** How often the registry is asked before its silence stands. */
export const AUDIT_ATTEMPTS = 3;
const AUDIT_OUTPUT_LIMIT = 8 * 1024 * 1024;

/** One `bun audit --json` of the tree in `root`, killed at the deadline. */
export async function runBunAudit(
  root: string,
  { deadlineMs = 60_000, env = process.env }: { deadlineMs?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<AuditRun> {
  const child = Bun.spawn([process.execPath, 'audit', '--json'], {
    cwd: root,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
  });
  const deadline = setTimeout(() => child.kill(), deadlineMs);
  try {
    // Discard diagnostic text after bounded draining; never persist arbitrary registry responses.
    const [stdout, , exitCode] = await Promise.all([
      readLimitedText(new Response(child.stdout), AUDIT_OUTPUT_LIMIT),
      readLimitedText(new Response(child.stderr), AUDIT_OUTPUT_LIMIT),
      child.exited,
    ]);
    return { stdout, exitCode, signal: child.signalCode };
  } finally {
    clearTimeout(deadline);
    child.kill();
    await child.exited;
  }
}

/**
 * Bun prints JSON for every answer of the registry, with findings or without. When the registry
 * refuses, fails or sends no JSON, it exits 1 and prints nothing on stdout. A run killed at its
 * deadline got no answer either.
 */
function unanswered(run: AuditRun): boolean {
  return run.signal !== null || (run.exitCode === 1 && !run.stdout.trim());
}

/**
 * The registry's first answer, or undefined when it gave none in AUDIT_ATTEMPTS. Any answer ends the
 * attempts, so a finding is never asked about twice.
 */
export async function firstAuditAnswer(
  ask: () => Promise<AuditRun>,
  pause: () => Promise<void>,
): Promise<AuditRun | undefined> {
  for (let attempt = 1; attempt <= AUDIT_ATTEMPTS; attempt += 1) {
    if (attempt > 1) await pause();
    const run = await ask();
    if (!unanswered(run)) return run;
  }
  return undefined;
}

const load = createRequire(import.meta.url);

/** Bun treats registry tags as wildcards. Next's bundled semver rejects unrecognized ranges. */
export function satisfiesReleaseRange(installed: string, range: string): boolean {
  const semver: unknown = load('next/dist/compiled/semver');
  if (
    !semver ||
    typeof semver !== 'object' ||
    !('satisfies' in semver) ||
    typeof semver.satisfies !== 'function'
  )
    throw new Error('Missing semver parser');
  return range.split('||').every((part) => part.trim()) && semver.satisfies(installed, range) === true;
}

function advisoryMatches(installed: string, range: string, release: boolean): boolean {
  const matches = Bun.semver.satisfies(installed, range);
  if (release && matches !== satisfiesReleaseRange(installed, range))
    throw new Error('Inconsistent advisory range');
  return matches;
}

export function inspectDependencyAudit(input: {
  stdout: string;
  exitCode: number;
  manifest: string;
  lockfile: string;
  policy: unknown;
  today: string;
  carriedPaths?: ReadonlyMap<string, string>;
}): { passed: boolean; findings: DependencyFinding[]; problems: string[]; notes: string[] } {
  // An exit code outside the audit's contract says more than the output it left behind.
  if (![0, 1].includes(input.exitCode)) throw new Error('Inconsistent audit completion');
  const audit = auditSchema.parse(JSON.parse(input.stdout));
  const policy = dependencyPolicySchema.parse(input.policy);
  const parsed = ts.parseConfigFileTextToJson('bun.lock', input.lockfile);
  if (parsed.error) throw new Error('Invalid Bun lockfile');
  const lock = z
    .object({
      lockfileVersion: z.literal(1),
      packages: z.record(z.string(), z.tuple([z.string()]).rest(z.unknown())),
    })
    .parse(parsed.config);
  if (
    (input.exitCode === 1 && !Object.keys(audit).length) ||
    (input.exitCode === 0 && Object.keys(audit).length > 0)
  )
    throw new Error('Inconsistent audit completion');
  const problems: string[] = [];
  const findings = new Map<string, DependencyFinding>();
  const digestMatches = policy.dependencyDigest === dependencyDigest(input.manifest, input.lockfile);
  const today = z.iso.date().parse(input.today);
  for (const [name, advisories] of Object.entries(audit)) {
    const installed = Object.entries(lock.packages).flatMap(([path, entry]) => {
      const prefix = `${name}@`;
      if (!entry[0].startsWith(prefix)) return [];
      return [{ path, version: version.parse(entry[0].slice(prefix.length)) }];
    });
    if (!installed.length) throw new Error('Advisory package missing from lockfile');
    for (const advisory of advisories) {
      if (
        input.carriedPaths &&
        advisories.some((other) => other.url === advisory.url && other.severity !== advisory.severity)
      )
        throw new Error('Conflicting advisory severity');
      const affected = installed.filter((entry) =>
        advisoryMatches(entry.version, advisory.vulnerable_versions, input.carriedPaths !== undefined),
      );
      if (!affected.length) throw new Error('Advisory range does not match locked versions');
      for (const entry of affected) {
        const install: AffectedInstall = {
          package: name,
          ...entry,
          advisory: advisory.url,
          severity: advisory.severity,
        };
        const exception = policy.exceptions.find((candidate) => covers(candidate, install));
        const reviewed = digestMatches && exception && reviewWindowOpen(exception, today);
        // Apply the same registry answer to both trees. Matching the exact version proves the same
        // advisory range without a second registry request that could answer differently.
        const carried = input.carriedPaths?.get(entry.path) === `${name}@${entry.version}`;
        const finding: DependencyFinding = {
          ...install,
          disposition: reviewed ? 'reviewed-exception' : carried ? 'carried' : 'blocked',
        };
        findings.set(`${name}:${entry.version}:${entry.path}:${advisory.url}`, finding);
      }
    }
  }
  if ((policy.exceptions.length || input.carriedPaths) && !digestMatches)
    problems.push(
      'Dependency declarations or lockfile changed; review exceptions against the new dependency tree.',
    );
  const current = [...findings.values()];
  const followUps = exceptionFollowUps(policy.exceptions, current, today);
  problems.push(...followUps.problems);
  return {
    passed: !problems.length && current.every((finding) => finding.disposition !== 'blocked'),
    findings: current,
    problems,
    notes: followUps.notes,
  };
}

const DEPENDENCY_GATE_INPUTS: readonly string[] = [
  'package.json',
  'bun.lock',
  'bunfig.toml',
  '.npmrc',
  'lib/http/response-body.ts',
  'lib/testing/publication/dependency-audit.ts',
  'lib/security/dependency-exceptions.json',
  'scripts/check-dependency-security.ts',
];

/**
 * The changed files that make a change answer for the advisories of its dependency tree. Without one
 * the tree is main's: releases, the nightly and the date look-ahead audit that, so an advisory
 * published overnight stops no change that did not bring it in (docs/technical/security.md, "Supply
 * chain").
 */
export function changedDependencyInputs(changedFiles: readonly string[]): string[] {
  return changedFiles.filter((file) => DEPENDENCY_GATE_INPUTS.includes(file));
}
