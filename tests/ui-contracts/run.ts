import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Glob } from 'bun';
import { z } from 'zod';
import { calculateCandidateFingerprint } from '@/lib/testing/evidence/candidate-identity';
import { withWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { runWithLogCleanup } from '@/lib/testing/runner/command-log';
import { selectsSpec, startVisualBrowser } from '@/lib/testing/runner/visual-browser';
import { openedFixtures } from '@/lib/testing/selection/opened-fixtures';
import { buildContractBundle, buildContractStylesheet } from './bundle';
import { readUiContractReport } from './report';

const repository = resolve(import.meta.dir, '../..');

/** The file that lists, for each spec of the run, the fixtures it can open. */
const openedPath = (directory: string): string => join(directory, 'opened-fixtures.json');

/**
 * The fixtures this run's specs can open. A run of every spec builds, and so checks, every fixture.
 * Each spec's own fixtures go into the directory, where loadContractBundle holds the spec to them.
 */
async function fixturesToBuild(directory: string): Promise<string[]> {
  const listed = async (pattern: string) => Array.fromAsync(new Glob(pattern).scan(import.meta.dir));
  const fixtures = (await listed('fixtures/*.tsx')).map((file) => basename(file, '.tsx')).sort();
  const specs = await listed('*.spec.ts');
  const selected = specs.filter((spec) => selectsSpec(process.argv.slice(2), join(import.meta.dir, spec)));
  const opened = openedFixtures(import.meta.dir, fixtures, selected);
  const listing = Object.fromEntries([...opened].map(([spec, names]) => [spec, [...names]]));
  await writeFile(openedPath(directory), JSON.stringify(listing));
  if (selected.length === specs.length) return fixtures;
  return [...new Set(Object.values(listing).flat())].sort();
}

/** Builds this run's fixtures into the directory and returns the digest of what a page can load. */
async function buildFixtures(directory: string): Promise<string> {
  const digest = createHash('sha256');
  const fixtures = await fixturesToBuild(directory);
  // Some specs test browser code of their own and open no fixture.
  if (!fixtures.length) return digest.digest('hex');
  const build = await buildContractBundle(directory, fixtures);
  if (!build.success) throw new AggregateError(build.logs, 'UI contract fixture compilation failed.');
  for (const output of build.outputs) {
    // Refuse an empty bundle before Playwright launches a browser.
    const source = await output.text();
    if (!source.trim()) throw new Error(`UI contract bundle ${output.path} is empty.`);
    digest.update(source);
  }
  return digest.digest('hex');
}

await withWorkspaceTestLock({ operation: 'UI component contracts', repositoryRoot: repository }, async () => {
  const startedAt = new Date().toISOString();
  const runId = `${startedAt.replaceAll(':', '-').replaceAll('.', '-')}-${randomUUID().slice(0, 8)}`;
  const runDirectory = join(repository, '.agent-logs/ui-contracts', runId);
  await mkdir(runDirectory, { recursive: true });
  const candidateFingerprint = calculateCandidateFingerprint(repository);
  const manifestPath = join(runDirectory, 'manifest.json');
  const logPath = join(runDirectory, 'runner.log');
  const manifest = {
    version: 1,
    runId,
    startedAt,
    candidateFingerprint,
    arguments: process.argv.slice(2),
    kind: 'isolated-component-contracts',
    logPath,
  };
  let bundleSha256: string | undefined;
  let childExitCode: number | null = null;
  await writeFile(manifestPath, JSON.stringify({ ...manifest, status: 'running' }, null, 2));
  // markers.spec.ts also renders in WebKit, which only the pinned image holds.
  const needsWebkit =
    !process.argv.includes('--list') &&
    selectsSpec(process.argv.slice(2), join(import.meta.dir, 'markers.spec.ts'));
  let webkit: Awaited<ReturnType<typeof startVisualBrowser>> | undefined;
  const directory = await mkdtemp(join(tmpdir(), 'werkflow-ui-contracts-'));
  let playwright: Bun.Subprocess | undefined;
  // A signal ends the process before any `finally`, and every fixture together is about 500 MB, in memory where /tmp
  // is a tmpfs. Once Playwright runs, it is stopped first, and the run ends as a failed one. The
  // handler stays, so a second signal cannot end the run before that.
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const)
    process.on(signal, () => {
      if (playwright) return playwright.kill('SIGINT');
      webkit?.stop();
      rmSync(directory, { recursive: true, force: true });
      process.exit(code);
    });
  try {
    bundleSha256 = await buildFixtures(directory);
    // The app's compiled stylesheet, for contracts that assert rendered
    // geometry (clipping, touch targets). Specs opt in with addStyleTag.
    const cssPath = join(directory, 'app.css');
    await writeFile(cssPath, (await buildContractStylesheet()).css);
    if (needsWebkit) {
      // Contracts measure, so their text keeps the image's own smoothing, as the visual references do.
      webkit = await startVisualBrowser(repository, 'subpixel');
    }
    const child = Bun.spawn(
      [
        process.execPath,
        'x',
        'playwright',
        'test',
        '--config',
        join(import.meta.dir, 'playwright.config.ts'),
        ...process.argv.slice(2),
      ],
      {
        cwd: repository,
        env: {
          ...process.env,
          WERKFLOW_UI_CONTRACT_BUNDLES: directory,
          WERKFLOW_UI_CONTRACT_CSS: cssPath,
          WERKFLOW_UI_CONTRACT_OPENED: openedPath(directory),
          WERKFLOW_UI_CONTRACT_RUN_DIRECTORY: runDirectory,
          WERKFLOW_UI_CONTRACT_WEBKIT: webkit?.environment.PW_TEST_CONNECT_WS_ENDPOINT,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    playwright = child;
    const log = createWriteStream(logPath, { flags: 'a' });
    let logError: Error | null = null;
    log.on('error', (error) => {
      logError ??= error;
    });
    const capture = async (
      source: ReadableStream<Uint8Array>,
      destination: NodeJS.WriteStream,
    ): Promise<void> => {
      const reader = source.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          destination.write(value);
          log.write(value);
        }
      } finally {
        reader.releaseLock();
      }
    };
    process.exitCode = await runWithLogCleanup({
      command: async () => {
        const output = Promise.allSettled([
          capture(child.stdout, process.stdout),
          capture(child.stderr, process.stderr),
        ]);
        childExitCode = await child.exited;
        for (const result of await output) if (result.status === 'rejected') throw result.reason;
        return childExitCode;
      },
      closeLog: () =>
        new Promise<void>((resolveLog, rejectLog) => {
          log.end((error?: Error | null) => {
            const failure = logError ?? error;
            if (failure) rejectLog(failure);
            else resolveLog();
          });
        }),
      reportSecondaryFailure: (error) => {
        console.error(`UI runner log cleanup also failed: ${String(error)}`);
      },
    });
    const listing = process.argv.includes('--list');
    const { counts, reportError } = await readUiContractReport({
      path: join(runDirectory, 'report.json'),
      exitCode: process.exitCode,
      listing,
    });
    const finalCandidateFingerprint = calculateCandidateFingerprint(repository);
    const status =
      process.exitCode !== 0
        ? 'failed'
        : listing
          ? 'discovery'
          : candidateFingerprint !== finalCandidateFingerprint
            ? 'stale'
            : 'passed';
    await writeFile(
      manifestPath,
      JSON.stringify(
        {
          ...manifest,
          status,
          bundleSha256,
          completedAt: new Date().toISOString(),
          exitCode: process.exitCode,
          finalCandidateFingerprint,
          counts,
          reportError,
          ...(process.exitCode !== 0
            ? {
                error: `Playwright exited with code ${process.exitCode}. Original output is recorded in runner.log.`,
              }
            : {}),
        },
        null,
        2,
      ),
    );
    if (status === 'stale')
      throw new Error(
        'UI contract inputs changed during the run. Results remain recorded but do not qualify the final candidate.',
      );
  } catch (error) {
    const current = z.object({ status: z.string() }).parse(JSON.parse(await readFile(manifestPath, 'utf8')));
    if (current.status === 'running')
      await writeFile(
        manifestPath,
        JSON.stringify(
          {
            ...manifest,
            status: 'failed',
            bundleSha256,
            exitCode: childExitCode,
            completedAt: new Date().toISOString(),
            error: error instanceof Error ? error.message : String(error),
          },
          null,
          2,
        ),
      );
    throw error;
  } finally {
    webkit?.stop();
    // mkdtemp owns this exact directory; no repository or user files are removed.
    await rm(directory, { recursive: true, force: true });
  }
});
