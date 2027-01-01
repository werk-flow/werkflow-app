import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { runSessionCommand } from '../local-stack/test-session';
import { programName, startedCommand, unclosedRunReport, type StartedCommand } from './unclosed-run-report';

test.each([
  ['/opt/chrome --type=renderer --user=geheim', 'chrome --type=renderer'],
  // The folder of a known script can name a customer too.
  ['/usr/bin/node /home/Kunde/scripts/run-playwright.ts', 'node run-playwright.ts'],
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
