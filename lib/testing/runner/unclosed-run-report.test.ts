import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runSessionCommand } from '../local-stack/test-session';
import {
  createUnclosedRunWatch,
  programName,
  startedCommand,
  unclosedRunReport,
  type StartedCommand,
} from './unclosed-run-report';

test('the report is due once, at the second minute tick after every test has its result', () => {
  const isDue = createUnclosedRunWatch();
  const starting = { total: 0, passed: 0, failed: 0, skipped: 0 };
  const open = { total: 3, passed: 1, failed: 0, skipped: 1 };
  const done = { total: 3, passed: 1, failed: 1, skipped: 1 };
  expect([starting, starting, open, open, done, done, done, done].map(isDue)).toEqual([
    false,
    false,
    false,
    false,
    false,
    true,
    false,
    false,
  ]);
});

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('a line names the program with a script of this repository or its Chromium type', () => {
  expect(programName('/usr/bin/bun scripts/run-playwright.ts iteration audit --grep Kunde')).toBe(
    'bun run-playwright.ts',
  );
  expect(programName(`node ${repositoryRoot}/scripts/lint.ts --token geheim`)).toBe('node lint.ts');
  expect(programName(`node ${repositoryRoot}/node_modules/.bin/playwright test --grep Kunde`)).toBe(
    'node playwright',
  );
  expect(programName('/opt/chrome --type=renderer --user=geheim')).toBe('chrome --type=renderer');
  expect(programName('next-server (v16.5.3)')).toBe('next-server');
});

test.each([
  ['node --eval=setInterval(()=>{},1000) // /customers/Kunde.ts', 'node'],
  ['node --eval geheim.js', 'node'],
  [`node -e run() // ${repositoryRoot}/scripts/lint.ts`, 'node'],
  ['bun -e //scripts/lint.ts', 'bun'],
  ['sh -c PASSWORD=geheim ./geheim.sh', 'sh'],
  ['bash -lc geheim.sh', 'bash'],
  ['node --require /customers/Kunde.ts scripts/lint.ts', 'node'],
  ['node --require=/customers/Kunde.ts', 'node'],
  ['node /customers/Kunde.ts', 'node'],
  [`node ${repositoryRoot}/../Kunde.ts`, 'node'],
  [`node ${repositoryRoot}-kunde/scripts/lint.ts`, 'node'],
  ['node Kunde.ts', 'node'],
  ['bun x playwright test --grep Kunde', 'bun'],
  ['chrome --type=kunde', 'chrome'],
  ['chrome --user=geheim --type=renderer', 'chrome'],
  ['curl https://geheim@host/a?key=geheim.js', 'curl'],
  ['TOKEN=geheim scripts/lint.ts', '(unnamed) lint.ts'],
  ['', '(unnamed)'],
])('nothing else of a command line is printed: %s', (commandLine, shown) => {
  expect(programName(commandLine)).toBe(shown);
});

test('a script that exists outside the repository is not printed', () => {
  const folder = mkdtempSync(join(tmpdir(), 'werkflow-unclosed-run-'));
  try {
    const script = join(folder, 'Kunde.ts');
    writeFileSync(script, '');
    expect(programName(`node ${script}`)).toBe('node');
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('it names a process that outlived its launcher and holds the output open', async () => {
  // The helper speaks only after its launcher has ended, which closes its input.
  const helper = `process.stdin.on('end', () => console.log(process.pid)).resume(); setInterval(() => {}, 1000);`;
  const launcher = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(helper)}], {stdio:['pipe','inherit','ignore']}).once('spawn', () => process.exit(0));`;
  const controller = new AbortController();
  const orphan = Promise.withResolvers<string>();
  let started: StartedCommand | undefined;
  const settled = runSessionCommand([process.execPath, '-e', launcher], {
    signal: controller.signal,
    onStarted: (pid) => {
      started = startedCommand(pid);
    },
    onStdout: (chunk) => orphan.resolve(chunk.toString().trim()),
  }).catch((error: unknown) => error);
  try {
    const pid = await orphan.promise;
    if (!started) throw new Error('The command reported no start.');
    const report = unclosedRunReport(started);
    const line = report.split('\n').find((text) => text.trim().startsWith(`pid ${pid},`));
    expect(line).toContain(', bun');
    expect(report).toContain(`pid ${process.pid},`);
    expect(report).not.toContain('setInterval');
    // macOS has no /proc; there the report lists the process without this mark.
    if (existsSync('/proc/self/fd')) {
      expect(line).toEndWith('HOLDS THE OUTPUT OPEN');
      expect(report.match(/HOLDS/g)).toHaveLength(1);
    }
  } finally {
    controller.abort(new Error('The planted helper ends.'));
    await settled;
  }
});

test('without /proc it still lists the processes and says what it cannot know', () => {
  const report = unclosedRunReport({ pid: 20, outputs: [] }, [
    { pid: process.pid, parent: 1, group: 1, text: 'runner' },
    { pid: 20, parent: process.pid, group: 20, text: 'launcher' },
    { pid: 21, parent: 1, group: 20, text: 'orphan' },
    { pid: 22, parent: 1, group: 22, text: 'someone else' },
  ]);
  expect(report.split('\n').slice(1)).toEqual([
    '  runner',
    '    launcher',
    '  orphan',
    '  Without /proc, what holds the output open is unknown.',
  ]);
});

test('one closed output does not hide the other', async () => {
  const controller = new AbortController();
  const ready = Promise.withResolvers<number>();
  let pid = 0;
  // The shell stops itself, and only its subshell writes: whatever opens a file next would take the closed output's number.
  const settled = runSessionCommand(['sh', '-c', 'exec 1>&-; (echo ready >&2); kill -STOP $$'], {
    signal: controller.signal,
    onStarted: (started) => {
      pid = started;
    },
    onStderr: () => ready.resolve(pid),
  }).catch((error: unknown) => error);
  try {
    // Without /proc, on macOS, neither output can be read.
    expect(startedCommand(await ready.promise).outputs).toHaveLength(existsSync('/proc/self/fd') ? 1 : 0);
  } finally {
    controller.abort(new Error('The planted command ends.'));
    await settled;
  }
});

test('it looks at each process once, and at none without an output to look for', () => {
  const processes = [
    { pid: process.pid, parent: 1, group: 1, text: 'runner' },
    { pid: 20, parent: process.pid, group: 20, text: 'launcher' },
    { pid: 30, parent: 1, group: 30, text: 'orphan' },
  ];
  const looks: number[] = [];
  // The orphan closes the output right after the first look.
  const filesOf = (pid: number): string[] => {
    looks.push(pid);
    return pid === 30 && looks.filter((look) => look === 30).length === 1 ? ['socket:[1]'] : [];
  };
  expect(
    unclosedRunReport({ pid: 20, outputs: ['socket:[1]'] }, processes, filesOf)
      .split('\n')
      .slice(1),
  ).toEqual(['  runner', '    launcher', '  orphan, HOLDS THE OUTPUT OPEN']);
  expect(looks).toEqual([20, 30]);
  unclosedRunReport({ pid: 20, outputs: [] }, processes, filesOf);
  expect(looks).toEqual([20, 30]);
});
