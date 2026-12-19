import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildWithCurrentStylesheet } from '../lib/build/stylesheet-drift';
import { checkBuiltStylesheet } from './check-stylesheet';
import { calculateBuildInputs, type BuildReceipt } from '../lib/testing/evidence/build-identity';
import { assertAppPortFree, workspacePorts } from '../lib/testing/runner/app-port';
import { NEXT_BUILD_HEAP_MB, withHeavyNodeHeap } from '../lib/testing/runner/heavy-command';
import { acquireHeavySlot } from '../lib/testing/runner/heavy-slot';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';

// The one local production build (`bun run build`). It records the build the
// test server serves; Vercel runs scripts/vercel-build.ts (vercel.json buildCommand).
// It holds one of the machine's heavy slots until it exits (lib/testing/runner/heavy-slot.ts);
// inside `bun run test:server`, it reuses the server's slot.
const repositoryRoot = realpathSync(resolve(import.meta.dir, '..'));

function runNextBuild(buildId: string): Promise<number> {
  return new Promise<number>((resolveExit, reject) => {
    const child = spawn(
      'node',
      [resolve(repositoryRoot, 'node_modules/next/dist/bin/next'), 'build', ...process.argv.slice(2)],
      {
        cwd: repositoryRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          NODE_ENV: 'production',
          NODE_OPTIONS: withHeavyNodeHeap(process.env.NODE_OPTIONS, NEXT_BUILD_HEAP_MB),
          WERKFLOW_BUILD_ID: buildId,
        },
      },
    );
    child.once('error', reject);
    child.once('exit', (code) => resolveExit(code ?? 1));
  });
}

// Moved aside, never deleted: the next build starts cold, and the last stale cache stays for a look.
const TURBOPACK_CACHE = resolve(repositoryRoot, '.next/cache/turbopack');
const STALE_TURBOPACK_CACHE = resolve(repositoryRoot, '.next/cache/turbopack-stale');

function moveTurbopackCacheAside(): void {
  if (!existsSync(TURBOPACK_CACHE)) return;
  rmSync(STALE_TURBOPACK_CACHE, { recursive: true, force: true });
  renameSync(TURBOPACK_CACHE, STALE_TURBOPACK_CACHE);
}

await withWorkspaceTestLock({ operation: 'production build', repositoryRoot }, async () => {
  await acquireHeavySlot('build');
  const ports = workspacePorts(repositoryRoot);
  for (const port of new Set([ports.app, ports.dev])) await assertAppPortFree(port);
  const receiptPath = resolve(repositoryRoot, '.next/werkflow-build-receipt.json');
  if (existsSync(receiptPath)) rmSync(receiptPath);
  const inputs = calculateBuildInputs(repositoryRoot);
  const buildId = randomUUID();
  const exitCode = await buildWithCurrentStylesheet({
    build: () => runNextBuild(buildId),
    check: () => checkBuiltStylesheet(repositoryRoot),
    moveCacheAside: moveTurbopackCacheAside,
    warn: (message) => console.warn(`[werkflow-build] ${message}`),
  });
  if (exitCode !== 0) {
    process.exitCode = exitCode;
    return;
  }
  const after = calculateBuildInputs(repositoryRoot);
  if (JSON.stringify(after) !== JSON.stringify(inputs))
    throw new Error(
      'Build inputs changed during compilation. Freeze application and environment edits, then rebuild.',
    );
  if (readFileSync(resolve(repositoryRoot, '.next/BUILD_ID'), 'utf8').trim() !== buildId)
    throw new Error('Next did not persist the requested build identity.');
  const receipt: BuildReceipt = {
    version: 1,
    ...inputs,
    repositoryRoot,
    buildId,
    completedAt: new Date().toISOString(),
  };
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`[werkflow-build] Recorded ${buildId} for this workspace and environment.`);
});
