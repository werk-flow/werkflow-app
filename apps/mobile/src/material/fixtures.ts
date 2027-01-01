import {
  FIELD_SYNC_OPERATIONS_PATH,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  MATERIAL_BOOKING_KIND,
} from '@werkflow/contracts/operations';
import { materialBookingPayloadSchema } from '@werkflow/contracts/material';
import { anna, app as photosApp, JOB, newPhone, quiet } from '../photos/fixtures';
import type { AnswerRule } from '../operations/operation-store';
import { NOTHING_SHOWN } from '@werkflow/domain/shown-clock-rule';
import { packOf, todayOf } from '../store/fixtures';
import { createPackStore } from '../store/pack-store';
import { createPacks } from '../store/packs';
import { createRecentStore, type Article } from './articles';
import { createBookingStore } from './booking-store';
import { createMaterial, type BookingDraft } from './material';

export const LINE = 'd0000000-0000-4000-8000-000000000001';
export const LAGER = { id: 'e0000000-0000-4000-8000-000000000001', name: 'Hauptlager', onHand: 12 };
const VAN = { id: 'e0000000-0000-4000-8000-000000000002', name: 'Bus 3', onHand: 0 };
export const SEAL = { itemId: 'f0000000-0000-4000-8000-000000000001', name: 'Dichtung', unit: 'piece' };
export const PIPE = { itemId: 'f0000000-0000-4000-8000-000000000002', name: 'Rohr', unit: 'meter' };

export const articleOf = ({ itemId, name, unit }: typeof SEAL): Article => ({
  id: itemId,
  itemType: 'material',
  name,
  unit,
  internalSku: null,
  manufacturer: null,
  primaryBarcode: null,
  categoryName: null,
  availableQuantity: LAGER.onHand,
  stockByLocation: [LAGER, VAN].map(({ id, name: locationName, onHand }) => ({
    locationId: id,
    locationName,
    quantityOnHand: onHand,
  })),
});

type Verdict = { outcome: string; code: string };
/** What the server does with a booking: its verdict, nothing for a booking that counts, or no answer. */
type Reply = Verdict | 'cut' | 'lost' | undefined;

/** The phone of the photos' tests with a server that books material as the real one does: each operation once. */
export function newMaterialPhone() {
  const server: {
    /** What the ledger holds, one entry per operation that wrote something. */
    booked: Map<string, ReturnType<typeof materialBookingPayloadSchema.parse>>;
    reply: (payload: ReturnType<typeof materialBookingPayloadSchema.parse>) => Reply;
    /** Each read as `recent`, `search <text>` or `pack`. */
    reads: string[];
    articles: Article[];
    offline: boolean;
    pack: 'ok' | 'failed';
    deniedJob?: string;
  } = {
    booked: new Map(),
    reply: () => undefined,
    reads: [],
    articles: [articleOf(SEAL)],
    offline: false,
    pack: 'ok',
  };
  const phone = newPhone();
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (server.offline || phone.server.away) throw new Error('no connection');
    const address = new URL(String(input));
    const job = address.pathname.match(/\/v1\/jobs\/([^/]+)$/)?.[1];
    if (job) {
      server.reads.push(job === JOB ? 'pack' : job);
      if (job === server.deniedJob)
        return Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 });
      if (server.pack === 'failed') return Response.json({}, { status: 500 });
      const pack = countedPack(server, job);
      return Response.json(pack);
    }
    const read = /\/v1\/material\/(recent|search)$/.exec(address.pathname)?.[1];
    if (read) {
      const query = address.searchParams.get('q');
      server.reads.push(query === null ? read : `${read} ${query}`);
      return Response.json(
        read === 'recent'
          ? { items: server.articles, overflow: false }
          : { items: server.articles, nextCursor: null },
      );
    }
    const body = typeof init?.body === 'string' ? init.body : '';
    if (address.pathname !== FIELD_SYNC_OPERATIONS_PATH) return phone.send(input, init);
    const { operations } = fieldSyncBatchSchema.parse(JSON.parse(body));
    const envelope = fieldSyncEnvelopeSchema.parse(operations[0]);
    if (envelope.kind !== MATERIAL_BOOKING_KIND) return phone.send(input, init);
    const { operationId } = envelope;
    const { data: payload } = materialBookingPayloadSchema.safeParse(envelope.payload);
    if (!payload) return Response.json({ results: [{ operationId, outcome: 'rejected', code: 'invalid' }] });
    const scripted = phone.server.reply('operations');
    if (scripted instanceof Response) return scripted;
    const reply = scripted ?? server.reply(payload);
    if (reply === 'cut') throw new Error('no connection');
    phone.server.envelopes.push(envelope);
    const replayed = server.booked.has(operationId);
    if (!replayed && typeof reply !== 'object') server.booked.set(operationId, payload);
    if (reply === 'lost') throw new Error('the answer was lost');
    const word = replayed ? 'replayed' : 'accepted';
    return Response.json({ results: [{ operationId, ...(reply ?? { outcome: word, code: word }) }] });
  };
  return { ...phone, send: Object.assign(send, { preconnect: () => undefined }), material: server };
}

