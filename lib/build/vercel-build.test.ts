import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// scripts/vercel-build.ts, run as Vercel runs it: in the checkout's root, with `next build`
// stood in by a script that ships the stale sheet whenever Turbopack's build cache is on disk,
// as the reproduced build did, and the current one after a cold build.
const ENTRY = resolve(import.meta.dir, '../../scripts/vercel-build.ts');
const SOURCE = '.card { color: red; }\n[data-page-header="page"] { padding-inline: 2rem; }';
const STALE = '.card{color:red}';
const NEXT = `
const fs = require('node:fs');
const cache = '.next/cache/turbopack';
const stale = fs.existsSync(cache) || process.env.STAND_IN_ALWAYS_STALE === '1';
fs.mkdirSync('.next/static/chunks', { recursive: true });
fs.writeFileSync('.next/static/chunks/app.css', stale ? ${JSON.stringify(STALE)} : ${JSON.stringify(SOURCE)});
fs.mkdirSync(cache, { recursive: true });
fs.appendFileSync('.next/builds.log', stale ? 'stale\\n' : 'current\\n');
`;

let root = '';
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = '';
});

/** A checkout with app/globals.css and the stand-in next; `warm` leaves a build cache from an earlier build. */
function checkout(warm: boolean): string {
  root = mkdtempSync(join(tmpdir(), 'vercel-build-'));
  mkdirSync(join(root, 'app'));
  writeFileSync(join(root, 'app/globals.css'), SOURCE);
  mkdirSync(join(root, 'node_modules/next/dist/bin'), { recursive: true });
  writeFileSync(join(root, 'node_modules/next/dist/bin/next'), NEXT);
  if (warm) mkdirSync(join(root, '.next/cache/turbopack'), { recursive: true });
  return root;
}

function build(cwd: string, alwaysStale = false) {
  const run = Bun.spawnSync(['bun', ENTRY], {
    cwd,
    env: { ...process.env, STAND_IN_ALWAYS_STALE: alwaysStale ? '1' : '' },
  });
  return {
    exitCode: run.exitCode,
    output: `${run.stdout.toString()}${run.stderr.toString()}`,
    builds: readFileSync(join(cwd, '.next/builds.log'), 'utf8').trim().split('\n'),
  };
}

test('a build that ships the current sheet builds once', () => {
  const run = build(checkout(false));
  expect(run.exitCode, run.output).toBe(0);
  expect(run.builds).toEqual(['current']);
});

test('a warm build that ships a stale sheet deletes the cache and rebuilds once cold', () => {
  const cwd = checkout(true);
  const run = build(cwd);
  expect(run.exitCode, run.output).toBe(0);
  expect(run.builds).toEqual(['stale', 'current']);
  expect(run.output).toContain('1 rules missing');
  expect(existsSync(join(cwd, '.next/cache/turbopack-stale'))).toBe(false);
});

test('a cold build that still ships a stale sheet fails the deployment', () => {
  const run = build(checkout(true), true);
  expect(run.exitCode, run.output).not.toBe(0);
  expect(run.builds).toEqual(['stale', 'stale']);
  expect(run.output).toContain('A cold build still ships another stylesheet.');
});
