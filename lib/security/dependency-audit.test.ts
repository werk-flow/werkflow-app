// check:changed scans scripts/check-dependency-security.ts {app,components,hooks,lib}/**/*.{js,jsx,ts,tsx,cjs,mjs,cts,mts} supabase/functions/**/*.{js,jsx,ts,tsx,cjs,mjs,cts,mts} lib/security/dependency-exceptions.json
import { expect, test } from 'bun:test';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';
import { join, relative, resolve } from 'node:path';
const repositoryRoot = resolve(import.meta.dir, '../..');
import {
  AUDIT_ATTEMPTS,
  type AuditRun,
  dependencyDigest,
  firstAuditAnswer,
  inspectDependencyAudit,
  runBunAudit,
} from '../testing/publication/dependency-audit';
import { carriedDependencyPaths } from '../testing/selection/dependency-change';
import { temporaryDirectory } from '../testing/temporary-directory';
import { z } from '@/lib/zod';

const advisory = 'https://github.com/advisories/GHSA-1234-5678-abcd';
const manifest = '{"dependencies":{"tool":"1.2.3"}}';
const lockfile = '{"lockfileVersion":1,"packages":{"tool":["tool@1.2.3"]}}';
const exception = {
  package: 'tool',
  version: '1.2.3',
  advisory,
  severity: 'high',
  paths: ['tool'],
  reviewedOn: '2026-09-07',
  expiresOn: '2026-10-07',
  rationale: 'Reviewed exact fixture installation with no request input.',
  evidence: ['fixture'],
};
const policy = {
  version: 1,
  dependencyDigest: dependencyDigest(manifest, lockfile),
  exceptions: [exception],
};
const audit = { tool: [{ url: advisory, severity: 'high', vulnerable_versions: '<1.2.4' }] };
const input = { stdout: JSON.stringify(audit), exitCode: 1, manifest, lockfile, policy, today: '2026-09-07' };
// The exception fields the checked-in policy checks below read; inspectDependencyAudit
// owns the full policy schema.
const reviewedPolicySchema = z.object({
  exceptions: z.array(
    z.object({
      package: z.string(),
      advisory: z.string(),
      reviewedOn: z.string(),
      expiresOn: z.string(),
      rationale: z.string(),
      evidence: z.array(z.string()),
    }),
  ),
});

test('accepts clean audit and narrowly reviewed exact findings', () => {
  const clean = { ...input, stdout: '{}', exitCode: 0, policy: { ...policy, exceptions: [] } };
  expect(inspectDependencyAudit(clean)).toEqual({ passed: true, findings: [], problems: [], notes: [] });
  expect(inspectDependencyAudit(input).findings[0]?.disposition).toBe('reviewed-exception');
  expect(
    inspectDependencyAudit({ ...input, policy: { ...policy, exceptions: [] } }).findings[0]?.disposition,
  ).toBe('blocked');
});

test('a new unreviewed finding fails, and a note on another exception cannot pass it', () => {
  const unreviewed = inspectDependencyAudit({ ...input, policy: { ...policy, exceptions: [] } });
  expect(unreviewed.passed).toBe(false);
  expect(unreviewed.findings[0]?.disposition).toBe('blocked');
  // The reviewed advisory went away and a new one arrived on the same installed package.
  const replaced = inspectDependencyAudit({
    ...input,
    stdout: JSON.stringify({ tool: [{ ...audit.tool[0], url: advisory.replace('abcd', 'dcba') }] }),
  });
  expect(replaced.passed).toBe(false);
  expect(replaced.findings[0]?.disposition).toBe('blocked');
  expect(replaced.notes).toHaveLength(1);
});

test('an exception a changed path, severity or version outgrew fails as a review, never a note', () => {
  for (const changed of [{ severity: 'moderate' }, { paths: ['nested/tool'] }, { version: '1.2.2' }]) {
    const result = inspectDependencyAudit({
      ...input,
      policy: { ...policy, exceptions: [{ ...exception, ...changed }] },
    });
    expect(result.passed).toBe(false);
    expect(result.findings[0]?.disposition).toBe('blocked');
    expect(result.problems).toHaveLength(1);
    expect(result.notes).toEqual([]);
  }
});

