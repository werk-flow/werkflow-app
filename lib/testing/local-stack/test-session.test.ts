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

test('cancellation between commands prevents the next process from starting', async () => {
  const controller = new AbortController();
  let output = '';
  await expect(
    withTestSession(
      async (signal) => {
        expect(await runSessionCommand(command('process.exit(0)'), { signal, stdio: 'ignore' })).toBe(0);
        controller.abort(new Error('Stop between stages'));
        await runSessionCommand(command("console.log('should never run')"), {
          signal,
          onStdout: (chunk) => {
            output += chunk.toString();
          },
        });
      },
      { signal: controller.signal },
    ),
  ).rejects.toThrow('Stop between stages');
  expect(output).toBe('');
});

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

test('a launcher killed alone ends what it started, also while that holds its output open', async () => {
  // The descendant ends by itself, so a session that waits for it fails the assertion instead of hanging.
  const descendant = `console.log(process.pid); setTimeout(() => console.log('finished'), 3000);`;
  const launcher = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(descendant)}], {stdio:['ignore','inherit','ignore']}).once('spawn', () => console.log('launcher ' + process.pid)); setInterval(() => {}, 1000);`;
  let output = '';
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
  });
  expect(code).toBe(1);
  expect(output).not.toContain('finished');
  expect(alive(Number(/^(\d+)\n/m.exec(output)?.[1]))).toBe(false);
});

test('a command ended by a signal names it, a failed one does not', async () => {
  const run = async (source: string) => {
    let log = '';
    const code = await runSessionCommand(command(source), {
      signal: new AbortController().signal,
      onStderr: (chunk) => {
        log += chunk.toString();
      },
    });
    return { code, log };
  };
  const killed = await run("process.kill(process.pid, 'SIGKILL'); setInterval(() => {}, 1000);");
  expect(killed.code).toBe(1);
  expect(killed.log).toContain('was ended by SIGKILL and reported no result.');
  expect(await run('process.exit(1)')).toEqual({ code: 1, log: '' });
});

test('a session restores signal listeners, also when its operation fails', async () => {
  const listeners = process.listenerCount('SIGHUP');
  expect(await withTestSession(async () => 42)).toBe(42);
  await expect(
    withTestSession(async () => {
      throw new Error('Operation failed');
    }),
  ).rejects.toThrow('Operation failed');
  expect(process.listenerCount('SIGHUP')).toBe(listeners);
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

test('a start callback that throws leaves the command stoppable through its signal', async () => {
  const controller = new AbortController();
  let pid = 0;
  // The command looks for this process, so it also ends when this process is killed.
  const run = runSessionCommand(command(`setInterval(() => process.kill(${process.pid}, 0), 500);`), {
    signal: controller.signal,
    stdio: 'ignore',
    onStarted: (started) => {
      pid = started;
      throw new Error('Callback failed');
    },
  });
  try {
    await expect(run).rejects.toThrow('Callback failed');
    controller.abort();
    expect(await groupGone(pid)).toBe(true);
  } finally {
    if (alive(pid)) process.kill(-pid, 'SIGKILL');
  }
});

test('a command spawn error removes its abort listener', async () => {
  const controller = new AbortController();
  await expect(
    runSessionCommand(['werkflow-nonexistent-session-command'], {
      signal: controller.signal,
      stdio: 'ignore',
    }),
  ).rejects.toThrow();
  expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
});

test('command output is completely drained before returning', async () => {
  let output = '';
  const code = await runSessionCommand(command("process.stdout.write('x'.repeat(250000));"), {
    signal: new AbortController().signal,
    onStdout: (chunk) => {
      output += chunk.toString();
    },
  });
  expect(code, output.slice(0, 200)).toBe(0);
  expect(output.length).toBe(250000);
});
