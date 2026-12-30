// Rule test: the agents' Supabase MCP server starts only on staging, read-only, on the machine's
// agent token, which reaches the server only in its environment. Every value here is made up.
// check:changed scans scripts/mcp/supabase-dev.ts lib/security/staging-agent-key-file.ts lib/env-file.ts lib/supabase/json.ts
// check:changed scans lib/security/supabase-dev-mcp-evidence.ts lib/security/hex-sha256.ts
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { temporaryDirectory } from '../testing/temporary-directory';

import { hexSha256 } from './hex-sha256';
import { STAGING_AGENT_KEY_FILE } from './staging-agent-keys';
import { devMcpLaunch } from './supabase-dev-mcp';

const refs = { production: 'prodprodprodprodprod', dev: 'devdevdevdevdevdevde' };
const token = `sbp_${'0a'.repeat(20)}`;
const launch = (args: readonly string[], given: Partial<Parameters<typeof devMcpLaunch>[0]> = {}) =>
  devMcpLaunch({ args, refs, token, serverEntry: '/pinned/cli.js', env: { PATH: '/bin' }, ...given });

test('the server starts on staging in read-only mode, with the token only in its environment', () => {
  const started = launch([`--project-ref=${refs.dev}`]);
  if ('refusal' in started) throw new Error(started.refusal);
  expect(started.args).toEqual([
    '--no-env-file',
    '/pinned/cli.js',
    `--project-ref=${refs.dev}`,
    '--read-only',
  ]);
  expect(started.args.join(' ')).not.toContain(token);
  expect(started.env).toEqual({ PATH: '/bin', SUPABASE_ACCESS_TOKEN: token });
});

test('the server inherits only what it needs to run: no other credential, no setting that logs headers', () => {
  const started = launch([`--project-ref=${refs.dev}`], {
    env: {
      PATH: '/bin',
      HTTPS_PROXY: 'http://proxy.test:3128',
      SUPABASE_ACCESS_TOKEN: 'sbp_account_wide',
      SUPABASE_SECRET_KEY: 'sb_secret_made_up',
      BUN_CONFIG_VERBOSE_FETCH: 'curl',
      NODE_OPTIONS: '--require ./hook.js',
    },
  });
  if ('refusal' in started) throw new Error(started.refusal);
  expect(started.env).toEqual({
    PATH: '/bin',
    HTTPS_PROXY: 'http://proxy.test:3128',
    SUPABASE_ACCESS_TOKEN: token,
  });
  // Bun reads no .env file from the agent's working directory.
  expect(started.args[0]).toBe('--no-env-file');
});

test("PROD's ref, another ref, extra arguments or no ref refuse the start", () => {
  expect(launch([`--project-ref=${refs.production}`])).toEqual({
    refusal: 'Production ref refused. The agent MCP server only reaches staging.',
  });
  for (const args of [
    ['--project-ref=otherotherotherother'],
    [],
    [`--project-ref=${refs.dev}`, '--features=account'],
    [`--project-ref=${refs.dev}`, '--read-only=false'],
    ['--project-ref', refs.dev],
  ])
    expect('refusal' in launch(args), args.join(' ')).toBe(true);
});

test('without the refs from the environments doc or the agent token, nothing starts', () => {
  expect(launch([`--project-ref=${refs.dev}`], { refs: undefined })).toHaveProperty('refusal');
  const missing = launch([`--project-ref=${refs.dev}`], { token: undefined });
  expect(missing).toHaveProperty('refusal');
  expect(JSON.stringify(missing)).toContain('agent-access:check');
});

const wrapper = 'scripts/mcp/supabase-dev.ts';
const preload = resolve(import.meta.dir, '../testing/fixtures/mcp-setup.ts');

function evidence(cwd: string) {
  const folder = join(cwd, '.t3');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.startsWith('supabase-mcp.'))
    .sort()
    .reverse()
    .map((name) => {
      const file = join(folder, name);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const entry: unknown = JSON.parse(readFileSync(file, 'utf8'));
      return entry;
    });
}