test('a stale dependency digest fails, also when the tree change removed every finding', () => {
  const changed = inspectDependencyAudit({ ...input, manifest: '{"dependencies":{"tool":"^1.2.3"}}' });
  expect(changed.passed).toBe(false);
  expect(changed.findings[0]?.disposition).toBe('blocked');
  expect(changed.problems).toHaveLength(1);
  // Good news from this repository's own diff is still a tree nobody reviewed against the exceptions.
  const upgraded = inspectDependencyAudit({
    ...input,
    stdout: '{}',
    exitCode: 0,
    lockfile: lockfile.replaceAll('1.2.3', '1.2.4'),
  });
  expect(upgraded.passed).toBe(false);
  expect(upgraded.problems).toEqual([
    'Dependency declarations or lockfile changed; review exceptions against the new dependency tree.',
  ]);
});

test('a withdrawn advisory leaves a cleanup note and the check passes', () => {
  const withdrawn = inspectDependencyAudit({ ...input, stdout: '{}', exitCode: 0 });
  expect(withdrawn).toEqual({
    passed: true,
    findings: [],
    problems: [],
    notes: [
      `Exception tool@1.2.3 (${advisory}) matches no current finding; remove it from lib/security/dependency-exceptions.json. After 2026-10-07 it fails this check.`,
    ],
  });
  expect(inspectDependencyAudit(input).notes).toEqual([]);
});

test('the advisory narrowing of 2026-11-05 passes with a note on the same commit', () => {
  const url = 'https://github.com/advisories/GHSA-g3hv-75wg-m249';
  const estree = '@typescript-eslint/typescript-estree/minimatch';
  const lock = JSON.stringify({
    lockfileVersion: 1,
    packages: { minimatch: ['minimatch@3.1.5'], [estree]: ['minimatch@9.0.9'] },
  });
  const reviewed = { ...exception, package: 'minimatch', advisory: url, severity: 'moderate' };
  const day = {
    ...input,
    lockfile: lock,
    today: '2026-11-05',
    policy: {
      ...policy,
      dependencyDigest: dependencyDigest(manifest, lock),
      exceptions: [
        { ...reviewed, version: '3.1.5', paths: ['minimatch'], expiresOn: '2026-11-30' },
        { ...reviewed, version: '9.0.9', paths: [estree], expiresOn: '2026-11-30' },
      ],
    },
  };
  const range = (vulnerable_versions: string): string =>
    JSON.stringify({ minimatch: [{ url, severity: 'moderate', vulnerable_versions }] });

  const before = inspectDependencyAudit({ ...day, stdout: range('<11.0.1') });
  expect(before.passed).toBe(true);
  expect(before.notes).toEqual([]);

  const after = inspectDependencyAudit({ ...day, stdout: range('>=7.0.0 <11.0.1') });
  expect(after.passed).toBe(true);
  expect(after.problems).toEqual([]);
  expect(after.notes).toEqual([
    `Exception minimatch@3.1.5 (${url}) matches no current finding; remove it from lib/security/dependency-exceptions.json. After 2026-11-30 it fails this check.`,
  ]);
  expect(after.findings.map((finding) => [finding.version, finding.disposition])).toEqual([
    ['9.0.9', 'reviewed-exception'],
  ]);
});

test('a review window that is closed fails, whether or not the exception still matches', () => {
  const inverted = { ...exception, reviewedOn: '2026-09-07', expiresOn: '2026-09-06' };
  for (const today of ['2026-09-06', '2026-10-08']) {
    const matching = inspectDependencyAudit({ ...input, today });
    expect(matching.passed).toBe(false);
    expect(matching.findings[0]?.disposition).toBe('blocked');
    expect(matching.problems).toHaveLength(1);
    // A cleanup note must not outlive its review: the old "matches nothing" failure covered this case.
    const unmatched = inspectDependencyAudit({ ...input, today, stdout: '{}', exitCode: 0 });
    expect(unmatched.passed).toBe(false);
    expect(unmatched.problems).toHaveLength(1);
    expect(unmatched.notes).toEqual([]);
  }
  const reversed = inspectDependencyAudit({
    ...input,
    stdout: '{}',
    exitCode: 0,
    policy: { ...policy, exceptions: [inverted] },
  });
  expect(reversed.passed).toBe(false);
});

