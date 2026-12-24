// The stand-in server of the device flows gives the app's own session and client every answer the flows show.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { PASSWORD, passwordDifference, startStandIn } from '../e2e/stand-in';
import {
  DOCUMENT_REGISTER_KIND,
  FIELD_SYNC_OPERATIONS_PATH,
  JOB_VISIT_OUTCOME_KIND,
  MATERIAL_BOOKING_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import { FIELD_SYNC_TODAY_PATH } from '@werkflow/contracts/today';
import { fieldJobDocumentsSchema, fieldWorkPackSchema } from '@werkflow/contracts/work-pack';
import { z } from '@werkflow/contracts/zod';
import { readOwnClock } from './clock/own-clock';
import { createFieldSyncClient } from './api/field-sync-client';
import { recentAnswerSchema, searchAnswerSchema } from './material/articles';
import { createAuth } from './session/auth';
import { memoryVault, signedOut, THIS_APP } from './session/fixtures';
import { createOperationStore } from './operations/operation-store';
import { createOperations } from './operations/operations';
import { createOutbox, type ClockTap } from './outbox/outbox';
import { createOutboxStore } from './outbox/outbox-store';
import { newPhone } from './photos/fixtures';
import { createPhotoStore, registrationAnswered } from './photos/photo-store';
import { createPhotos } from './photos/photos';
import { createReportStore } from './reports/report-store';
import { createReports } from './reports/reports';
import { createSession, type SessionState } from './session/session';
import { createSessionStore } from './session/session-store';
import { daySchema } from './store/day-schema';
import { createDeviceStore } from './store/device-store';
import { memoryDatabase } from './store/fixtures';
import { supabaseOf } from './variant';

let standIn: Awaited<ReturnType<typeof startStandIn>>;
beforeAll(async () => {
  standIn = await startStandIn();
});
afterAll(() => standIn.close());

const network = (connected: boolean, more = '') =>
  fetch(`${supabaseOf('test').url}/stand-in/network?connected=${connected}${more}`);
beforeEach(() => network(false));

/** The app of a person who just signed in with the right password. */
async function phoneOf(name: string) {
  const backend = supabaseOf('test');
  const session = createSession({
    store: createSessionStore(memoryVault().vault),
    auth: createAuth(backend),
  });
  await session.restore();
  const client = createFieldSyncClient({ session, app: THIS_APP, backendUrl: backend.url });
  const result = await session.signIn(`${name}@example.com`, PASSWORD);
  await client.checkAccess();
  return { session, client, result };
}

test('each made-up person gets the answer their flow shows', async () => {
  const signedIn = (check: 'confirmed' | 'offline' | 'failed'): SessionState => ({
    status: 'signedIn',
    check,
  });
  const expected: Record<string, SessionState> = {
    monteur: signedIn('confirmed'),
    abgelaufen: signedIn('confirmed'),
    beendet: signedOut('expired'),
    gesperrt: signedOut('forbidden'),
    stoerung: signedIn('failed'),
    funkloch: signedIn('offline'),
    umleitung: signedIn('failed'),
  };
  for (const [name, state] of Object.entries(expected))
    expect((await phoneOf(name)).session.state(), name).toEqual(state);
  expect(standIn.redirects).toEqual({ sent: 1, followed: 0 });
});

test('a second try after a failed answer succeeds', async () => {
  for (const [name, first] of [
    ['stoerung', 'failed'],
    ['funkloch', 'offline'],
  ] as const) {
    await network(false);
    const { session, client } = await phoneOf(name);
    expect(session.state(), name).toEqual({ status: 'signedIn', check: first });
    await network(true);
    await client.checkAccess();
    expect(session.state(), name).toEqual({ status: 'signedIn', check: 'confirmed' });
  }
});

test('a person in two organizations changes between them, and not without signal', async () => {
  const [first, second] = ['10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002'];
  await network(true);
  const { session, client } = await phoneOf('zweibetriebe');
  expect(session.me()?.memberships.map(({ organizationId }) => organizationId)).toEqual([first, second]);
  expect(session.binding()?.organizationId).toBe(first);
  await network(false);
  expect(await client.chooseOrganization(second)).toBe('offline');
  expect(session.binding()?.organizationId).toBe(first);
  await network(true);
  expect(await client.chooseOrganization(second)).toBe('chosen');
  await client.checkAccess();
  expect(session.binding()?.organizationId).toBe(second);
  expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
});

test('the day belongs to the chosen organization and breaks off with the connection', async () => {
  await network(true);
  const { session, client } = await phoneOf('zweibetriebe');
  const jobs = async () => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const answer = await client.request(binding, { path: FIELD_SYNC_TODAY_PATH }, daySchema);
    return answer.kind === 'ok' ? answer.value.assignments.length : answer.kind;
  };
  expect(await jobs()).toBe(2);
  await client.chooseOrganization('20000000-0000-4000-8000-000000000002');
  expect(await jobs()).toBe(0);
  await network(false);
  expect(await jobs()).toBe('offline');
});