function event(category: string, setup: string, elapsedMs = 0) {
  return {
    utc: '2026-01-03T10:00:00.000Z',
    revision: hexSha256(readFileSync(resolve(import.meta.dir, '../..', wrapper))),
    setup,
    elapsedMs,
    category,
  };
}

// A checkout without the environments doc reaches the project check only after imports and resolution.
test.each([
  ['checkout', 'The project refs cannot be read', [event('access-refusal', 'none')]],
  [
    'done',
    'The project refs cannot be read',
    [event('restart', 'done', 16_000), event('access-refusal', 'done')],
  ],
  ['failed', 'worktree setup failed', [event('setup-failure', 'failed', 16_000)]],
  ['stuck', 'worktree setup timed out', [event('setup-timeout', 'running', 25_000)]],
])('the wrapper respects worktree setup before loading packages (%s)', (scenario, reason, events) => {
  const cwd = temporaryDirectory('mcp-setup-');
  mkdirSync(join(cwd, 'scripts/mcp'), { recursive: true });
  copyFileSync(resolve(import.meta.dir, '../..', wrapper), join(cwd, wrapper));
  for (const name of ['lib', 'packages', ...(scenario === 'checkout' ? ['node_modules'] : [])])
    symlinkSync(resolve(import.meta.dir, '../..', name), join(cwd, name), 'dir');
  const result = Bun.spawnSync({
    cmd: [process.execPath, '--no-install', '--preload', preload, wrapper, scenario],
    cwd,
    env: { HOME: cwd },
  });
  expect(result.stdout.toString()).toBe('');
  expect(result.stderr.toString()).toContain(`[supabase] Refused: ${reason}`);
  expect(result.exitCode, result.stderr.toString()).toBe(1);
  expect(evidence(cwd)).toEqual(events);
});

const serverName = '@supabase/mcp-server-supabase';
const pin = '1.2.3';
const staging = `--project-ref=${refs.dev}`;

function queuedWorktree(scenario = 'queued') {
  const home = temporaryDirectory('mcp-queued-');
  const main = join(home, 'main checkout');
  const cwd = join(home, 'linked');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Made Up', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: main,
      env: { NODE_ENV: 'test', HOME: home, PATH: process.env.PATH },
      stdio: 'ignore',
    });
  mkdirSync(main);
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'fixture');
  git('worktree', 'add', '-q', '--detach', cwd);

  // Copy the launcher sources. A symlink back to this test's lib would expose installed dependencies.
  for (const file of [
    wrapper,
    'lib/env-file.ts',
    'lib/supabase/json.ts',
    'lib/security/supabase-dev-mcp.ts',
    'lib/security/supabase-dev-mcp-evidence.ts',
    'lib/security/hex-sha256.ts',
    'lib/security/staging-agent-key-file.ts',
  ]) {
    const source = resolve(import.meta.dir, '../..', file);
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    if (existsSync(source)) copyFileSync(source, join(cwd, file));
  }
  const doc = join(cwd, 'docs/technical/environments.md');
  mkdirSync(dirname(doc), { recursive: true });
  writeFileSync(doc, `| Supabase project | \`${refs.production}\` | \`${refs.dev}\` |\n`);
  writeFileSync(join(cwd, '.env.local'), 'MCP_DECOY=forbidden');
  const key = join(home, STAGING_AGENT_KEY_FILE);
  mkdirSync(dirname(key), { recursive: true });
  writeFileSync(key, `SUPABASE_DEV_ACCESS_TOKEN=${token}\n`);
  const manifest = JSON.stringify({ devDependencies: { [serverName]: pin } });
  for (const root of [main, cwd]) writeFileSync(join(root, 'package.json'), manifest);
  const pkg = join(main, 'node_modules', serverName);
  mkdirSync(join(pkg, 'dist'), { recursive: true });
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: serverName, version: pin }));
  const cli = join(pkg, 'dist/cli.js');
  writeFileSync(
    cli,
    `
    if (process.env.SUPABASE_ACCESS_TOKEN !== '${token}' || process.env.SUPABASE_SECRET_KEY ||
        process.env.MCP_SETUP || process.env.MCP_DECOY || process.env.GIT_DIR) process.exit(2);
    process.stdout.write(JSON.stringify(process.argv.slice(2)));
  `,
  );
  const run = (...args: string[]) =>
    Bun.spawnSync({
      cmd: [process.execPath, '--no-install', '--preload', preload, wrapper, ...args],
      cwd,
      env: {
        HOME: home,
        PATH: process.env.PATH,
        MCP_SETUP: scenario,
        SUPABASE_ACCESS_TOKEN: 'sbp_wrong',
        SUPABASE_SECRET_KEY: 'forbidden',
        GIT_DIR: home,
        T3CODE_PROJECT_ROOT: home,
      },
    });
  const refused = (reason: string, ...args: string[]) => {
    const result = run(...args);
    expect(result.exitCode, result.stderr.toString()).toBe(1);
    expect(result.stdout.toString()).toBe('');
    expect(result.stderr.toString()).toContain(`[supabase] Refused: ${reason}`);
    expect(result.stderr.toString()).not.toContain(token);
  };
  return { home, cwd, main, pkg, cli, doc, key, run, refused };
}