test('an invalid exception date stops the check, whether or not the exception still matches', () => {
  for (const date of [{ expiresOn: '2026-13-01' }, { reviewedOn: 'soon' }]) {
    const invalid = { ...policy, exceptions: [{ ...exception, ...date }] };
    expect(() => inspectDependencyAudit({ ...input, policy: invalid })).toThrow();
    expect(() => inspectDependencyAudit({ ...input, stdout: '{}', exitCode: 0, policy: invalid })).toThrow();
  }
});

test('network failures, invalid JSON, mismatched lockfiles and inconsistent exit codes cannot become green', () => {
  for (const changed of [
    { exitCode: 2 },
    { stdout: 'upstream unavailable' },
    { stdout: '{}' },
    { exitCode: 0 },
    { lockfile: '{}' },
    { stdout: JSON.stringify({ absent: audit.tool }) },
    { stdout: JSON.stringify({ tool: [{ ...audit.tool[0], vulnerable_versions: '>2' }] }) },
  ]) {
    expect(() => inspectDependencyAudit({ ...input, ...changed })).toThrow();
  }
  // A crashed audit is named as such, even when it left unparseable output.
  expect(() => inspectDependencyAudit({ ...input, exitCode: 2, stdout: 'upstream unavailable' })).toThrow(
    'Inconsistent audit completion',
  );
});

test('duplicate advisory ranges yield one finding per affected installed path', () => {
  expect(
    inspectDependencyAudit({ ...input, stdout: JSON.stringify({ tool: [audit.tool[0], audit.tool[0]] }) })
      .findings,
  ).toHaveLength(1);
});

test('checked-in exceptions remain narrow, explained and short lived', () => {
  const reviewed = reviewedPolicySchema.parse(
    JSON.parse(readFileSync(resolve(repositoryRoot, 'lib/security/dependency-exceptions.json'), 'utf8')),
  );
  for (const item of reviewed.exceptions) {
    expect(item.rationale.length).toBeGreaterThan(30);
    expect(item.evidence).toContain(item.advisory);
    expect(Date.parse(item.expiresOn) - Date.parse(item.reviewedOn)).toBeLessThanOrEqual(31 * 86400000);
    expect(item.package).not.toBe('ws');
  }
});

test('reviewed vulnerable glob and YAML toolchains cannot be imported into application source', () => {
  const reviewed = reviewedPolicySchema.parse(
    JSON.parse(readFileSync(resolve(repositoryRoot, 'lib/security/dependency-exceptions.json'), 'utf8')),
  );
  const reviewedPackages = new Set(reviewed.exceptions.map((item) => item.package));
  const toolchain =
    /^(?:brace-expansion|js-yaml|minimatch|picomatch|micromatch|tinyglobby|eslint|eslint-config-next|eslint-plugin-[^/]+|@eslint\/[^/]+|@typescript-eslint\/[^/]+)(?:\/|$)/;
  const isTooling = (specifier: string): boolean => {
    const parts = specifier.split('/');
    const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
    return reviewedPackages.has(name) || toolchain.test(specifier);
  };
  const violations: string[] = [];
  for (const directory of ['app', 'components', 'hooks', 'lib', 'supabase/functions']) {
    // Files only: a route folder can carry a script name (app/sw.js/route.ts).
    for (const entry of readdirSync(resolve(repositoryRoot, directory), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const path = relative(repositoryRoot, resolve(entry.parentPath, entry.name)).replaceAll('\\', '/');
      if (
        !/\.[cm]?[jt]sx?$/.test(path) ||
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) ||
        path.startsWith('lib/testing/')
      )
        continue;
      const source = readFileSync(resolve(repositoryRoot, path), 'utf8');
      // Parse only potential package references; the AST still decides whether they are imports.
      if (
        ![...reviewedPackages].some((name) => source.includes(name)) &&
        !/(?:brace-expansion|js-yaml|minimatch|picomatch|micromatch|tinyglobby|eslint|@typescript-eslint)/.test(
          source,
        )
      )
        continue;
      const imported = ts.preProcessFile(source, true, true).importedFiles;
      if (imported.some((item) => isTooling(item.fileName))) violations.push(path);
    }
  }
  expect(violations).toEqual([]);
});

/** What firstAuditAnswer makes of these runs in turn, with how often it asked and paused. */
async function answerOf(runs: readonly AuditRun[]) {
  let asked = 0;
  let paused = 0;
  const answer = await firstAuditAnswer(
    async () => {
      const run = runs[asked];
      asked += 1;
      if (!run) throw new Error('Asked more often than allowed.');
      return run;
    },
    async () => {
      paused += 1;
    },
  );
  return { answer, asked, paused };
}

