import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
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

test.each([
  ['bun scripts/run-playwright.ts iteration audit --grep Kunde', 'bun run-playwright.ts'],
  ['/usr/bin/node /srv/app/node_modules/.bin/playwright test --grep Kunde', 'node playwright'],
  ['/opt/chrome --type=renderer --user=geheim', 'chrome --type=renderer'],
  ['/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'Google'],
  ['next-server (v16.5.3)', 'next-server'],
  ['docker logs -f kunde', 'docker'],
])('a line names a known program with its known script or type: %s', (commandLine, shown) => {
  expect(programName(commandLine)).toBe(shown);
});

test.each([
  // A process can set its own title.
  ['KundeProbe', '(other program)'],
  ['/opt/Kunde GmbH/helper', '(other program)'],
  ['/opt/kunde@example.com --type=renderer', '(other program) --type=renderer'],
  // A symlink in the repository has any name.
  ['node scripts/Kunde.ts', 'node'],
  ['scripts/Kunde.ts', '(other program)'],
  ['node --eval=setInterval(()=>{},1000) // /customers/Kunde.ts', 'node'],
  ['node -e run() // scripts/run-playwright.ts', 'node'],
  ['node --require /customers/Kunde.ts scripts/run-playwright.ts', 'node'],
  ['sh -c PASSWORD=geheim ./geheim.sh', 'sh'],
  ['chrome --type=kunde', 'chrome'],
  ['chrome --user=geheim --type=renderer', 'chrome'],
  ['curl https://geheim@host/a?key=geheim.js', '(other program)'],
  ['TOKEN=geheim', '(other program)'],
  ['', '(other program)'],
])('nothing else of a command line is printed: %s', (commandLine, shown) => {
  expect(programName(commandLine)).toBe(shown);
});

test('it names a process that outlived its launcher and holds the output open', async () => {
  // The helper speaks only after its launcher has ended, which closes its input. It then keeps writing, so it also ends
  // when this process is killed and nobody reads its output.
  const helper = `process.stdin.on('end', () => { console.log(process.pid); setInterval(() => process.stdout.write(' '), 500); }).resume();`;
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
  void settled.then((result) =>
    orphan.reject(new Error(`The command ended without a helper: ${String(result)}`)),
  );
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
  // A file opened after the output closed would take its number, so a subshell writes. The shell then waits on
  // its input, which closes with this process.
  const shell = spawn('sh', ['-c', 'exec 1>&-; (echo ready >&2); read -r line']);
  const ready = Promise.withResolvers<void>();
  shell.stderr.once('data', () => ready.resolve());
  shell.once('error', ready.reject);
  shell.once('exit', () => ready.reject(new Error('The shell ended before it was ready.')));
  try {
    await ready.promise;
    // Without /proc, on macOS, neither output can be read.
    expect(startedCommand(shell.pid ?? 0).outputs).toHaveLength(existsSync('/proc/self/fd') ? 1 : 0);
  } finally {
    shell.stdin.end();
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
