import { createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

import { z } from '../../zod';

import { type BoatBudget, BoatBudgetRefusal, DEFAULT_MACHINE_LIMIT } from './boat-budget';

// A small client for the parts of Boat's REST API (https://docs.boat.dev/api/v1) that a
// verification run uses. It talks HTTPS with the key in memory, so the key never lands in a
// second file, a process argument or an environment variable, and it needs no SSH: files move
// through signed upload and download URLs (actions file.write and file.read), commands run
// detached (exec). The key's actions are the contract in docs/technical/boat-verification.md.
// Every machine start passes the Boat budget first (boat-budget.ts): a client cannot start one
// without it, and boat-api.test.ts fails on a start method that skips it.

const API = 'https://boat.dev/api/v1';

/** A refusal or failure Boat answered, with its stable code. */
export class BoatError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds = 0,
  ) {
    super(message);
    this.name = 'BoatError';
  }
}

const refusal = z.object({
  code: z.string().optional(),
  retryAfterSeconds: z.number().nonnegative().optional(),
});
const errorSchema = refusal.extend({ error: refusal.optional() });
const limitsSchema = z.object({
  nextStartDollars: z.number().nonnegative().nullable(),
  startWindowFull: z.object({ freesAt: z.string().nullish() }).nullish(),
});

const sandboxSchema = z.object({
  id: z.string(),
  state: z.string(),
  access: z.enum(['owner', 'use', 'view']).optional(),
  labels: z.record(z.string(), z.string()).optional(),
});
const createdSchema = z.object({ sandbox: sandboxSchema });
const sandboxInfoSchema = z.object({ sandbox: sandboxSchema });
const sandboxListSchema = z.object({
  sandboxes: z.array(sandboxSchema),
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }).optional(),
});
const fileUrlSchema = z.object({ url: z.string() });
const startedSchema = z.object({ processId: z.number().int() });
const statusSchema = z.object({
  status: z.enum(['running', 'exited', 'lost']),
  running: z.boolean(),
  exitCode: z.number().int().nullable(),
  oomKilled: z.boolean().optional(),
  stdout: z.string(),
  stderr: z.string(),
  stdoutNextOffset: z.number().int().optional(),
  stderrNextOffset: z.number().int().optional(),
  more: z.boolean().optional(),
});
const usageSchema = z.object({ seconds: z.number(), dollars: z.number(), sandboxType: z.string() });
const deletionSchema = z.object({ operation: z.object({ id: z.string(), status: z.string() }) });
const savedSnapshotSchema = z.object({ snapshot: z.object({ status: z.string().optional() }).passthrough() });

type CommandStatus = z.infer<typeof statusSchema>;
type Sandbox = z.infer<typeof sandboxSchema>;
export type BoatUsage = z.infer<typeof usageSchema>;

export type BoatClient = ReturnType<typeof boatClient>;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The JSON a response carries, or {} when it carries none. */
async function responseJson(response: Response, method: string): Promise<unknown> {
  // A refused read counts by its status, even when the connection drops inside its body. A write that
  // loses its answer keeps failing as a lost one, which its callers repeat with the same key.
  const text = await response.text().catch((error: unknown) => {
    if (response.ok || method !== 'GET') throw error;
    return '';
  });
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    // -- HTTP refusals still throw; endpoints that require response data validate it with their schema.
    return {};
  }
}

/** One signed API call; a refusal throws a BoatError with Boat's status and code, never the key. */
async function request<T>(
  signed: { key: string; fetchImpl: Fetch },
  call: {
    method: string;
    path: string;
    schema: z.ZodType<T>;
    body?: unknown;
    headers?: Record<string, string>;
    /** Ends the call early, as a transfer attempt's deadline or the user's interruption does. */
    signal?: AbortSignal | undefined;
  },
): Promise<T> {
  const { method, path, body } = call;
  const response = await signed.fetchImpl(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${signed.key}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...call.headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: call.signal
      ? AbortSignal.any([call.signal, AbortSignal.timeout(60_000)])
      : AbortSignal.timeout(60_000),
  });
  const json = await responseJson(response, method);
  if (response.ok) return call.schema.parse(json);
  const parsed = errorSchema.safeParse(json);
  const code = parsed.success ? (parsed.data.error?.code ?? parsed.data.code ?? 'unknown') : 'unknown';
  // Only Boat's status and a code of its known shape reach a message: a provider body is never logged.
  const safeCode = /^[a-z0-9_]{1,64}$/.test(code) ? code : 'unknown';
  const retryAfter = Math.max(
    Number(response.headers.get('retry-after')) || 0,
    parsed.data?.retryAfterSeconds ?? 0,
    parsed.data?.error?.retryAfterSeconds ?? 0,
  );
  throw new BoatError(
    response.status,
    safeCode,
    `${method} ${path}: ${response.status} ${safeCode}`,
    retryAfter,
  );
}