const silent: AuditRun = { stdout: '', exitCode: 1, signal: null };
const finding: AuditRun = { stdout: JSON.stringify(audit), exitCode: 1, signal: null };

test('only silence is asked again, a bounded number of times, and silence to the end is no answer', async () => {
  expect(AUDIT_ATTEMPTS).toBe(3);
  expect(await answerOf([silent, silent, silent])).toEqual({ answer: undefined, asked: 3, paused: 2 });
  expect(await answerOf([silent, finding])).toEqual({ answer: finding, asked: 2, paused: 1 });
  // A run killed at its deadline may have printed half an answer.
  const killed: AuditRun = { ...finding, exitCode: 143, signal: 'SIGTERM' };
  expect(await answerOf([killed, killed, killed])).toEqual({ answer: undefined, asked: 3, paused: 2 });
});

test('a finding, a clean answer and an unreadable one each stand after the first attempt', async () => {
  for (const run of [
    finding,
    { ...silent, stdout: '{}', exitCode: 0 },
    { ...silent, stdout: 'upstream unavailable' },
    { ...silent, exitCode: 2 },
  ])
    expect(await answerOf([run, silent])).toEqual({ answer: run, asked: 1, paused: 0 });
});

test('Bun itself prints nothing without an answer of the registry, and JSON with one', async () => {
  const root = temporaryDirectory('bun-audit-');
  writeFileSync(join(root, 'package.json'), '{"name":"fixture","dependencies":{"tool":"1.2.3"}}');
  writeFileSync(
    join(root, 'bun.lock'),
    JSON.stringify({
      lockfileVersion: 1,
      workspaces: { '': { name: 'fixture', dependencies: { tool: '1.2.3' } } },
      packages: { tool: ['tool@1.2.3', '', {}, 'sha512-AAAA'] },
    }),
  );
  let respond: () => Response | Promise<Response> = () => new Response();
  const registry = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => respond() });
  const ask = (deadlineMs = 30_000) =>
    runBunAudit(root, {
      deadlineMs,
      env: { NODE_ENV: 'test', PATH: process.env.PATH, HOME: root, npm_config_registry: registry.url.href },
    });
  try {
    for (const response of [
      () => new Response('down', { status: 503 }),
      () => new Response('{"error":"rate limit"}', { status: 429 }),
      () => new Response('<html>'),
      () => new Response(''),
    ]) {
      respond = response;
      expect(await ask()).toEqual(silent);
    }
    respond = () => new Promise<Response>(() => {});
    expect((await ask(500)).signal).toBe('SIGTERM');

    respond = () => Response.json({});
    const clean = await ask();
    expect(clean).toMatchObject({ exitCode: 0, signal: null });
    expect(JSON.parse(clean.stdout)).toEqual({});
    respond = () => Response.json({ tool: [{ ...audit.tool[0], id: 1, title: 'Fixture' }] });
    const found = await ask();
    expect(found).toMatchObject({ exitCode: 1, signal: null });
    expect(JSON.parse(found.stdout)).toMatchObject(audit);
  } finally {
    await registry.stop(true);
  }
});

function tree(version = '1.2.3', section = 'dependencies', second = false): string {
  return JSON.stringify({
    lockfileVersion: 1,
    workspaces: { '': { name: 'fixture', [section]: { parent: '1.0.0', ...(second && { tool: '1.2.3' }) } } },
    packages: {
      parent: ['parent@1.0.0', '', { dependencies: { tool: version } }, 'sha512-AAAA'],
      tool: [`tool@${second ? '1.2.3' : version}`, '', {}, 'sha512-AAAA'],
      ...(second && { 'parent/tool': [`tool@${version}`, '', {}, 'sha512-AAAA'] }),
    },
  });
}

const releaseManifest = '{"name":"fixture","dependencies":{"parent":"1.0.0"}}';

function releaseInput(candidate = tree(), production = tree()) {
  return {
    ...input,
    manifest: releaseManifest,
    lockfile: candidate,
    policy: { ...policy, exceptions: [], dependencyDigest: dependencyDigest(releaseManifest, candidate) },
    carriedPaths: carriedDependencyPaths(candidate, production),
  };
}

