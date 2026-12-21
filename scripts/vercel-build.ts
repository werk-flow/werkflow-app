import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildWithCurrentStylesheet } from '../lib/build/stylesheet-drift';
import { checkBuiltStylesheet } from './check-stylesheet';

// The hosted build (vercel.json buildCommand), run in the checkout's root. Vercel restores
// .next/cache, so Turbopack's build cache stays warm; on the rare build that ships an older
// compile of app/globals.css, it rebuilds once cold (lib/build/stylesheet-drift.ts). Unlike
// scripts/build.ts it deletes the stale cache: Vercel would save a moved copy with the next one.
const repositoryRoot = process.cwd();

function runNextBuild(): Promise<number> {
  return new Promise<number>((resolveExit, reject) => {
    const child = spawn('node', [resolve(repositoryRoot, 'node_modules/next/dist/bin/next'), 'build'], {
      cwd: repositoryRoot,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code) => resolveExit(code ?? 1));
  });
}

process.exitCode = await buildWithCurrentStylesheet({
  build: runNextBuild,
  check: () => checkBuiltStylesheet(repositoryRoot),
  moveCacheAside: () =>
    rmSync(resolve(repositoryRoot, '.next/cache/turbopack'), { recursive: true, force: true }),
  warn: (message) => console.warn(`[vercel-build] ${message}`),
});