test('the packs and the day are of the person’s own jobs until those are taken away, and only one has documents', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  const read = <T>(path: string, schema: z.ZodType<T>) => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    return client.request(binding, { path: `/api/field-sync/v1/jobs/${path}` }, schema);
  };
  const [first, second] = ['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'];
  const forbidden = { kind: 'refused', status: 403, verdict: FORBIDDEN };
  expect(await read(first, fieldWorkPackSchema)).toMatchObject({ kind: 'ok', value: { job: { id: first } } });
  const documents = await read(`${first}/documents`, fieldJobDocumentsSchema);
  if (documents.kind !== 'ok') throw new Error(documents.kind);
  for (const { signedUrl } of documents.value.items) expect((await fetch(signedUrl)).ok).toBe(true);
  expect(await read(`${second}/documents`, fieldJobDocumentsSchema)).toMatchObject({ value: { items: [] } });
  expect(await read('c0000000-0000-4000-8000-000000000009', fieldWorkPackSchema)).toMatchObject(forbidden);
  await network(true, '&revoked=true');
  expect(await read(first, fieldWorkPackSchema)).toMatchObject(forbidden);
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  expect(await client.request(binding, { path: FIELD_SYNC_TODAY_PATH }, daySchema)).toMatchObject({
    value: { assignments: [] },
  });
});

test('the clock starts clocked out, records each tap once, and refuses while the flow says so', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  const store = createOutboxStore(createDeviceStore(memoryDatabase().parts));
  const outbox = createOutbox({ session, client, store, createId: () => crypto.randomUUID() });
  const clock = async () => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const answer = await readOwnClock(client.request, binding);
    if (answer.kind !== 'ok') throw new Error(answer.kind);
    return { state: answer.value, readAt: null };
  };
  const press = async (action: ClockTap['action'], selection: ClockTap['selection']) => {
    const tap = outbox.tap(action, selection, await clock());
    if (!tap) throw new Error('Nobody is signed in.');
    await outbox.save(tap);
    await outbox.send();
    const { state } = await clock();
    return [state.status, state.activeJobInfo?.title];
  };
  const recorded = async () => (await fetch(`${supabaseOf('test').url}/stand-in/time`)).json();
  const jobId = 'c0000000-0000-4000-8000-000000000001';
  expect((await clock()).state.status).toBe('clocked_out');
  expect(await press('start', { kind: 'work', allocationKind: 'job', jobId })).toEqual([
    'working',
    'Heizung warten',
  ]);
  // The phone's own state of a break goes on from it.
  expect((await clock()).state.resumeJobInfo?.title).toBe('Heizung warten');
  expect(await press('switch', { kind: 'break', allocationKind: 'none' })).toEqual(['on_break', undefined]);
  expect((await clock()).state.resumeJobInfo?.title).toBe('Heizung warten');
  expect(await press('end', null)).toEqual(['clocked_out', undefined]);
  expect(await recorded()).toEqual({ recorded: 3 });
  await network(true, '&refuses=true');
  expect(await press('start', { kind: 'work', allocationKind: 'unallocated', jobId: null })).toEqual([
    'clocked_out',
    undefined,
  ]);
  expect(await recorded()).toEqual({ recorded: 3 });
  // The next person's sign-in ends the refusals.
  const next = await phoneOf('monteur');
  const later = createOutbox({
    ...next,
    store: createOutboxStore(createDeviceStore(memoryDatabase().parts)),
    createId: () => crypto.randomUUID(),
  });
  const tap = later.tap('start', { kind: 'work', allocationKind: 'unallocated', jobId: null }, null);
  if (!tap) throw new Error('Nobody is signed in.');
  await later.save(tap);
  await later.send();
  expect(await recorded()).toEqual({ recorded: 1 });
});