test('the release carries the exact affected version, never a new or second vulnerable version', () => {
  expect(inspectDependencyAudit(releaseInput())).toMatchObject({
    passed: true,
    findings: [{ disposition: 'carried', advisory, version: '1.2.3' }],
  });
  expect(inspectDependencyAudit(releaseInput(tree('1.2.2'))).passed).toBe(false);
  expect(inspectDependencyAudit(releaseInput(tree('1.2.2', 'dependencies', true)))).toMatchObject({
    passed: false,
    findings: [
      { version: '1.2.3', disposition: 'carried' },
      { version: '1.2.2', disposition: 'blocked' },
    ],
  });
});

test('a transitive tool in production cannot cover the same version at runtime', () => {
  const tool = tree('1.2.3', 'devDependencies');
  expect(inspectDependencyAudit(releaseInput(tool, tool)).passed).toBe(true);
  expect(inspectDependencyAudit(releaseInput(tree(), tool)).passed).toBe(false);
});

test('an optional peer of the live app cannot turn a dev tool into runtime evidence', () => {
  const peer = tree()
    .replace(
      '"dependencies":{"tool":"1.2.3"}',
      '"peerDependencies":{"tool":"1.2.3"},"optionalPeers":["tool"]',
    )
    .replace('"name":"fixture"', '"name":"fixture","devDependencies":{"tool":"1.2.3"}');
  expect(inspectDependencyAudit(releaseInput(tree(), peer)).passed).toBe(false);
  expect(inspectDependencyAudit(releaseInput(peer, tree('1.2.3', 'devDependencies'))).passed).toBe(false);
});

test('a peer that a live workspace declares cannot turn a dev tool into runtime evidence', () => {
  const lock = (root: object, kit: object) =>
    JSON.stringify({
      lockfileVersion: 1,
      workspaces: {
        '': { name: 'fixture', dependencies: { kit: 'workspace:*' }, ...root },
        'packages/kit': { name: 'kit', ...kit },
      },
      packages: { kit: ['kit@workspace:packages/kit'], tool: ['tool@1.2.3', '', {}, 'sha512-AAAA'] },
    });
  const tool = { tool: '1.2.3' };
  const required = { dependencies: { kit: 'workspace:*', ...tool } };
  const peer = { peerDependencies: tool, devDependencies: tool };
  // The peer sits in the app itself, then in a workspace the app depends on.
  for (const live of [lock(peer, {}), lock({}, peer)])
    expect(carriedDependencyPaths(lock(required, {}), live).has('tool')).toBe(false);
  expect(carriedDependencyPaths(lock(required, {}), lock(required, {})).has('tool')).toBe(true);
});

test('a missing nested version cannot make an incompatible development copy count as runtime', () => {
  const missing = tree()
    .replace('"tool":"1.2.3"', '"tool":"^2.0.0"')
    .replace('"name":"fixture"', '"name":"fixture","devDependencies":{"tool":"1.2.3"}');
  for (const range of ['^2.0.0', 'latest', 'x-next', 'x64'])
    expect(inspectDependencyAudit(releaseInput(tree(), missing.replace('^2.0.0', range))).passed).toBe(false);
});

test('release carry needs a current digest and one severity per advisory', () => {
  const release = releaseInput();
  expect(inspectDependencyAudit({ ...release, manifest: '{}' }).passed).toBe(false);
  expect(inspectDependencyAudit({ ...release, manifest: '{}', stdout: '{}', exitCode: 0 }).passed).toBe(
    false,
  );
  const stdout = JSON.stringify({ tool: [audit.tool[0], { ...audit.tool[0], severity: 'critical' }] });
  expect(() => inspectDependencyAudit({ ...release, stdout })).toThrow();
});

test('a registry tag is not a vulnerable version range even when Bun treats it as a wildcard', () => {
  for (const vulnerable_versions of ['x-next', 'x64', '  ', '1.2.3 ||']) {
    const stdout = JSON.stringify({ tool: [{ ...audit.tool[0], vulnerable_versions }] });
    expect(() => inspectDependencyAudit({ ...releaseInput(), stdout })).toThrow();
  }
});

