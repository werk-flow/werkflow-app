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

export async function startLiveChannelServer(): Promise<{
  url: string;
  send: (message: unknown) => void;
  close: () => void;
}> {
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
  return {
    url: `ws://127.0.0.1:${address.port}/`,
    send: (message) => sockets.forEach((socket) => socket.write(textFrame(JSON.stringify(message)))),
    close: () => {
      sockets.forEach((socket) => socket.destroy());
      server.close();
    },
  };
}
