// check:changed scans scripts/setup-worktree.ts scripts/install-with-room.ts scripts/room.ts scripts/heavy.ts scripts/build.ts scripts/check-stylesheet.ts
import { afterEach, expect, test } from 'bun:test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { endAll, processes } from '../fixtures/heavy-slot-processes';
import { temporaryDirectory } from '../temporary-directory';
import { hasFlock } from './heavy-slot';
import { HEAVY_SLOT_VARIABLE } from './unit-run-weight';

const root = resolve(import.meta.dir, '../../..');
const GIB = 1024 ** 3;
afterEach(endAll);

// Run the real entry points in a tiny checkout. The install has no network dependencies.
// Only the watch and home free bytes are synthetic. No real stack or build is started.
function workstation(free: number, threshold = '12 * GB', memory = 24 * GIB) {
  const cwd = temporaryDirectory('disk-room-');
  const watch = join(cwd, 'watch.py');
  const preload = join(cwd, 'disk.js');
  const answer = { available: memory, floor: 2 * GIB, blocked: null, alerted: false, watching: true };
  writeFileSync(
    watch,
    `GB = 1024 ** 3
DISK_MAC = ${threshold}
DISK_LINUX = ${threshold}
CLEAR_LOAD_PER_CORE = 1000000
print('${JSON.stringify(answer)}')
`,
  );
  writeFileSync(preload, `require('node:fs').statfsSync = () => ({bavail: ${free}, bsize: 1});`);
  mkdirSync(join(cwd, 'scripts'));
  symlinkSync(join(root, 'lib'), join(cwd, 'lib'));
  for (const script of ['setup-worktree', 'room', 'heavy', 'build', 'check-stylesheet']) {
    const file = join('scripts', script + '.ts');
    copyFileSync(join(root, file), join(cwd, file));
  }
  const install = join(root, 'scripts/install-with-room.ts');
  if (existsSync(install)) copyFileSync(install, join(cwd, 'scripts/install-with-room.ts'));
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({
      name: 'werkflow-app',
      scripts: {
        postinstall: 'echo installed > installed',
        room: `bun --preload ${preload} scripts/room.ts`,
      },
    }),
  );
  const env = {
    ...process.env,
    CI: '',
    TMPDIR: cwd,
    WERKFLOW_TEST_LOCK_TOKEN: '',
    [HEAVY_SLOT_VARIABLE]: '',
    WERKFLOW_SESSION_PROCESS_GROUP: '',
    WERKFLOW_HEAVY_SLOT_DIR: join(cwd, 'slots'),
    WERKFLOW_LOAD_WATCH: watch,
    T3CODE_PROJECT_ROOT: join(cwd, 'parent'),
    BUN_INSTALL_CACHE_DIR: join(cwd, 'empty-cache'),
  };
  function launch(script: string, ...args: string[]) {
    expect(existsSync(join(cwd, 'scripts', script + '.ts')), script).toBe(true);
    const child = spawn(process.execPath, ['--preload', preload, 'scripts/' + script + '.ts', ...args], {
      cwd,
      env,
    });
    processes.push(child);
    return child;
  }
  const display = () => spawnSync(process.execPath, ['run', 'room'], { cwd, env, encoding: 'utf8' });
  const build = () => launch('heavy', '--', 'sh', '-c', 'echo built > built; echo built');
  return { cwd, env, launch, display, build };
}

function until(child: ChildProcess, pattern: RegExp): Promise<string> {
  return new Promise((done) => {
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream?.on('data', (chunk: Buffer) => {
        output += chunk.toString();
        if (pattern.test(output)) done(output);
      });
    child.once('close', () => done(output));
  });
}

async function cancel(child: ChildProcess) {
  const stopped = new Promise((done) => child.once('close', done));
  child.kill('SIGTERM');
  await stopped;
}