test('an empty, broken or unsupported production tree proves nothing even for a clean candidate', () => {
  for (const bad of [
    '',
    'bad',
    '{}',
    tree().replace('Version":1', 'Version":2'),
    '{"lockfileVersion":1,"workspaces":{"":{}},"packages":{}}',
    tree().replace('"parent":"1.0.0"', '"missing":"1.0.0"'),
    tree().replace('"tool":"1.2.3"', '"missing":"1.0.0","tool":"1.2.3"'),
  ])
    expect(() => carriedDependencyPaths(tree(), bad)).toThrow();
  for (const completion of [{ stdout: '' }, { exitCode: 0 }, { stdout: '{}' }])
    expect(() => inspectDependencyAudit({ ...releaseInput(), ...completion })).toThrow();
});

test('only the expired or outgrown review of the carried finding can lapse', () => {
  const release = releaseInput();
  const check = (review: typeof exception, overrides = {}) =>
    inspectDependencyAudit({
      ...release,
      today: '2026-10-08',
      policy: { ...release.policy, exceptions: [review] },
      ...overrides,
    });
  expect(check(exception).passed).toBe(true);
  expect(check({ ...exception, expiresOn: '2026-10-09', severity: 'moderate' }).passed).toBe(true);
  expect(check(exception, { stdout: '{}', exitCode: 0 }).passed).toBe(false);
  expect(check({ ...exception, advisory: advisory.replace('abcd', 'dcba') }).passed).toBe(false);
  expect(check({ ...exception, version: '1.2.2' }).passed).toBe(false);
  expect(check({ ...exception, reviewedOn: '2026-10-09' }).passed).toBe(false);
  expect(check(exception, { manifest: '{}' }).passed).toBe(false);
});

/** Runs the real script on a fixture whose one affected package production has, against a local registry. */
async function auditScript(
  check: (
    cwd: string,
    run: (args?: readonly string[], productionLock?: string) => Promise<{ exit: number; log: string }>,
  ) => Promise<void>,
): Promise<void> {
  const cwd = temporaryDirectory('release-audit-');
  mkdirSync(join(cwd, 'lib/security'), { recursive: true });
  writeFileSync(join(cwd, 'package.json'), releaseManifest);
  writeFileSync(join(cwd, 'bun.lock'), tree());
  writeFileSync(join(cwd, 'lib/security/dependency-exceptions.json'), JSON.stringify(releaseInput().policy));
  const registry = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => Response.json({ tool: [{ ...audit.tool[0], id: 1, title: 'Fixture' }] }),
  });
  try {
    await check(cwd, async (args = [], productionLock = '') => {
      const child = Bun.spawn(
        [process.execPath, resolve(repositoryRoot, 'scripts/check-dependency-security.ts'), ...args],
        {
          cwd,
          stdout: 'pipe',
          stderr: 'pipe',
          env: {
            ...process.env,
            HOME: cwd,
            npm_config_registry: registry.url.href,
            GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
            GITHUB_OUTPUT: join(cwd, 'output'),
            CI_PRODUCTION_LOCK: productionLock,
          },
        },
      );
      return { exit: await child.exited, log: await new Response(child.stdout).text() };
    });
  } finally {
    await registry.stop(true);
  }
}

test('the script blocks by default and reports a carried advisory only with an explicit readable lock', () =>
  auditScript(async (cwd, run) => {
    const strict = await run();
    expect(strict.exit).toBe(1);
    expect(strict.log).toContain(`tool@1.2.3: ${advisory}`);
    expect((await run(['--release-lock', 'missing.lock'])).exit).toBe(1);
    const warning = `tool@1.2.3 ${advisory} passes because production already has it.`;
    const release = await run(['--release-lock', 'bun.lock']);
    expect(release.exit).toBe(0);
    expect(release.log).toContain(`::warning::${warning}`);
    expect(readFileSync(join(cwd, 'summary'), 'utf8')).toContain(warning);
    expect(readFileSync(join(cwd, 'output'), 'utf8')).toBe('carried=true\n');
  }));

test('a full run names the lock in its environment, and a version production lacks still blocks', () =>
  auditScript(async (cwd, run) => {
    writeFileSync(join(cwd, 'older.lock'), tree('1.2.2'));
    expect((await run([], 'bun.lock')).exit).toBe(0);
    expect((await run([], 'older.lock')).exit).toBe(1);
    expect((await run([], 'missing.lock')).exit).toBe(1);
  }));
