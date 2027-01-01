import type { AppPlatform } from '@werkflow/contracts/app-headers';
import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import {
  DOCUMENT_REGISTER_KIND,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import {
  documentRegisterPayloadSchema,
  jobPhotoUploadTicketRequestSchema,
} from '@werkflow/contracts/uploads';
import {
  workArtifactDraftSchema,
  type WorkArtifactDraftInput,
} from '@werkflow/contracts/work-artifact-draft';
import type { z } from '@werkflow/contracts/zod';
import { watchRetention } from '../session/retention';
import { createBookingStore } from '../material/booking-store';
import { createOutcomeStore } from '../visit-outcome/outcome-store';
import { createFieldSyncClient } from '../api/field-sync-client';
import { createOperationStore, type AnswerRule } from '../operations/operation-store';
import { createOperations } from '../operations/operations';
import {
  ANNA,
  BEN,
  memoryVault,
  meOf,
  ORGANIZATION,
  scriptedAuth,
  settled,
  THIS_APP,
  tokensOf,
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { clearingDay, createDayStore } from '../store/day-store';
import { createDeviceStore } from '../store/device-store';
import { memoryDatabase } from '../store/fixtures';
import { createReportStore } from '../reports/report-store';
import { createReports } from '../reports/reports';
import { createPhotoStore, registrationAnswered } from './photo-store';
import { createPhotos, type PhotoFiles } from './photos';

export const anna = { userId: ANNA, organizationId: ORGANIZATION };
export const ben = { userId: BEN, organizationId: ORGANIZATION };
export const JOB = 'c0000000-0000-4000-8000-000000000001';

const JPEG = '\xff\xd8\xff\xe0\0\x10JFIF\0\x01';
const toCode = (letter: string): number => letter.charCodeAt(0);

/** Where a server keeps an upload: what `lib/documents/job-photo-upload.ts` tells apart. */
type Upload = { owner: string; bytes: number | null; registered: boolean };

/**
 * A server that keeps uploads as the real one does, over every start of the app. `reply` may answer in its
 * place: `cut` breaks the connection before the request arrives, `lost` after the server did its work.
 */
function memoryServer() {
  const server: {
    uploads: Map<string, Upload>;
    /** The photos the server registered, one entry per registration that wrote something. */
    documents: string[];
    /** The report drafts the server wrote, by operation. */
    drafts: Map<string, WorkArtifactDraftInput>;
    /** Each request as `POST uploads`, `GET uploads`, `PUT` or `operations`, and whose session sent it. */
    asked: { what: string; bearer: string | null }[];
    envelopes: z.output<typeof fieldSyncEnvelopeSchema>[];
    reply: (what: string) => 'cut' | 'lost' | Response | undefined;
    /** Whom the server still lets in. */
    members: Set<string>;
    /** Whether the phone has no signal at all: not even the question who is there gets through. */
    away: boolean;
  } = {
    uploads: new Map(),
    documents: [],
    drafts: new Map(),
    asked: [],
    envelopes: [],
    reply: () => undefined,
    members: new Set([ANNA, BEN]),
    away: false,
  };
  const verdict = (status: number, outcome: string, code: string) =>
    Response.json({ outcome, code }, { status });

  function ticket(bearer: string, body: unknown): Response {
    const { documentId, contentType } = jobPhotoUploadTicketRequestSchema.parse(body);
    const upload = server.uploads.get(documentId) ?? { owner: bearer, bytes: null, registered: false };
    if (upload.owner !== bearer) return verdict(403, 'rejected', 'forbidden');
    if (upload.registered) return verdict(409, 'rejected', 'idempotency_conflict');
    server.uploads.set(documentId, upload);
    return Response.json({
      documentId,
      contentType,
      uploadUrl: `https://storage.example.test/${documentId}`,
      expiresAt: '2026-12-24T12:30:00.000Z',
    });
  }
  function state(bearer: string, documentId: string): Response {
    const upload = server.uploads.get(documentId);
    if (upload && upload.owner !== bearer) return verdict(403, 'rejected', 'forbidden');
    const held = upload?.bytes === null ? 'reserved' : 'uploaded';
    return Response.json({ documentId, state: !upload ? 'none' : upload.registered ? 'registered' : held });
  }
  function operation(bearer: string, body: unknown): Response {
    const { operations } = fieldSyncBatchSchema.parse(body);
    if (operations.length !== 1) throw new Error('One request carries one operation.');
    const envelope = fieldSyncEnvelopeSchema.parse(operations[0]);
    server.envelopes.push(envelope);
    const answer = (outcome: string, code: string) =>
      Response.json({ results: [{ operationId: envelope.operationId, outcome, code }] });
    if (envelope.kind === WORK_ARTIFACT_DRAFT_KIND) {
      if (server.drafts.has(envelope.operationId)) return answer('replayed', 'replayed');
      const draft = workArtifactDraftSchema.parse(envelope.payload);
      if (draft.photos.some(({ documentId }) => !server.documents.includes(documentId)))
        return answer('rejected', 'invalid');
      server.drafts.set(envelope.operationId, draft);
      return answer('accepted', 'accepted');
    }
    if (envelope.kind !== DOCUMENT_REGISTER_KIND) return answer('accepted', 'accepted');
    const { data: photo } = documentRegisterPayloadSchema.safeParse(envelope.payload);
    if (!photo) return answer('rejected', 'invalid');
    const { documentId, uploaderId } = photo;
    if (uploaderId !== bearer) return answer('retry', 'unauthenticated');
    const upload = server.uploads.get(documentId);
    if (upload?.registered) return answer('replayed', 'replayed');
    if (!upload || upload.bytes === null) return answer('retry', 'upload_missing');
    upload.registered = true;
    server.documents.push(documentId);
    return answer('accepted', 'accepted');
  }

  async function answer(what: string, bearer: string | null, work: () => Response): Promise<Response> {
    server.asked.push({ what, bearer });
    const scripted = server.reply(what);
    if (scripted === 'cut') throw new Error('no connection');
    if (scripted instanceof Response) return scripted;
    const response = work();
    if (scripted === 'lost') throw new Error('the answer was lost');
    return response;
  }
  const fetchFrom = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const bearer = new Headers(init?.headers).get('authorization')?.includes('ben') ? BEN : ANNA;
    const address = String(input);
    if (server.away) throw new Error('no connection');
    if (address.endsWith(FIELD_SYNC_ME_PATH))
      return server.members.has(bearer) ? Response.json(meOf(bearer)) : verdict(403, 'rejected', 'forbidden');
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : null;
    if (address.endsWith('/v1/uploads')) return answer('POST uploads', bearer, () => ticket(bearer, body));
    const documentId = /\/v1\/uploads\/([^/]+)$/.exec(address)?.[1];
    if (documentId) return answer('GET uploads', bearer, () => state(bearer, documentId));
    return answer('operations', bearer, () => operation(bearer, body));
  };
  return {
    server,
    send: Object.assign(fetchFrom, { preconnect: () => undefined }),
    /** A PUT to a signed address, as storage takes it. */
    put: (address: string, bytes: number): Promise<number> =>
      answer('PUT', null, () => {
        const upload = server.uploads.get(address.replace(/^.*\//, ''));
        if (!upload) return new Response(null, { status: 403 });
        upload.bytes = bytes;
        return new Response(null, { status: 200 });
      }).then(({ status }) => status),
  };
}

/** The phone's files: `cache` is what the camera and the picker leave, `kept` the app's own folder. */
function memoryFiles(put: (address: string, bytes: number) => Promise<number>) {
  const disk: {
    cache: Map<string, number>;
    kept: Map<string, number>;
    /** Runs before each step and may throw in its place. */
    meddle: (step: string) => void;
    /** Takes the place of a transfer, except where it answers undefined. */
    transfer: ((signal: AbortSignal, name: string) => Promise<number> | undefined) | null;
  } = { cache: new Map(), kept: new Map(), meddle: () => undefined, transfer: null };
  const files: PhotoFiles = {
    sizeOf: async (uri) => {
      const size = disk.cache.get(uri);
      if (size === undefined) throw new Error('no such file');
      return size;
    },
    startOf: async (uri) =>
      Uint8Array.from(!disk.cache.get(uri) ? '' : uri.endsWith('.mp4') ? '\0\0\0\x18ftypmp42' : JPEG, toCode),
    keep: async (uri, name) => {
      // A disk that fills up leaves half a copy.
      disk.kept.set(name, 1);
      disk.meddle('keep');
      disk.kept.set(name, disk.cache.get(uri) ?? 0);
      return disk.kept.get(name) ?? null;
    },
    size: async (name) => disk.kept.get(name) ?? null,
    names: async () => [...disk.kept.keys()],
    clearRenders: async () => undefined,
    pickerJpeg: async (uri) => (disk.cache.get(uri) ?? 0) > 0,
    pickerFiles: async () =>
      [...disk.cache.keys()].filter((uri) => uri.startsWith('file:///cache/ImagePicker/')),
    remove: async (name) => {
      disk.meddle('remove');
      disk.kept.delete(name);
    },
    removeSource: async (uri) => {
      disk.meddle('removeSource');
      disk.cache.delete(uri);
    },
    upload: async (name, address, _, signal) =>
      disk.transfer?.(signal, name) ?? put(address, disk.kept.get(name) ?? 0),
  };
  return { disk, files };
}

export function newPhone(platform: AppPlatform = 'android') {
  const { server, send, put } = memoryServer();
  const { vault } = memoryVault();
  return { platform, database: memoryDatabase(), vault, server, send, ...memoryFiles(put) };
}

/** A person's session on `phone` and its way to the server, without any work yet. */
export function sessionOn(phone: ReturnType<typeof newPhone>) {
  const device = createDeviceStore(phone.database.parts);
  const { auth } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna'),
    }),
  });
  const session = createSession({
    store: clearingDay(createSessionStore(phone.vault), createDayStore(device)),
    auth,
  });
  const client = createFieldSyncClient({
    session,
    app: THIS_APP,
    backendUrl: 'https://server.example.test',
    send: phone.send,
  });
  const signIn = async (name: 'anna' | 'ben'): Promise<void> => {
    await session.signIn(`${name}@example.test`, 'x');
    await client.checkAccess();
    await quiet();
  };
  /** A picture the camera just left in the cache. */
  const cached = (bytes = 2_000_000, ending = 'jpg') => {
    const uri = `file:///cache/${crypto.randomUUID()}.${ending}`;
    phone.disk.cache.set(uri, bytes);
    return { uri, name: `IMG_1.${ending}` };
  };
  /** Leaves the app and comes back, which is a trigger. */
  const comeBack = async (): Promise<void> => {
    session.setForeground(false);
    session.setForeground(true);
    await quiet();
  };
  return { device, session, client, signIn, cached, comeBack };
}