test('room displays a near-floor refusal and the scratch install chain is stopped by the agent hook', () => {
  const { cwd, env, display } = workstation(12 * GIB + 32 * 1024 ** 2);
  const result = display();
  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/setup +refused .*disk/);
  expect(result.stdout).toMatch(/device +admitted/);
  const command = 'bun run room | head && bun install --frozen-lockfile';
  const hook = spawnSync(process.execPath, [join(root, '.claude/hooks/refuse-heavy-commands.ts')], {
    cwd,
    env,
    encoding: 'utf8',
    input: JSON.stringify({ tool_name: 'Bash', cwd, tool_input: { command } }),
  });
  expect(hook.status).toBe(2);
  expect(hook.stderr).toContain('bun scripts/install-with-room.ts');
});

test.each(['None', '0 * GB', '12 * 1000'])(
  'a monitored machine cannot silently lose its disk floor (%s)',
  (threshold) => {
    const { display } = workstation(100 * GIB, threshold);
    expect(display().stdout).toMatch(/setup +refused .*disk/);
  },
);

if (hasFlock()) {
  test.each(['setup-worktree', 'install-with-room', 'room'])(
    '%s waits for the full cold install before writing',
    async (script) => {
      const { cwd, launch } = workstation(Math.floor(15.83 * GIB));
      const child = launch(script, ...(script === 'room' ? ['--wait', 'setup'] : []));
      expect(await until(child, /waits:|admitted:|bun install/)).toMatch(/waits: .*disk/);
      await cancel(child);
      expect(existsSync(join(cwd, 'node_modules'))).toBe(false);
      if (script === 'setup-worktree')
        expect(readFileSync(join(cwd, '.t3/setup-failed'), 'utf8')).toContain('Cancelled');
    },
  );

  test('the only heavy command waits before a write even when it could run without measured memory', async () => {
    const { cwd, build } = workstation(14 * GIB - 1, undefined, GIB);
    const child = build();
    expect(await until(child, /waits:|built/)).toMatch(/waits: .*disk/);
    await cancel(child);
    expect(existsSync(join(cwd, 'built'))).toBe(false);
  });

  test('a scratch install holds space through postinstall and a real build waits before removing its receipt', async () => {
    const { cwd, launch, build } = workstation(16 * GIB);
    const receipt = join(cwd, '.next', 'werkflow-build-receipt.json');
    mkdirSync(join(cwd, '.next'));
    writeFileSync(receipt, 'previous build');
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ name: 'werkflow-app', scripts: { postinstall: 'bun hold.ts' } }),
    );
    writeFileSync(
      join(cwd, 'hold.ts'),
      `console.log('install running'); Bun.serve({port:0,fetch:()=>new Response()});`,
    );
    const setup = launch('install-with-room');
    expect(await until(setup, /install running|waits:/)).toContain('install running');
    const blocked = launch('build');
    expect(await until(blocked, /waits:/)).toMatch(/waits: .*disk.*4 reserved/);
    await cancel(blocked);
    expect(readFileSync(receipt, 'utf8')).toBe('previous build');
    const second = launch('setup-worktree');
    expect(await until(second, /waits:/)).toContain('one setup turn');
    await cancel(second);
    await cancel(setup);
    expect(await until(build(), /waits:/)).toBe('built\n');
    expect(existsSync(join(cwd, 'built'))).toBe(true);
  });

  test('a live build and a scratch install cannot spend the same bytes, and cancellation frees the build reservation', async () => {
    const { cwd, launch, display } = workstation(16 * GIB);
    const build = launch('heavy', '--', 'sh', '-c', 'echo building; exec cat');
    expect(await until(build, /building/)).toStartWith('building');
    expect(display().stdout).toMatch(/setup +refused .*disk/);
    const install = launch('install-with-room');
    expect(await until(install, /waits:|bun install/)).toMatch(/waits: .*disk/);
    await cancel(install);
    expect(existsSync(join(cwd, 'node_modules'))).toBe(false);
    await cancel(build);
    expect(await until(launch('install-with-room'), /waits:/)).toContain('bun install');
    expect(existsSync(join(cwd, 'installed'))).toBe(true);
  });
}