test('a report with a photo arrives once, and the flow can count it', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  const device = createDeviceStore(memoryDatabase().parts);
  const { files, disk } = newPhone();
  const operations = createOperations({
    session,
    client,
    store: createOperationStore(device),
    rules: {
      [DOCUMENT_REGISTER_KIND]: registrationAnswered,
      [WORK_ARTIFACT_DRAFT_KIND]: (...answer) => reports.answered(...answer),
    },
    onDone: () => void photos.tidy(),
  });
  const photos = createPhotos({
    session,
    client,
    store: createPhotoStore(device),
    files: {
      ...files,
      upload: async (_, address) =>
        (await fetch(address, { method: 'PUT', body: Uint8Array.of(0xff, 0xd8, 0xff, 0xe0) })).status,
    },
    sendOperations: operations.send,
    createId: () => crypto.randomUUID(),
  });
  const reports = createReports({
    session,
    client,
    store: createReportStore(device),
    photos,
    sendOperations: operations.send,
    createId: () => crypto.randomUUID(),
    onArrived: () => undefined,
  });
  const arrived = async () => (await fetch(`${supabaseOf('test').url}/stand-in/reports`)).json();
  const report = reports.start({
    jobId: 'c0000000-0000-4000-8000-000000000001',
    jobLabel: 'AUF-2026-1 · Heizung warten',
    startedAt: null,
  });
  if (!report) throw new Error('Nobody is signed in.');
  Object.assign(report.form, { texts: { title: 'Pumpe getauscht', performedWork: 'Pumpe ersetzt.' } });
  disk.cache.set('file:///cache/1.jpg', 4);
  await reports.addPhotos(report, [{ uri: 'file:///cache/1.jpg', name: '1.jpg' }]);
  await reports.send();
  expect(await arrived()).toEqual({ reports: [], photos: 0, jpeg: true });
  await reports.finish(report);
  await reports.send();
  await reports.send();
  expect(await arrived()).toEqual({
    reports: [{ title: 'Pumpe getauscht', photos: 1 }],
    photos: 1,
    jpeg: true,
  });
  expect(reports.state()).toMatchObject({ reports: [], arrived: [{ title: 'Pumpe getauscht' }] });
  // The Einsatz lists it from now on.
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  const path = `/api/field-sync/v1/jobs/${report.jobId}` as const;
  expect(await client.request(binding, { path }, fieldWorkPackSchema)).toMatchObject({
    value: {
      evidence: { items: [{ title: 'Pumpe getauscht', status: 'draft' }, { title: 'Wartung Therme' }] },
    },
  });
});

test('a booking of material counts once in the job’s pack, and the server refuses while the flow says so', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  const read = <T>(path: '/jobs' | '/material', rest: string, schema: z.ZodType<T>) => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    return client.request(binding, { path: `/api/field-sync/v1${path}/${rest}` }, schema);
  };
  const jobId = 'c0000000-0000-4000-8000-000000000001';
  const [lineId, itemId] = [crypto.randomUUID(), 'd0000000-0000-4000-8000-000000000007'];
  const send = (operationId: string) => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const envelope = {
      operationId,
      kind: MATERIAL_BOOKING_KIND,
      capturedAt: '2026-12-24T12:00:00.000Z',
      sentAt: '2026-12-24T12:00:01.000Z',
      organizationId: binding.organizationId,
      actorUserId: binding.userId,
      payload: {
        action: 'take',
        jobId,
        lineId,
        itemId,
        newLine: true,
        locationId: 'e0000000-0000-4000-8000-000000000001',
        quantity: 2,
        note: null,
      },
    };
    const body = JSON.stringify({ operations: [envelope] });
    return client.request(
      binding,
      { path: FIELD_SYNC_OPERATIONS_PATH, method: 'POST', body },
      z.object({ results: z.array(z.object({ code: z.string() })) }),
    );
  };
  const lines = async () => {
    const pack = await read('/jobs', jobId, fieldWorkPackSchema);
    if (pack.kind !== 'ok') throw new Error(pack.kind);
    return pack.value.materialLines.items.map(({ name, takenQuantity }) => [name, takenQuantity]);
  };
  const operationId = crypto.randomUUID();
  for (const code of ['accepted', 'replayed'])
    expect(await send(operationId)).toMatchObject({ value: { results: [{ code }] } });
  expect(await lines()).toEqual([
    ['Dichtung 3/4 Zoll', 1],
    ['Kupferrohr 18 mm', 0],
    ['Kugelhahn 1/2 Zoll', 2],
  ]);
  expect(await read('/material', 'recent', recentAnswerSchema)).toMatchObject({ value: { items: [{}, {}] } });
  expect(await read('/material', 'search?q=kupfer', searchAnswerSchema)).toMatchObject({
    value: { items: [{ name: 'Kupferrohr 18 mm' }] },
  });
  await network(true, '&refuses=true');
  expect(await send(crypto.randomUUID())).toMatchObject({
    value: { results: [{ code: 'version_conflict' }] },
  });
});

