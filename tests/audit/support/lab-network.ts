import { createHash } from 'node:crypto';

import type { CDPSession } from '@playwright/test';
import { z } from 'zod';

import { JOIN_CATCH_UP, READ_CAUSE_HEADER } from '../../../lib/realtime/read-cause';
import {
  CLOCK_READ_SHAPE,
  clockReadBytes,
  duplicateReads,
  jsonRows,
  namesScriptFiles,
  payloadShape,
  scriptNameBytes,
} from '../../../lib/testing/lab-shapes';
import { classifyRouteRequest, rendersRoute } from '../../../lib/testing/route-render-count';

// The requests of a lab step (docs/technical/performance.md): what started,
// what rendered the route, and how many bytes each request shape carried on
// the wire and decoded. The browser's network events count the bytes as they
// arrive, so a streamed route render that the client stops reading still
// counts what the server sent. Bodies are measured and dropped; no body,
// header value or query value other than the background-read kind and the
// fixed read-cause value is kept. A GET's URL and JSON body are kept only as
// one digest, which finds a read that brought the same answer twice.
//
// It also hears what the live channel told the page. Only received frames are read, never a sent one:
// a join carries the user's token. Of a frame only the fields of the two schemas below are kept, so no
// row content, id, topic or message text.

type Tracked = {
  shape: string;
  startedAt: number;
  method: string;
  url: string;
  /** The digest of a GET's URL and JSON body together, once the body arrived. */
  readDigest: string | null;
  requestHeaders: Record<string, string>;
  finished: boolean;
  /** The request ended without a body: the app aborted a read it superseded, or the network failed. */
  failed: boolean;
  routeRender: boolean;
  encodedBytes: number;
  decodedBytes: number;
  /** The body of an answer that names script files, as it arrived. */
  text: Buffer[];
  json: boolean;
  rows: number | null;
  /** Why the row count of a JSON body is missing: the body could not be read or parsed. */
  rowsMissing: string | null;
};

/** The database listener's answer: the channel is confirmed, or the subscription failed. */
const listenerFrame = z.object({
  event: z.literal('system'),
  payload: z.object({ extension: z.literal('postgres_changes'), status: z.enum(['ok', 'error']) }),
});
const changeFrame = z.object({
  event: z.literal('postgres_changes'),
  payload: z.object({
    data: z.object({
      table: z.string(),
      type: z.enum(['INSERT', 'UPDATE', 'DELETE']),
      commit_timestamp: z.iso.datetime({ offset: true }),
    }),
  }),
});
const channelFrame = z.discriminatedUnion('event', [listenerFrame, changeFrame]);

type ChannelMessage = { at: number } & (
  | { said: 'confirmed' | 'error' }
  | { said: 'INSERT' | 'UPDATE' | 'DELETE'; table: string; committedAt: number }
);

/** What the channel said in a text frame; null for a heartbeat, a join reply or another socket's text. */
function channelMessage(text: string, at: number): ChannelMessage | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // best-effort: another socket's text is no channel message; every text frame of Realtime is JSON.
    return null;
  }
  const { data: frame } = channelFrame.safeParse(body);
  if (!frame) return null;
  if (frame.event === 'system') return { at, said: frame.payload.status === 'ok' ? 'confirmed' : 'error' };
  const { table, type, commit_timestamp } = frame.payload.data;
  return { at, said: type, table, committedAt: Date.parse(commit_timestamp) };
}

type LabNetworkRead = {
  requests: number;
  routeRenders: number;
  actionRoundTrips: number;
  backgroundReads: number;
  prefetches: number;
  payloads: {
    shape: string;
    requests: number;
    encodedBytes: number;
    decodedBytes: number | null;
    scriptNameBytes: number;
    rows: number | null;
  }[];
  routeRenderRequests: string[];
  /** Diagnosis: every request shape with its start, in milliseconds after the step began. */
  sequence: string[];
  /** Each JSON body whose row count is missing, with the cause; its shape records no rows. */
  missingRows: string[];
  /** Each shape the step read again with the same request and the same answer (`duplicateReads`). */
  duplicateReads: string[];
};

export type LabNetwork = {
  reset: () => void;
  inFlight: () => string[];
  /** Milliseconds since the last request started, received data or ended, or the last row change arrived. */
  quietForMs: () => number;
  /** Changes whenever a request starts, receives data or ends, or the channel delivers a row change. */
  activity: () => number;
  /** Whether the channel delivered a change of `table` that was committed at `since` or later. */
  changed: (table: string, since: number) => boolean;
  /** What the channel said since the reset, each with its milliseconds since then. */
  channel: () => string[];
  read: () => LabNetworkRead;
};