test('the staging launcher starts read-only during a 185-second setup queue without worktree dependencies', () => {
  const { cwd, run } = queuedWorktree();
  const result = run(staging);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  expect(result.stdout.toString()).toBe(JSON.stringify([staging, '--read-only']));
  expect(result.stderr.toString()).toBe('');
  expect(existsSync(join(cwd, '.t3/setup-done'))).toBe(false);
  expect(existsSync(join(cwd, 'node_modules'))).toBe(false);
  expect(evidence(cwd)).toEqual([event('spawned', 'running'), event('child-exit', 'running')]);
});

test('a spawn error records only its category and startup metadata', () => {
  const { cwd, refused } = queuedWorktree('spawn-error');
  refused('the server could not start.', staging);
  expect(evidence(cwd)).toEqual([event('spawn-failure', 'running')]);
});

test('only recent startup events survive, without arguments, keys, paths or child output', () => {
  const { cwd, run, refused, cli } = queuedWorktree();
  for (let i = 0; i < 9; i++) refused('Start it as', staging, '--private=decoy');
  writeFileSync(cli, "process.stderr.write('private error'); process.exit(42)");
  const result = run(staging);
  expect(result.exitCode, result.stderr.toString()).toBe(42);
  expect(result.stderr.toString()).toBe('private error');
  expect(evidence(cwd)).toEqual([
    ...Array.from({ length: 6 }, () => event('access-refusal', 'running')),
    event('spawned', 'running'),
    event('child-exit', 'running'),
  ]);
});

test.each(['folder', 'file', 'write-error'])(
  'unsafe evidence storage leaves launch and refusal unchanged (%s)',
  (kind) => {
    const { cwd, home, run, refused } = queuedWorktree(kind);
    const folder = join(cwd, '.t3');
    const outside = join(home, 'outside');
    mkdirSync(outside);
    if (kind === 'folder') symlinkSync(outside, folder, 'dir');
    else mkdirSync(folder, { mode: 0o700 });
    writeFileSync(join(folder, 'setup-running'), '');
    const target = join(outside, 'untouched');
    writeFileSync(target, 'private');
    if (kind === 'file') {
      symlinkSync(target, join(folder, 'supabase-mcp.0.json'));
      writeFileSync(join(folder, 'supabase-mcp.1.json'), 'older event', { mode: 0o600 });
    }
    const before = readdirSync(folder).sort();
    refused('Production ref refused', `--project-ref=${refs.production}`);
    const result = run(staging);
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    expect(result.stdout.toString()).toBe(JSON.stringify([staging, '--read-only']));
    expect(result.stderr.toString()).toBe('');
    expect(readFileSync(target, 'utf8')).toBe('private');
    expect(readdirSync(folder).sort()).toEqual(before);
  },
);

test('Git gets only the remaining setup budget and a late success cannot start the server', async () => {
  const { cwd, refused } = queuedWorktree('late-git');
  refused('worktree setup timed out', staging);
  const budget = await Bun.file(join(cwd, '.t3/git-budget')).text();
  expect(budget).toBe(JSON.stringify([23_750, 'SIGKILL']));
});