/** The app on `phone`. Another one on the same phone is a restart: only what was stored is left. */
export function app(
  phone = newPhone(),
  rules: Record<string, AnswerRule> = {},
  onSettled?: Parameters<typeof createOperations>[0]['onSettled'],
) {
  const base = sessionOn(phone);
  const { device, session, client, cached } = base;
  const store = createPhotoStore(device);
  const box = createOperationStore(device);
  const operations = createOperations({
    session,
    client,
    store: box,
    rules: {
      [DOCUMENT_REGISTER_KIND]: registrationAnswered,
      [WORK_ARTIFACT_DRAFT_KIND]: (...answered) => reports.answered(...answered),
      ...rules,
    },
    onSettled: (operation, answer) => {
      if (answer.means === 'done') void photos.tidy();
      onSettled?.(operation, answer);
    },
  });
  const photos = createPhotos({
    session,
    client,
    store,
    files: phone.files,
    platform: phone.platform,
    sendOperations: operations.send,
    createId: () => crypto.randomUUID(),
  });
  const reportStore = createReportStore(device);
  /** The jobs whose reports the server took. */
  const arrivals: string[] = [];
  const reports = createReports({
    session,
    client,
    store: reportStore,
    photos,
    sendOperations: operations.send,
    createId: () => crypto.randomUUID(),
    onArrived: (jobId) => void arrivals.push(jobId),
  });
  watchRetention(session, reports, createOutcomeStore(device), createBookingStore(device));
  /** A picture for a report nobody writes any more, so nothing holds it back. */
  const picture = (...picked: Parameters<typeof cached>) => {
    const taken = photos.take({ owner: anna, reportId: crypto.randomUUID(), jobId: JOB }, cached(...picked));
    if (!taken) throw new Error('Photo capture blocked');
    return { ...taken, reportId: null };
  };
  return {
    ...base,
    phone,
    store,
    box,
    operations,
    photos,
    reports,
    arrivals,
    reportStore,
    picture,
  };
}

/** Lets a pass that needs several turns of the store come to its end. */
export async function quiet(): Promise<void> {
  for (let turn = 0; turn < 80; turn += 1) await settled();
}
