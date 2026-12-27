import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { Duplex } from 'node:stream';

// A WebSocket endpoint that sends what Realtime sends. Playwright's `routeWebSocket` replaces the
// page's socket, so the browser reports no frame; the lab recorder reads the browser's own frames.

const HANDSHAKE_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** One unmasked text frame (RFC 6455): its length in one byte below 126, else in the two bytes after it. */
function textFrame(text: string): Buffer {
  const body = Buffer.from(text, 'utf8');
  if (body.length < 126) return Buffer.concat([Buffer.from([0x81, body.length]), body]);
  const header = Buffer.from([0x81, 126, 0, 0]);
  header.writeUInt16BE(body.length, 2);
  return Buffer.concat([header, body]);
}

export type LiveChannel = {
  url: string;
  /** Delivers a row change whose transaction committed `committedMsAgo` before. */
  change: (type: 'INSERT' | 'UPDATE', table: string, committedMsAgo: number) => void;
  /** Confirms the database listener. */
  confirm: () => void;
  close: () => void;
};

/** Every value a lab record must not keep starts with „geheim“, or is 4711. */
export async function startLiveChannelServer(): Promise<LiveChannel> {
  const sockets: Duplex[] = [];
  const server = createServer();
  server.on('upgrade', (request, socket) => {
    const accept = createHash('sha1')
      .update(`${request.headers['sec-websocket-key'] ?? ''}${HANDSHAKE_GUID}`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    sockets.push(socket);
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The live channel server has no port.');
  const send = (event: string, payload: unknown): void => {
    const frame = textFrame(JSON.stringify({ topic: 'realtime:geheim-thema', event, ref: null, payload }));
    for (const socket of sockets) socket.write(frame);
  };
  return {
    url: `ws://127.0.0.1:${address.port}/`,
    change: (type, table, committedMsAgo) =>
      send('postgres_changes', {
        ids: [4711],
        data: {
          schema: 'public',
          table,
          type,
          commit_timestamp: new Date(Date.now() - committedMsAgo).toISOString(),
          record: { id: 'geheim-id', title: 'geheimer Inhalt' },
          errors: null,
        },
      }),
    confirm: () =>
      send('system', {
        extension: 'postgres_changes',
        status: 'ok',
        message: 'geheime Meldung',
        channel: 'geheim',
      }),
    close: () => {
      sockets.forEach((socket) => socket.destroy());
      server.close();
    },
  };
}
