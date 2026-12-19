// Rule test: a package script that builds, runs tests or changes the local stack takes the workspace lock, and the hosted build stays plain.
// check:changed scans package.json {apps,packages}/*/package.json
// check:changed scans scripts/{build,run-playwright,test-server,verify}.ts tests/ui-contracts/run.ts
import { expect, test } from 'bun:test';
import {
  UNIT_PROGRESS_DEADLINE_MS,
  UNIT_RUN_DEADLINE_MS,
  UNIT_TEST_TIMEOUT_MS,
} from '../../../scripts/unit-test-timeout.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { jsonRecordOrEmpty } from '@/lib/supabase/json';

const repositoryRoot = resolve(import.meta.dir, '../../..');

/** A raw command that replaces `.next`, runs tests or changes the shared local stack. */
const RAW_SHARED_STATE_COMMAND =
  /(?:^|[;&|(]\s*|\b(?:bunx|npx)\s+)(?:next\s+build|bun\s+test|playwright\s+test|supabase\s+(?:db\s+reset|stop))\b/;

/** Package scripts whose runner file must hold the workspace lock for its whole lifetime. */
const LOCKED_SCRIPTS: readonly string[] = [
  'build',
  'test:server',
  'test:unit',
  'test:ui',
  'test:verify',
  'test:golden:focused',
  'test:audit:focused',
  'test:canary:focused',
  'test:diagnostic',
  'test:diagnostic:audit',
];

function rawCommandFindings(scripts: Record<string, string>): string[] {
  return Object.entries(scripts).flatMap(([name, command]) =>
    RAW_SHARED_STATE_COMMAND.test(command)
      ? [
          `"${name}" runs "${command}" without the workspace lock. Call it from a script under scripts/ that wraps it in withWorkspaceTestLock.`,
        ]
      : [],
  );
}

function lockFindings(
  scripts: Record<string, string>,
  readRepositoryFile: (path: string) => string,
): string[] {
  const findings = rawCommandFindings(scripts);
  for (const name of LOCKED_SCRIPTS) {
    // A preload runs first and holds no lock; the script after it must take it.
    const file = /^bun(?:\s+--preload\s+\S+)*\s+(\S+\.ts)\b/.exec(scripts[name] ?? '')?.[1];
    if (!file) findings.push(`"${name}" must run a Bun script that takes the workspace lock.`);
    else if (!readRepositoryFile(file).includes('withWorkspaceTestLock'))
      findings.push(`"${name}" runs ${file}, which does not call withWorkspaceTestLock.`);
  }
  return findings;
}

const readRepositoryFile = (path: string): string => readFileSync(resolve(repositoryRoot, path), 'utf8');
const scriptsOf = (manifest: string): Record<string, string> =>
  z
    .object({ scripts: z.record(z.string(), z.string()).default({}) })
    .parse(JSON.parse(readRepositoryFile(manifest))).scripts;
const packageScripts = scriptsOf('package.json');
/** A workspace's scripts, named `<workspace>:<script>`; `bun run --cwd` reaches them from the root. */
const workspaceScripts = Object.fromEntries(
  [...new Bun.Glob('{apps,packages}/*/package.json').scanSync({ cwd: repositoryRoot })].flatMap((manifest) =>
    Object.entries(scriptsOf(manifest)).map(([name, command]) => [`${manifest}:${name}`, command]),
  ),
);

test('every package script that builds, tests or resets goes through the workspace lock', () => {
  expect(lockFindings(packageScripts, readRepositoryFile)).toEqual([]);
});

test('a workspace package runs no tests, build or stack reset outside the workspace lock', () => {
  expect(rawCommandFindings(workspaceScripts)).toEqual([]);
  expect(rawCommandFindings({ 'apps/mobile/package.json:test': 'bun test' })).toEqual([
    '"apps/mobile/package.json:test" runs "bun test" without the workspace lock. Call it from a script under scripts/ that wraps it in withWorkspaceTestLock.',
  ]);
});

test('a planted raw command or an unlocked runner is named with the way out', () => {
  const planted = lockFindings(
    {
      ...packageScripts,
      build: 'next build',
      'db:reset': 'supabase db reset',
      'test:unit': 'bun scripts/x.ts',
    },
    (path) => (path === 'scripts/x.ts' ? 'await run();' : readRepositoryFile(path)),
  );
  expect(planted).toEqual([
    '"build" runs "next build" without the workspace lock. Call it from a script under scripts/ that wraps it in withWorkspaceTestLock.',
    '"db:reset" runs "supabase db reset" without the workspace lock. Call it from a script under scripts/ that wraps it in withWorkspaceTestLock.',
    '"build" must run a Bun script that takes the workspace lock.',
    '"test:unit" runs scripts/x.ts, which does not call withWorkspaceTestLock.',
  ]);
});

test('the hosted build stays outside the local build receipt and lock', () => {
  const vercel = jsonRecordOrEmpty(JSON.parse(readRepositoryFile('vercel.json')));
  expect(vercel.buildCommand).toBe('bun scripts/vercel-build.ts');
  expect(readRepositoryFile('scripts/vercel-build.ts')).not.toMatch(
    /withWorkspaceTestLock|acquireHeavySlot|build-receipt/,
  );
});

test('every bun test process loads the shared hang guard', () => {
  expect(readRepositoryFile('bunfig.toml')).toContain('preload = ["./scripts/unit-test-preload.ts"]');
  expect(readRepositoryFile('scripts/unit-test-preload.ts')).toMatch(
    /^setDefaultTimeout\(UNIT_TEST_TIMEOUT_MS\);$/m,
  );
  // The preload bounds only the first file of a run in Bun 1.3.14; the flag bounds every file, and
  // the watchdog bounds the run where a test blocks Bun's timer (unit-run-watchdog.test.ts).
  const runner = readRepositoryFile('scripts/run-unit-tests.ts').replace(/\s+/g, ' ');
  expect(runner).toContain("'--timeout', String(UNIT_TEST_TIMEOUT_MS)");
  expect(runner).toContain('runWatchedUnitTests(');
});

test('the suite deadlines give the per-test hang guard time to report first', () => {
  expect(UNIT_PROGRESS_DEADLINE_MS).toBe(2 * UNIT_TEST_TIMEOUT_MS);
  expect(UNIT_RUN_DEADLINE_MS).toBeGreaterThan(UNIT_PROGRESS_DEADLINE_MS);
});