test('a visit’s report counts once, waits for its gates, and closes its job', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  const jobId = 'c0000000-0000-4000-8000-000000000002';
  const report = async (operationId: string, payload: object) => {
    const operation = {
      operationId,
      kind: JOB_VISIT_OUTCOME_KIND,
      capturedAt: '2026-12-24T12:00:00.000Z',
      sentAt: '2026-12-24T12:00:00.000Z',
      organizationId: binding.organizationId,
      actorUserId: binding.userId,
      payload: { jobId, ...payload },
    };
    const answer = await client.request(
      binding,
      {
        path: FIELD_SYNC_OPERATIONS_PATH,
        method: 'POST',
        body: JSON.stringify({ operations: [operation] }),
      },
      z.object({ results: z.array(z.object({ code: z.string(), gates: z.array(z.string()).optional() })) }),
    );
    return answer.kind === 'ok' ? answer.value.results[0] : answer.kind;
  };
  const state = async () => {
    const pack = await client.request(
      binding,
      { path: `/api/field-sync/v1/jobs/${jobId}` },
      fieldWorkPackSchema,
    );
    return pack.kind === 'ok' ? pack.value.executionState : pack.kind;
  };
  const [first, second, third] = [1, 2, 3].map((n) => `e0000000-0000-4000-8000-00000000000${n}`);
  if (!first || !second || !third) throw new Error('Three ids.');
  expect(await report(first, { outcome: 'partial', openPoint: 'Silikon fehlt' })).toEqual({
    code: 'accepted',
  });
  expect(await report(first, { outcome: 'partial', openPoint: 'Silikon fehlt' })).toEqual({
    code: 'replayed',
  });
  expect(await state()).toBe('interrupted');
  await network(true, '&blocked=true');
  expect(await report(second, { outcome: 'done' })).toEqual({
    code: 'completion_blocked',
    gates: ['missing_evidence'],
  });
  await network(true);
  expect(await report(second, { outcome: 'done' })).toEqual({ code: 'accepted' });
  expect(await state()).toBe('execution_complete');
  expect(await report(third, { outcome: 'done' })).toEqual({ code: 'office_changed' });
  expect(await (await fetch(`${supabaseOf('test').url}/stand-in/outcomes`)).json()).toEqual({
    taken: ['partial', 'done'],
  });
});

test('the server stops answering an app that is too old until the flow ends that', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  await network(true, '&outdated=true');
  await client.checkAccess();
  expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
  await network(true);
  await client.checkAccess();
  expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
});

test('a wrong password and a sign-in without network stay signed out', async () => {
  const { session, result } = await phoneOf('offline');
  expect(result).toBe('offline');
  expect(await session.signIn('monteur@example.com', 'falsch')).toBe('wrong_credentials');
  expect(session.state()).toEqual(signedOut());
});

test('the log says how a refused password differs, and never what was typed', () => {
  for (const [typed, difference] of [
    ['richtig-2026', '12 of 12 letters, wrong from letter 1, only upper or lower case'],
    ['Rcihtig-2026', '12 of 12 letters, wrong from letter 2, the same letters in another order'],
    ['Richtig-202', '11 of 12 letters, wrong from letter 12, other letters'],
    ['Richtig-20266', '13 of 12 letters, wrong from letter 13, other letters'],
    ['geheim', '6 of 12 letters, wrong from letter 1, other letters'],
  ] as const)
    expect(passwordDifference(typed)).toBe(difference);
});
