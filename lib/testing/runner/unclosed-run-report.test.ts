import { expect, test } from 'bun:test';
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

test('a line names the program and its script or type, and leaves every other argument out', () => {
  expect(programName('/usr/bin/node /srv/app/node_modules/playwright/lib/process.js --token geheim')).toBe(
    'node process.js',
  );
  expect(programName('bun x playwright test --grep Kunde')).toBe('bun playwright');
  expect(programName('/opt/chrome --user=geheim --type=renderer --lang=de')).toBe('chrome --type=renderer');
  expect(programName('sh -c PASSWORD=geheim ./geheim.sh')).toBe('sh');
  expect(programName('bash -lc geheim.sh')).toBe('bash');
  expect(programName('node --eval geheim.js')).toBe('node');
  expect(programName('curl https://geheim@host/a?key=geheim.js')).toBe('curl');
  expect(programName('TOKEN=geheim')).toBe('(unnamed)');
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