/** A fresh signed URL for one file transfer; `signal` ends the request, as it ends the transfer. */
async function signedUrl(
  signed: { key: string; fetchImpl: Fetch },
  endpoint: string,
  path: string,
  signal: AbortSignal,
): Promise<string> {
  const { url } = await request(signed, {
    method: 'POST',
    path: endpoint,
    schema: fileUrlSchema,
    body: { path },
    signal,
  });
  return url;
}

/**
 * The organization whose wallet the budget governs (docs/technical/boat-budget.md). Every create
 * names it, as the counter's limits read does, so neither falls to the account's active wallet.
 */
const BOAT_ORG = 'WerkFlow';

/** The budget's line when Boat may start a machine; else it throws BoatBudgetRefusal. */
function checkBoatBudget(budget: BoatBudget) {
  const { within, line, machineLimit = DEFAULT_MACHINE_LIMIT } = budget();
  if (!within) throw new BoatBudgetRefusal(line);
  return { line, machineLimit };
}

/**
 * Asks `budget` once per idempotency key, before the key's first request: a retry with the same key
 * is the same start, which Boat answers with the machine it already accepted, so it learns that
 * machine's id even once the budget closed. A new key is a new start and asks again.
 */
function machineCreator(signed: { key: string; fetchImpl: Fetch }, budget: BoatBudget) {
  const allowed = new Set<string>();
  return async (
    input: Record<string, unknown>,
    idempotencyKey: string,
    deadline?: StartDeadline,
  ): Promise<string> => {
    if (!allowed.has(idempotencyKey)) {
      const { machineLimit } = checkBoatBudget(budget);
      if (deadline && deadline.live >= machineLimit)
        throw new MachineLimitChanged('Boat machine limit changed.');
      allowed.add(idempotencyKey);
    }
    deadline?.check();
    const created = await request(signed, {
      method: 'POST',
      path: '/sandboxes',
      schema: createdSchema,
      body: { ...input, org: BOAT_ORG },
      headers: { 'idempotency-key': idempotencyKey },
      signal: deadline?.signal,
    });
    return created.sandbox.id;
  };
}

/** Abort blocked calls and check the clock again after synchronous work such as fetching the budget. */
export type StartDeadline = { signal: AbortSignal; check: () => void; live: number };

/** A lease refresh at the final budget gate can send the queue back to its capacity check. */
export class MachineLimitChanged extends BoatBudgetRefusal {}

/** Each file gets ten minutes unless a transfer supplies its own size-based deadline. */
export function fileDeadline(session?: AbortSignal): AbortSignal {
  const deadline = AbortSignal.timeout(600_000);
  return session ? AbortSignal.any([session, deadline]) : deadline;
}

/** A download may take long, but one that brings no byte for this long gives way to a fresh request. */
const DOWNLOAD_STALL_MS = 60_000;

/** The chunks of `body`, with a call of `arrived` for each. */
async function* arriving(body: ReadableStream<Uint8Array>, arrived: () => void) {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      arrived();
      yield value;
    }
  } finally {
    await reader.cancel().finally(() => reader.releaseLock());
  }
}

/**
 * Writes the body of `url` to `file` as it arrives and answers its size: an archive can hold several
 * GB, more than fits in memory. `signal` ends the read, as do DOWNLOAD_STALL_MS without a byte and a
 * body of another size than announced. `path` names the machine's file in a failure.
 */
async function streamToFile(
  fetchImpl: Fetch,
  { url, path, file }: { url: string; path: string; file: string },
  signal: AbortSignal,
): Promise<number> {
  const ended = new AbortController();
  const timer = setTimeout(
    () => ended.abort(new Error(`no data for ${DOWNLOAD_STALL_MS / 1000} s`)),
    DOWNLOAD_STALL_MS,
  );
  try {
    const live = AbortSignal.any([signal, ended.signal]);
    const response = await fetchImpl(url, { signal: live });
    if (!response.ok || !response.body)
      throw new BoatError(response.status, 'download_failed', `download of ${path}: ${response.status}`);
    const target = createWriteStream(file);
    // A read that is waiting for data keeps the pipeline open, so a failed write ends the request itself.
    target.once('error', (error) => ended.abort(error));
    await pipeline(
      arriving(response.body, () => timer.refresh()),
      target,
      { signal: live },
    );
    const { size } = await stat(file);
    const announced = response.headers.get('content-length');
    if (announced !== null && size !== Number(announced))
      throw new Error(`download of ${path}: ${size} of ${announced} bytes arrived`);
    return size;
  } catch (error) {
    // The pipeline reports any abort as its own error, without the reason.
    throw ended.signal.aborted ? ended.signal.reason : error;
  } finally {
    clearTimeout(timer);
    // Lets go of a body nobody read, as a refusal's.
    ended.abort();
  }
}