/** The pack counts each operation the server has, including those whose answer was lost. */
function countedPack({ booked }: ReturnType<typeof newMaterialPhone>['material'], job: string) {
  const pack = packOf(job, anna);
  pack.materialLines = { items: [], overflow: false };
  pack.validUntil = '2026-12-24T23:00:00.000Z';
  // Uses and returns name only the line. The planned lines belong to the fixture's first job.
  const jobs = new Map<string, string>();
  for (const booking of booked.values())
    if (booking.action === 'take') jobs.set(booking.lineId, booking.jobId);
  for (const { lineId, action, quantity, itemId } of booked.values()) {
    if ((jobs.get(lineId) ?? JOB) !== job) continue;
    const lines = pack.materialLines.items;
    const line = lines.find((row) => row.id === lineId && row.itemId === itemId) ?? {
      ...(itemId === SEAL.itemId ? SEAL : PIPE),
      id: lineId,
      plannedQuantity: 0,
      preferredLocation: null,
      takenQuantity: 0,
      usedQuantity: 0,
      returnedQuantity: 0,
      jobTakenQuantity: 0,
      jobUsedQuantity: 0,
      jobReturnedQuantity: 0,
    };
    if (!lines.includes(line)) lines.push(line);
    if (action === 'take') {
      line.takenQuantity += quantity;
      line.jobTakenQuantity += quantity;
    }
    if (action === 'use') {
      line.usedQuantity += quantity;
      line.jobUsedQuantity += quantity;
    }
    if (action === 'return') {
      line.returnedQuantity += quantity;
      line.jobReturnedQuantity += quantity;
    }
  }
  return pack;
}

/** The app on `phone`, with material. Another one on the same phone is a restart. */
export function app(phone = newMaterialPhone()) {
  const rule: AnswerRule = (...answer) => material.answered(...answer);
  const running = photosApp(phone, { [MATERIAL_BOOKING_KIND]: rule }, (operation) => {
    if (operation.kind === MATERIAL_BOOKING_KIND) material.settled();
  });
  const { session, client, device, operations } = running;
  const store = createBookingStore(device);
  const packStore = createPackStore(device, (ids) => material.counted(ids));
  const day = todayOf(anna.userId);
  const subscribe = () => () => undefined;
  const packs = createPacks({
    session,
    store: packStore,
    day: {
      subscribe,
      state: () => ({ day, confirmedAt: null, loading: true, noAnswer: null, storage: 'ok' }),
      allowJob: () => undefined,
      refuseJob: async () => undefined,
      restoring: () => false,
      refusedFor: () => undefined,
      jobsToRecheck: () => [],
    },
    clock: {
      subscribe,
      state: () => ({
        ...NOTHING_SHOWN,
        ready: true,
        confirmed: null,
        nothingWaits: true,
        failed: false,
        unsaved: null,
        wrongClock: null,
      }),
    },
    request: client.request,
  });
  const material = createMaterial({
    session,
    request: client.request,
    store,
    recents: createRecentStore(device),
    packs,
    sendOperations: operations.send,
    createId: () => crypto.randomUUID(),
  });
  const begin = (
    action: BookingDraft['action'],
    {
      lineId = LINE,
      replaces = null,
      article = SEAL,
    }: Partial<Omit<Parameters<typeof material.begin>[0], 'action'>> = {},
  ): BookingDraft => {
    const draft = material.begin({ jobId: JOB, jobLabel: 'Auftrag 1', action, lineId, article, replaces });
    if (!draft) throw new Error('Nobody is signed in.');
    return draft;
  };
  const save = (draft: BookingDraft, quantity = 1) =>
    material.save(draft, { quantity, place: draft.action === 'use' ? null : LAGER, note: '' });
  /** What the phone holds, as `take waiting` or `use refused office_changed`. */
  const held = (): string[] =>
    material
      .state()
      .bookings.map(({ action, state, reason }) => [action, state, reason].filter(Boolean).join(' '));
  /** The actions the server booked, in its order. */
  const booked = (): string[] => [...phone.material.booked.values()].map(({ action }) => action);
  const online = async (): Promise<void> => {
    phone.material.offline = false;
    await running.comeBack();
  };
  return { ...running, phone, store, packs, packStore, material, begin, save, held, booked, online };
}

/** Anna on a phone without signal. */
export async function offlinePhone() {
  const running = app();
  await running.signIn('anna');
  await quiet();
  running.phone.material.offline = true;
  running.phone.material.reads.length = 0;
  return running;
}
