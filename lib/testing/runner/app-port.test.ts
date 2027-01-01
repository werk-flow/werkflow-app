import { expect, test } from 'bun:test';
import { createServer, type Server } from 'node:net';
import { assertAppPortFree } from './app-port';
import { errorCode } from './error-code';

function listen(host: string): Promise<Server> {
  return new Promise((resolveListen, reject) => {
    const server = createServer((socket) => socket.destroy());
    server.once('error', reject);
    server.listen({ host, port: 0 }, () => resolveListen(server));
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolveClose) => server.close(() => resolveClose()));
}

function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('The test server listens on a TCP port.');
  return address.port;
}

/** Whether this host can listen on `::`: a host without IPv6 refuses it. */
async function canListenOnIpv6(): Promise<boolean> {
  try {
    await close(await listen('::'));
    return true;
  } catch (error) {
    if (!['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(String(errorCode(error)))) throw error;
    return false;
  }
}
const LISTENABLE = await canListenOnIpv6();
// The check skips an address family the host lacks (app-port.ts), so its refusal case cannot run there.
if (!LISTENABLE)
  console.warn('[app-port.test] Skipped the refusal case on `::`: this host cannot listen there.');

test.skipIf(!LISTENABLE)('a build is refused while an application serves the port on ::', async () => {
  const server = await listen('::');
  const port = portOf(server);
  try {
    await expect(assertAppPortFree(port)).rejects.toThrow(`Refused: port ${port} is serving an application`);
  } finally {
    await close(server);
  }
  await expect(assertAppPortFree(port)).resolves.toBeUndefined();
});
