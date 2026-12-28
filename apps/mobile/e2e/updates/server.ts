import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { startStandIn, STAND_IN_PORT } from '../stand-in';
import { androidUpdate, multipartUpdate, UPDATE_HEADERS } from './protocol';
import { clockEvidence } from './taps';

const upstream = STAND_IN_PORT + 2;

// Preserve the stand-in's broken connections. Ending only the response sends an empty 200 in Bun.
function forward(req: IncomingMessage, res: ServerResponse) {
  const proxy = request(
    { hostname: '127.0.0.1', port: upstream, path: req.url, method: req.method, headers: req.headers },
    (reply) => {
      // A send that failed the proof is answered already. A second answer would end the run without its reason.
      if (res.headersSent) return reply.resume();
      res.writeHead(reply.statusCode ?? 500, reply.headers);
      reply.pipe(res);
    },
  );
  proxy.on('error', () => req.socket.destroy());
  req.pipe(proxy);
}

export async function updateServer(folder: string, runtime: string) {
  const { manifest, files } = androidUpdate(folder, runtime, new Date().toISOString());
  const standIn = await startStandIn(upstream);
  const clock = clockEvidence();
  let offer: 'initial' | 'update' | 'rollback' | 'done' = 'initial';
  let failure: unknown;
  function failed(error: unknown, response: ServerResponse) {
    failure ??= error;
    console.error(error);
    response.writeHead(500).end('proof-failed');
  }
  function answer(req: IncomingMessage, res: ServerResponse) {
    const path = req.url ?? '/';
    if (path === '/') {
      const { headers } = req;
      console.info('Expo check', headers['expo-runtime-version'], offer);
      if (
        headers['expo-runtime-version'] !== runtime ||
        headers['expo-platform'] !== 'android' ||
        headers['expo-protocol-version'] !== '1'
      )
        return res.writeHead(400).end();
      if (offer === 'initial' || offer === 'done') return res.writeHead(204, UPDATE_HEADERS).end();
      const part = multipartUpdate(
        offer === 'update' ? { manifest } : { rollbackAt: new Date().toISOString() },
      );
      return res.writeHead(200, part.headers).end(part.body);
    }
    const asset = files.get(path);
    if (asset) return res.writeHead(200, { 'content-type': asset.contentType }).end(asset.bytes);
    if (path === '/rollback' || path === '/done') {
      offer = path === '/rollback' ? 'rollback' : 'done';
      return res.writeHead(200).end();
    }

    if (path === '/stand-in/network?connected=true' && offer === 'done') clock.reconnect();
    if (path === '/proof' || path === FIELD_SYNC_OPERATIONS_PATH) {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        try {
          if (path === '/proof') {
            const receipt = clock.observe(JSON.parse(body));
            console.info(receipt, body);
            res.end(receipt);
          } else clock.receive(JSON.parse(body));
        } catch (error) {
          failed(error, res);
        }
      });
      if (path === '/proof') return;
    }
    forward(req, res);
  }
  const server = createServer(answer);
  server.listen(STAND_IN_PORT, '127.0.0.1');
  await once(server, 'listening');
  return {
    upgrade() {
      offer = 'update';
    },
    async verify() {
      if (failure) throw failure;
      const response = await fetch(`http://127.0.0.1:${upstream}/stand-in/time`);
      const { recorded } = z.object({ recorded: z.number() }).parse(await response.json());
      console.info('Recorded once in order', clock.verify(recorded));
    },
    close() {
      server.close();
      server.closeAllConnections();
      standIn.close();
    },
  };
}