/** Encoded bytes are the budget of these; their decoded size says nothing more. */
const BINARY_SHAPES = new Set(['script', 'font', 'image']);

function lowerCaseHeaders(headers: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), String(value)]),
  );
}

/** The row count of a JSON body; a body that does not parse is a missing measurement, not zero rows. */
function rowsOf(text: string): { rows: number | null; missing: string | null } {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    return { rows: null, missing: `the JSON body did not parse: ${String(error)}` };
  }
  return { rows: jsonRows(body), missing: null };
}

/** The bytes of an answer that name script files; none when its body is missing here, so its full size is judged. */
function nameBytesOf(entry: Tracked): number {
  const body = Buffer.concat(entry.text);
  return body.length === entry.decodedBytes ? scriptNameBytes(body.toString('utf8')) : 0;
}

export async function trackLabNetwork(cdp: CDPSession, appOrigin: string): Promise<LabNetwork> {
  let tracked = new Map<string, Tracked>();
  let messages: ChannelMessage[] = [];
  let lastActivity = Date.now();
  let resetAt = lastActivity;
  let activity = 0;
  const touch = (): void => {
    activity += 1;
    lastActivity = Date.now();
  };
  const pending = new Set<Promise<void>>();
  const track = (work: Promise<void>): void => {
    const tracking: Promise<void> = work.finally(() => {
      touch();
      pending.delete(tracking);
    });
    pending.add(tracking);
  };

  // Next stops reading most page answers once it has what it needs, and the browser drops the body of a
  // stopped request. So the body is collected as it arrives, asked for when the request starts. An answer
  // that ended before the browser took the question is complete and can still be read whole.
  async function collectText(requestId: string, entry: Tracked): Promise<void> {
    try {
      const { bufferedData } = await cdp.send('Network.streamResourceContent', { requestId });
      entry.text.unshift(Buffer.from(bufferedData, 'base64'));
    } catch {
      // best-effort: the answer had already ended; the whole body is read instead.
      await cdp.send('Network.getResponseBody', { requestId }).then(
        ({ body, base64Encoded }) => entry.text.push(Buffer.from(body, base64Encoded ? 'base64' : 'utf8')),
        () => undefined,
      );
    }
  }

  cdp.on('Network.requestWillBeSent', (event) => {
    if (!/^https?:/.test(event.request.url) || tracked.has(event.requestId)) return;
    const requestHeaders = lowerCaseHeaders(event.request.headers);
    const shape = payloadShape({
      method: event.request.method,
      url: event.request.url,
      resourceType: (event.type ?? 'Other').toLowerCase(),
      headers: requestHeaders,
      appOrigin,
    });
    touch();
    const entry: Tracked = {
      shape,
      startedAt: lastActivity,
      method: event.request.method,
      url: event.request.url,
      readDigest: null,
      requestHeaders,
      finished: false,
      failed: false,
      // A route GET or a document renders the route on the server as soon as it starts.
      routeRender: shape.startsWith('route:') || shape.startsWith('document:'),
      encodedBytes: 0,
      decodedBytes: 0,
      text: [],
      json: false,
      rows: null,
      rowsMissing: null,
    };
    tracked.set(event.requestId, entry);
    if (namesScriptFiles(shape)) track(collectText(event.requestId, entry));
  });
  cdp.on('Network.responseReceived', (event) => {
    const entry = tracked.get(event.requestId);
    if (!entry) return;
    touch();
    const responseHeaders = lowerCaseHeaders(event.response.headers);
    entry.routeRender ||= rendersRoute(
      classifyRouteRequest({ method: entry.method, requestHeaders: entry.requestHeaders, responseHeaders }),
    );
    entry.json = (responseHeaders['content-type'] ?? '').includes('application/json');
  });
  cdp.on('Network.dataReceived', (event) => {
    const entry = tracked.get(event.requestId);
    if (!entry) return;
    touch();
    entry.decodedBytes += event.dataLength;
    entry.encodedBytes += event.encodedDataLength;
    if (event.data !== undefined) entry.text.push(Buffer.from(event.data, 'base64'));
  });
  cdp.on('Network.loadingFinished', (event) => {
    const entry = tracked.get(event.requestId);
    if (!entry) return;
    touch();
    entry.encodedBytes = Math.max(entry.encodedBytes, event.encodedDataLength);
    if (!entry.json) {
      entry.finished = true;
      return;
    }
    const body = cdp
      .send('Network.getResponseBody', { requestId: event.requestId })
      .then((response) => {
        const text = response.base64Encoded
          ? Buffer.from(response.body, 'base64').toString('utf8')
          : response.body;
        if (entry.method === 'GET')
          entry.readDigest = createHash('sha256').update(entry.url).update('\0').update(text).digest('hex');
        const read = rowsOf(text);
        entry.rows = read.rows;
        if (entry.shape === CLOCK_READ_SHAPE) entry.decodedBytes = clockReadBytes(text);
        entry.rowsMissing = read.missing;
      })
      .catch((error: unknown) => {
        entry.rowsMissing = `the body could not be read: ${String(error)}`;
      })
      .finally(() => {
        entry.finished = true;
      });
    track(body);
  });
  cdp.on('Network.loadingFailed', (event) => {
    const entry = tracked.get(event.requestId);
    if (!entry) return;
    touch();
    entry.failed = true;
    entry.finished = true;
  });
  cdp.on('Network.webSocketFrameReceived', (event) => {
    const message = channelMessage(event.response.payloadData, Date.now());
    if (!message) return;
    messages.push(message);
    // The reads that follow a change wait out the Realtime debounce, so the quiet time starts here.
    if ('table' in message) touch();
  });
  await cdp.send('Network.enable');

  return {
    reset: () => {
      tracked = new Map();
      messages = [];
      touch();
      resetAt = lastActivity;
    },
    inFlight: () => [...tracked.values()].filter((entry) => !entry.finished).map((entry) => entry.shape),
    quietForMs: () => (pending.size ? 0 : Date.now() - lastActivity),
    activity: () => activity,
    changed: (table, since) =>
      messages.some(
        (message) => 'table' in message && message.table === table && message.committedAt >= since,
      ),
    channel: () =>
      messages.map((message) =>
        'table' in message
          ? `${message.at - resetAt} ${message.table} ${message.said}, ${message.at - message.committedAt} ms after its commit`
          : `${message.at - resetAt} ${message.said}`,
      ),
    read: () => {
      const entries = [...tracked.values()];
      const payloads = new Map<string, LabNetworkRead['payloads'][number]>();
      for (const entry of entries) {
        const names = nameBytesOf(entry);
        const decoded = BINARY_SHAPES.has(entry.shape) ? null : entry.decodedBytes - names;
        const current = payloads.get(entry.shape);
        if (!current) {
          payloads.set(entry.shape, {
            shape: entry.shape,
            requests: 1,
            encodedBytes: entry.encodedBytes,
            decodedBytes: decoded,
            scriptNameBytes: names,
            rows: null,
          });
          continue;
        }
        current.requests += 1;
        current.encodedBytes += entry.encodedBytes;
        current.scriptNameBytes += names;
        current.decodedBytes =
          current.decodedBytes === null || decoded === null ? null : current.decodedBytes + decoded;
      }
      // A shape's rows are the largest body that arrived. An aborted request has no body, so it
      // neither sets nor clears them; a body that arrived without a row count still clears them.
      for (const [shape, payload] of payloads) {
        const arrivedRows = entries
          .filter((entry) => entry.shape === shape && !entry.failed)
          .map((entry) => entry.rows);
        payload.rows =
          arrivedRows.length > 0 && arrivedRows.every((rows): rows is number => rows !== null)
            ? Math.max(...arrivedRows)
            : null;
      }
      return {
        // A prefetch follows timing (a link entering view, a cache invalidation), so the
        // gated total counts the app's own requests and `prefetches` prints beside it.
        requests: entries.filter((entry) => !entry.shape.startsWith('prefetch:')).length,
        routeRenders: entries.filter((entry) => entry.routeRender).length,
        actionRoundTrips: entries.filter((entry) => entry.shape.startsWith('action:')).length,
        backgroundReads: entries.filter((entry) => entry.shape.startsWith('background:')).length,
        prefetches: entries.filter((entry) => entry.shape.startsWith('prefetch:')).length,
        payloads: [...payloads.values()].sort((left, right) => left.shape.localeCompare(right.shape)),
        routeRenderRequests: entries.filter((entry) => entry.routeRender).map((entry) => entry.shape),
        sequence: entries.map((entry) => `${entry.startedAt - resetAt} ${entry.shape}`),
        missingRows: entries
          .filter((entry) => entry.rowsMissing !== null)
          .map((entry) => `${entry.shape}: ${entry.rowsMissing}`),
        duplicateReads: duplicateReads(
          entries.flatMap((entry) =>
            entry.readDigest !== null && !entry.shape.startsWith('prefetch:')
              ? [
                  {
                    shape: entry.shape,
                    readDigest: entry.readDigest,
                    joinCatchUp: entry.requestHeaders[READ_CAUSE_HEADER] === JOIN_CATCH_UP,
                  },
                ]
              : [],
          ),
        ),
      };
    },
  };
}
