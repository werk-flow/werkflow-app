import { expect, test } from 'bun:test';
import { createServer } from 'node:net';
import { getAppListener, lsofField, ssProcessIds } from './app-listener';

test('names the process, working directory and start of a real listener, and null for a free port', async () => {
  const server = createServer();
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    const listener = getAppListener(port);
    expect(listener?.processId).toBe(process.pid);
    expect(listener?.workingDirectory).toBe(process.cwd());
    // `ps` names the start to the second, so it never passes this process's own start.
    expect(listener?.startedAt).toBeLessThanOrEqual(performance.timeOrigin);
    expect(listener?.command).toContain('bun');
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
  expect(getAppListener(port)).toBeNull();
  expect(() => getAppListener(0)).toThrow('Invalid listener port');
});