function capacityRequests(signed: { key: string; fetchImpl: Fetch }) {
  return {
    /** The organization's machines that are not stopped and carry every label in `labels`. */
    async list(labels: Record<string, string>, signal?: AbortSignal): Promise<Sandbox[]> {
      const query = new URLSearchParams({
        org: BOAT_ORG,
        state: [...STARTED_STATES].join(','),
        limit: '100',
      });
      for (const [name, value] of Object.entries(labels)) query.append('label', `${name}=${value}`);
      const machines: Sandbox[] = [];
      for (;;) {
        signal?.throwIfAborted();
        const { sandboxes, pageInfo } = await request(signed, {
          method: 'GET',
          path: `/sandboxes?${query}`,
          schema: sandboxListSchema,
          signal,
        });
        machines.push(...sandboxes);
        if (!pageInfo?.hasMore) return machines;
        if (!pageInfo.nextCursor) throw new Error('Boat returned an incomplete machine list.');
        query.set('cursor', pageInfo.nextCursor);
      }
    },
    limits(signal: AbortSignal) {
      return request(signed, {
        method: 'GET',
        path: `/limits?org=${BOAT_ORG}`,
        schema: limitsSchema,
        signal,
      });
    },
    /** Asks Boat to delete the machine; Boat purges it in the background. */
    async delete(id: string, signal?: AbortSignal): Promise<void> {
      await request(signed, {
        method: 'DELETE',
        path: `/sandboxes/${id}`,
        schema: deletionSchema,
        headers: { 'x-ascii-confirm-delete': id },
        signal,
      });
    },
  };
}

/**
 * A client that signs every request with `key` and asks `budget` before it starts a machine;
 * `fetchImpl` is a test's stand-in for the network.
 */
export function boatClient(key: string, budget: BoatBudget, fetchImpl: Fetch = fetch) {
  const call = <T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
    body?: unknown,
  ): Promise<T> => request({ key, fetchImpl }, { method, path, schema, body, signal });

  return {
    ...capacityRequests({ key, fetchImpl }),
    withinBudget: () => checkBoatBudget(budget),
    create: machineCreator({ key, fetchImpl }, budget),
    async sandbox(id: string, signal?: AbortSignal): Promise<Sandbox> {
      return (await call('GET', `/sandboxes/${id}`, sandboxInfoSchema, signal)).sandbox;
    },
    /** Starts a command in the background; Boat keeps its output in log files on the machine. */
    async start(id: string, command: string, signal?: AbortSignal): Promise<number> {
      return (
        await call('POST', `/sandboxes/${id}/commands`, startedSchema, signal, { command, detached: true })
      ).processId;
    },
    async status(
      id: string,
      processId: number,
      offsets: { stdout: number; stderr: number },
      signal?: AbortSignal,
    ): Promise<CommandStatus> {
      const query = `stdoutOffset=${offsets.stdout}&stderrOffset=${offsets.stderr}`;
      return call('GET', `/sandboxes/${id}/commands/${processId}?${query}`, statusSchema, signal);
    },
    async stop(id: string, processId: number, signal?: AbortSignal): Promise<void> {
      await call('DELETE', `/sandboxes/${id}/commands/${processId}`, z.unknown(), signal);
    },
    /** Writes `bytes` to `path` on the machine through a fresh signed URL; `signal` ends the write. */
    async upload(
      id: string,
      path: string,
      bytes: Uint8Array,
      signal: AbortSignal = fileDeadline(),
    ): Promise<void> {
      const url = await signedUrl({ key, fetchImpl }, `/sandboxes/${id}/files/upload-url`, path, signal);
      const response = await fetchImpl(url, { method: 'PUT', body: new Blob([bytes.slice()]), signal });
      if (!response.ok)
        throw new BoatError(response.status, 'upload_failed', `upload of ${path}: ${response.status}`);
    },
    /** Streams `path` from the machine into `file` through a fresh signed URL; answers its size. */
    async download(
      id: string,
      path: string,
      file: string,
      signal: AbortSignal = fileDeadline(),
    ): Promise<number> {
      const url = await signedUrl({ key, fetchImpl }, `/sandboxes/${id}/files/download-url`, path, signal);
      return streamToFile(fetchImpl, { url, path, file }, signal);
    },
    async usage(id: string, signal?: AbortSignal): Promise<BoatUsage> {
      return call('GET', `/sandboxes/${id}/usage`, usageSchema, signal);
    },
    async saveSnapshot(id: string, name: string): Promise<void> {
      await call('POST', '/saved-snapshots', z.unknown(), undefined, { sandboxId: id, name });
    },
    async snapshotStatus(name: string): Promise<string | undefined> {
      return (await call('GET', `/saved-snapshots/${name}`, savedSnapshotSchema)).snapshot.status;
    },
  };
}

/** Sandbox states in which the machine accepts commands. */
export const READY_STATES = new Set(['ready', 'idle', 'running']);
/** Sandbox states of a machine that is starting or started, and so holds or bills something. */
const STARTED_STATES = new Set([
  'init',
  'provisioning',
  'provisioned',
  'cloning',
  'archiving',
  ...READY_STATES,
]);
/** Sandbox states a machine never leaves. */
export const FAILED_STATES = new Set(['error', 'cancelled', 'archived']);