test('a partial install can borrow the verified server while the local CLI is absent', () => {
  const { cwd, run, refused } = queuedWorktree();
  const modules = join(cwd, 'node_modules');
  mkdirSync(modules);
  const result = run(staging);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  expect(result.stdout.toString()).toBe(JSON.stringify([staging, '--read-only']));
  const dist = join(modules, serverName, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'cli.js'), "process.stdout.write('unfinished')");
  refused('worktree setup timed out', staging);
});

test('a queued launch still requires the requesting refs, exact arguments and a valid key file', () => {
  const { refused, key, doc, cwd } = queuedWorktree();
  refused('Production ref refused', `--project-ref=${refs.production}`);
  refused('Expected the staging ref', '--project-ref=otherotherotherother');
  refused('Start it as', staging, '--read-only=false');
  writeFileSync(key, 'SUPABASE_DEV_ACCESS_TOKEN=sbp_short');
  refused('SUPABASE_DEV_ACCESS_TOKEN is missing', staging);
  writeFileSync(doc, '');
  refused('The project refs cannot be read', staging);
  writeFileSync(join(cwd, '.t3/setup-failed'), '');
  refused('worktree setup failed', staging);
});

test('a queued launcher waits for local setup when the main install or Git link is unproven', () => {
  const { run, refused, main, cwd, pkg, cli, home } = queuedWorktree();
  const wait = () => refused('worktree setup timed out', staging);
  const manifest = join(pkg, 'package.json');
  writeFileSync(manifest, JSON.stringify({ name: serverName, version: '1.2.4' }));
  wait();
  writeFileSync(manifest, JSON.stringify({ name: 'another-package', version: pin }));
  wait();
  writeFileSync(manifest, JSON.stringify({ name: serverName, version: pin }));
  const localManifest = join(cwd, 'package.json');
  const mainManifest = join(main, 'package.json');
  writeFileSync(localManifest, JSON.stringify({ devDependencies: { [serverName]: '1.2.4' } }));
  wait();
  copyFileSync(mainManifest, localManifest);
  writeFileSync(mainManifest, JSON.stringify({ devDependencies: { [serverName]: '1.2.4' } }));
  wait();
  copyFileSync(localManifest, mainManifest);
  const outside = join(home, 'outside.js');
  renameSync(cli, outside);
  wait();
  symlinkSync(outside, cli);
  wait();
  renameSync(outside, cli);
  const result = run(staging);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  writeFileSync(join(main, '.git/worktrees/linked/gitdir'), join(home, 'elsewhere/.git'));
  wait();
});

test('a linked checkout outside setup runs its own CLI and refuses an unavailable entry', () => {
  const { cwd, home, run, refused } = queuedWorktree('checkout');
  // Keep the installed guard dependencies available independently of the fixture's server.
  renameSync(join(cwd, 'lib'), join(cwd, 'queued-lib'));
  symlinkSync(resolve(import.meta.dir, '..'), join(cwd, 'lib'), 'dir');
  const install = (root: string, source: string) => {
    const folder = join(root, 'node_modules', serverName);
    mkdirSync(join(folder, 'dist'), { recursive: true });
    const manifest = join(folder, 'package.json');
    writeFileSync(manifest, JSON.stringify({ name: serverName, version: pin, exports: './dist/cli.js' }));
    writeFileSync(join(folder, 'dist/cli.js'), source);
    return manifest;
  };
  install(home, 'process.exit(42)');
  const local = install(cwd, "process.stdout.write('local')");
  const result = run(staging);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  expect(result.stdout.toString()).toBe('local');

  // Block package resolution here even if a parent of the temporary directory has an install.
  writeFileSync(local, JSON.stringify({ name: serverName, version: pin, exports: {} }));
  refused('the pinned server is not installed', staging);
  expect(evidence(cwd)).toEqual([
    event('spawned', 'none'),
    event('child-exit', 'none'),
    event('missing-dependencies', 'none'),
  ]);
});
