import { expect, spyOn, test } from 'bun:test';
import { getEventListeners } from 'node:events';
import { groupGone, runSessionCommand, withTestSession } from './test-session';

function command(source: string): string[] {
  return [process.execPath, '-e', source];
}
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('cancellation terminates an owned descendant, not only its launcher', async () => {
  const controller = new AbortController();
  const kill = process.kill.bind(process);
  let deniedProbe = false;
  const killSpy = spyOn(process, 'kill').mockImplementation((pid, signal) => {
    if (pid < 0 && signal === 0 && !deniedProbe) {
      deniedProbe = true;
      throw Object.assign(new Error('Group is awaiting reaping'), { code: 'EPERM' });
    }
    return kill(pid, signal);
  });
  // The descendant prints its pid through the launcher's stdout once it runs.
  const descendant = `console.log(process.pid); setInterval(() => {}, 1000);`;
  const launcher = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], {stdio:['ignore','inherit','ignore']}); setInterval(() => {}, 1000);`;
  const started = Promise.withResolvers<number>();
  const pending = runSessionCommand(command(launcher), {
    signal: controller.signal,
    onStdout: (chunk) => started.resolve(Number(chunk.toString())),
  });
  const settled = pending.then(
    () => null,
    (error: unknown) => error,
  );
  try {
    const pid = await started.promise;
    expect(alive(pid)).toBe(true);
    controller.abort(new Error('Cancel tree'));
    expect(await settled).toMatchObject({ message: 'Cancel tree' });
    expect(deniedProbe).toBe(true);
    expect(alive(pid)).toBe(false);
  } finally {
    if (!controller.signal.aborted) controller.abort(new Error('Cancel tree'));
    await settled;
    killSpy.mockRestore();
  }
});

test('a launcher killed alone is named and ends what it started, also while that holds its output open', async () => {
  // The descendant ends by itself, so a session that waits for it fails the assertion instead of hanging.
  const descendant = `console.log(process.pid); setTimeout(() => console.log('finished'), 3000);`;
  const launcher = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], {stdio:['ignore','inherit','ignore']}).once('spawn', () => console.log('launcher ' + process.pid)); setInterval(() => {}, 1000);`;
  let output = '';
  let log = '';
  let killed = false;
  const code = await runSessionCommand(command(launcher), {
    signal: new AbortController().signal,
    onStdout: (chunk) => {
      output += chunk.toString();
      const pid = /launcher (\d+)\n/.exec(output)?.[1];
      if (killed || !pid || !/^\d+\n/m.test(output)) return;
      killed = true;
      process.kill(Number(pid), 'SIGKILL');
    },
    onStderr: (chunk) => {
      log += chunk.toString();
    },
  });
  expect(code).toBe(1);
  // The program only: the rest of a command line can hold a secret.
  expect(log).toBe('[werkflow-test] bun was ended by SIGKILL and reported no result.\n');
  expect(output).not.toContain('finished');
  expect(alive(Number(/^(\d+)\n/m.exec(output)?.[1]))).toBe(false);
});

test('a closed terminal (SIGHUP) cancels the session and stops its owned command', async () => {
  const started = Promise.withResolvers<void>();
  const pending = withTestSession((signal) =>
    runSessionCommand(command("console.log('started'); setInterval(() => {}, 1000);"), {
      signal,
      onStdout: () => started.resolve(),
    }),
  );
  await started.promise;
  process.emit('SIGHUP', 'SIGHUP');
  await expect(pending).rejects.toThrow('The test session was cancelled.');
});
