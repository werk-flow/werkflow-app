// The stand-in server of the device flows gives the app's own session and client every answer the flows show.
import { afterAll, beforeAll, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { ANSWER, PNG, WORDING } from './customer-decisions/fixtures';
import { createStandInReports } from '../e2e/stand-in-reports';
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
import { sendCorrection } from './own-time/correction';
import { correctionPayload } from './own-time/correction-payload';
import { ownTimeRange, readOwnTime, reviewOf } from './own-time/own-time';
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
import { memoryDatabase, todayOf } from './store/fixtures';
import { packOf } from '../e2e/stand-in-packs';
import { supabaseOf } from './variant';

let standIn: Awaited<ReturnType<typeof startStandIn>>;
beforeAll(async () => {
  standIn = await startStandIn();
});
afterAll(() => standIn.close());

const network = (connected: boolean, more = '') =>
  fetch(`${supabaseOf('test').url}/stand-in/network?connected=${connected}${more}`);
beforeEach(async () => {
  await fetch(`${supabaseOf('test').url}/stand-in/reset-reports`);
  await network(false);
});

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
    gesperrt: signedOut('no_membership'),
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

test('the closed month never overlaps the last three shifts at the turn of a month', async () => {
  await network(true);
  try {
    for (const date of ['2027-01-01', '2027-01-02', '2027-01-03']) {
      setSystemTime(new Date(`${date}T12:00:00Z`));
      const { session, client } = await phoneOf('zeiten');
      const binding = session.binding();
      if (!binding) throw new Error('Nobody is signed in.');
      const answer = await readOwnTime(client.request, binding, ownTimeRange(date));
      if (answer.kind !== 'ok') throw new Error(answer.kind);
      const days = answer.value.days;
      expect(
        days.map(({ intervals }) => intervals.map(({ state }) => state)),
        date,
      ).toEqual([
        ['closed', 'closed', 'closed', 'closed'],
        ['closed', 'closed', 'closed'],
        ['unclosed'],
        ['closed'],
      ]);
    }
  } finally {
    setSystemTime();
  }
});

test('own time has each state a screen tells apart, and is empty for everybody else', async () => {
  await network(true);
  const read = async (name: string) => {
    const { session, client } = await phoneOf(name);
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const answer = await readOwnTime(client.request, binding, ownTimeRange('2026-12-23'));
    if (answer.kind !== 'ok') throw new Error(answer.kind);
    return answer.value;
  };
  const { days, account } = await read('zeiten');
  const activities = days.flatMap(({ intervals }) => intervals);
  expect(new Set(activities.map(({ status }) => status))).toEqual(
    new Set(['approved', 'pending', 'rejected']),
  );
  expect(new Set(activities.map((activity) => reviewOf(activity)))).toEqual(
    new Set([null, 'question', 'in_review', 'month_closed']),
  );
  expect(new Set(activities.map(({ state }) => state))).toEqual(new Set(['closed', 'unclosed']));
  expect(account.periods.map(({ state }) => state)).toEqual(['closed', 'reopened', 'prepared']);
  const nothing = await read('monteur');
  expect([nothing.days, nothing.account.account, nothing.account.periods]).toEqual([[], null, []]);
});

test('a correction is filed once, shows as open from then on, and is refused while the flow says so', async () => {
  await network(true);
  const { session, client } = await phoneOf('zeiten');
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  const read = async () => {
    const answer = await readOwnTime(client.request, binding, ownTimeRange('2026-12-23'));
    if (answer.kind !== 'ok') throw new Error(answer.kind);
    return answer.value;
  };
  const endOf = async (jobTitle: string) => {
    const { days, jobs, employeeRecordId } = await read();
    const job = jobs.find(({ title }) => title === jobTitle);
    const activity = days.flatMap(({ intervals }) => intervals).find(({ jobId }) => jobId === job?.id);
    if (!activity?.end || !employeeRecordId) throw new Error(`No time on ${jobTitle}.`);
    return { entry: activity.end, employeeRecordId, review: reviewOf(activity) };
  };
  const { entry, employeeRecordId, review } = await endOf('Heizung warten');
  const send = (operationId: string, reason: string) =>
    sendCorrection(
      client,
      binding,
      operationId,
      correctionPayload(entry, employeeRecordId, {
        factId: `end-${operationId}`,
        timestamp: entry.timestamp,
        reason,
      }),
    );
  const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
  expect(review).toBeNull();
  await network(true, '&refuses=true');
  expect(await send(first, 'Früher los.')).toBe('closed_period');
  await network(false);
  expect(await send(first, 'Früher los.')).toBe('offline');
  // The first of these the server refuses, and the second one never leaves the phone.
  await network(true, '&outdated=true');
  expect(await send(first, 'Früher los.')).toBe('failed');
  await network(true);
  expect(session.isOutdated()).toBe(true);
  expect(await send(first, 'Früher los.')).toBe('failed');
  await client.checkAccess();
  expect((await endOf('Heizung warten')).review).toBeNull();
  expect(await send(first, 'Früher los.')).toBe('filed');
  expect(await send(first, 'Früher los.')).toBe('filed');
  expect(await send(first, 'Später los.')).toBe('earlier_stands');
  expect(await send(second, 'Früher los.')).toBe('changed');
  expect((await endOf('Heizung warten')).review).toBe('in_review');
});

test('an office edit refuses the old travel time and the next read shows the new start', async () => {
  await network(true);
  const { session, client } = await phoneOf('zeiten');
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  const travel = async () => {
    const answer = await readOwnTime(client.request, binding, ownTimeRange('2026-12-23'));
    if (answer.kind !== 'ok') throw new Error(answer.kind);
    const { days, employeeRecordId } = answer.value;
    const entry = days
      .flatMap(({ intervals }) => intervals)
      .find(({ start }) => start?.activityKind === 'travel')?.start;
    if (!entry || !employeeRecordId) throw new Error('Missing travel time.');
    return { entry, employeeRecordId };
  };
  const { entry, employeeRecordId } = await travel();
  const payload = correctionPayload(entry, employeeRecordId, {
    factId: crypto.randomUUID(),
    timestamp: new Date(Date.parse(entry.timestamp) - 15 * 60000).toISOString(),
    reason: 'Früher los.',
  });
  await network(true, '&changeTravel=true');
  expect(await sendCorrection(client, binding, crypto.randomUUID(), payload)).toBe('changed');
  expect(Date.parse((await travel()).entry.timestamp) - Date.parse(entry.timestamp)).toBe(10 * 60000);
});

test('a second job with a project also has a readable pack', () => {
  const day = todayOf('a0000000-0000-4000-8000-000000000001');
  const [job] = day.assignments;
  if (!job?.project) throw new Error('Expected a project');
  expect(packOf(job, day, false, []).job.project).toMatchObject(job.project);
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
  expect(documents.value.items.map(({ name }) => name)).toEqual([
    'Schaltplan Therme.pdf',
    'Aufstellraum.jpg',
  ]);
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

async function clockPhone(name: string) {
  await network(true);
  const { session, client } = await phoneOf(name);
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
  return { clock, press, client };
}

test('changing organization leaves the first clock running and the second clocked out', async () => {
  const { clock, press, client } = await clockPhone('zweibetriebe');
  const first = (await clock()).state.organizationId;
  await press('start', { kind: 'work', allocationKind: 'unallocated', jobId: null });
  expect((await clock()).state.status).toBe('working');
  expect(await client.chooseOrganization('20000000-0000-4000-8000-000000000002')).toBe('chosen');
  expect((await clock()).state.status).toBe('clocked_out');
  expect(await client.chooseOrganization(first)).toBe('chosen');
  expect((await clock()).state.status).toBe('working');
});

test('the clock starts clocked out, records each tap once, and refuses while the flow says so', async () => {
  const { clock, press } = await clockPhone('funkloch');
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

async function phoneWithReport() {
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
    onSettled: (_, answer) => {
      if (answer.means === 'done') void photos.tidy();
    },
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
    platform: 'android',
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
  return { client, session, reports, report, disk, arrived };
}

for (const used of [false, true])
  test(`discarding a registered signature over HTTP ${used ? 'protects a decision' : 'removes an unused drawing once'}`, async () => {
    const { client, session, reports, report, arrived } = await phoneWithReport();
    let documentId: string | undefined;
    const put = client.putSignature;
    client.putSignature = async (binding, url, bytes) => {
      documentId = new URL(url).pathname.split('/').at(-1);
      return put(binding, url, bytes);
    };
    const request = client.request;
    client.request = (binding, call, schema) => {
      if (!used && call.body?.includes('work_artifact.customer_decision'))
        return Promise.resolve({ kind: 'offline' });
      return request(binding, call, schema);
    };
    report.form.visibility = 'customer_facing';
    expect(await reports.write(report)).toBe(true);
    const preview = await reports.decisions.preview(report, WORDING);
    expect(await preview?.capture(ANSWER, PNG)?.save()).toBe('on_device');
    await reports.send();
    expect(await arrived()).toMatchObject({ signatures: 1, decisions: used ? 1 : 0 });
    const binding = session.binding();
    if (!binding || !documentId) throw new Error('Missing signature upload');
    const discard = () =>
      client.request(
        binding,
        {
          path: '/api/field-sync/v1/uploads/discard-signature',
          method: 'POST',
          body: JSON.stringify({ documentId }),
        },
        z.object({ code: z.string() }),
      );
    if (used)
      expect(await discard()).toMatchObject({
        kind: 'refused',
        status: 409,
        verdict: { code: 'version_conflict' },
      });
    else {
      expect(await discard()).toMatchObject({ kind: 'ok', value: { code: 'accepted' } });
      expect(await discard()).toMatchObject({ kind: 'ok', value: { code: 'replayed' } });
      await network(true, '&revoked=true');
      expect(await discard()).toMatchObject({ kind: 'refused', status: 403 });
      await network(true);
    }
    expect(await arrived()).toMatchObject({ signatures: used ? 1 : 0 });
  });

for (const changed of [false, true])
  test(`the signature flow ${changed ? 'sees a changed office revision' : 'receives one PNG and decision'} over HTTP`, async () => {
    const { reports, report, arrived } = await phoneWithReport();
    await network(true, `&changeRevision=${changed}`);
    report.form.visibility = 'customer_facing';
    expect(await reports.write(report)).toBe(true);
    const preview = await reports.decisions.preview(report, WORDING);
    expect(await preview?.capture(ANSWER, PNG)?.save()).toBe('on_device');
    await reports.send();
    expect(await arrived()).toEqual({
      reports: [{ title: 'Pumpe getauscht', photos: 0 }],
      photos: 0,
      jpeg: true,
      signatures: changed ? 0 : 1,
      decisions: changed ? 0 : 1,
      changed: changed ? 1 : 0,
      signedChanges: 0,
    });
    const status = await reports.decisions.status(report.reportId);
    if (changed) {
      expect(status).toMatchObject({ progress: 'office_changed', revisionId: report.form.revisionId });
      const comparison = await reports.decisions.compare(report.reportId);
      if (typeof comparison === 'string') throw new Error(comparison);
      expect(comparison.latest?.revisionNumber).toBe(2);
      expect(await comparison.preview?.capture(ANSWER, PNG)?.save()).toBe('on_device');
      await reports.send();
      expect(await arrived()).toMatchObject({ decisions: 1, signatures: 1, signedChanges: 1 });
    } else expect(status).toBeNull();
  });

test('a report with a photo arrives once, and the flow can count it', async () => {
  const { client, session, reports, report, disk, arrived } = await phoneWithReport();
  disk.cache.set('file:///cache/1.jpg', 4);
  await reports.addPhotos(report, [{ uri: 'file:///cache/1.jpg', name: '1.jpg' }]);
  await reports.send();
  const empty = {
    reports: [],
    photos: 0,
    jpeg: true,
    decisions: 0,
    signatures: 0,
    changed: 0,
    signedChanges: 0,
  };
  expect(await arrived()).toEqual(empty);
  await reports.finish(report);
  await reports.send();
  await reports.send();
  expect(await arrived()).toEqual({
    ...empty,
    reports: [{ title: 'Pumpe getauscht', photos: 1 }],
    photos: 1,
  });
  expect(reports.state()).toMatchObject({ reports: [], arrived: [{ title: 'Pumpe getauscht' }] });
  // The office still has the photo and the report when the same person comes back.
  session.signOutHere();
  await phoneOf('zweibetriebe');
  expect(await arrived()).toEqual(empty);
  await session.signIn('funkloch@example.com', PASSWORD);
  await client.checkAccess();
  expect(await arrived()).toMatchObject({ reports: [{ title: 'Pumpe getauscht', photos: 1 }], photos: 1 });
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
  expect(await send(operationId)).toMatchObject({ value: { results: [{ code: 'accepted' }] } });
  const other = await phoneOf('zeiten');
  const current = other.session.binding();
  if (!current) throw new Error('No other session');
  const otherPack = await other.client.request(
    current,
    { path: `/api/field-sync/v1/jobs/${jobId}` },
    fieldWorkPackSchema,
  );
  if (otherPack.kind !== 'ok') throw new Error(otherPack.kind);
  expect(otherPack.value.materialLines.items).toHaveLength(2);
  session.signOutHere();
  expect(await session.signIn('funkloch@example.com', PASSWORD)).toBe('signed_in');
  await client.checkAccess();
  expect(await send(operationId)).toMatchObject({ value: { results: [{ code: 'replayed' }] } });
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
  const report = async (
    operationId: string,
    payload: object,
    actorUserId = binding.userId,
    organizationId = binding.organizationId,
  ) => {
    const operation = {
      operationId,
      kind: JOB_VISIT_OUTCOME_KIND,
      capturedAt: '2026-12-24T12:00:00.000Z',
      sentAt: '2026-12-24T12:00:00.000Z',
      organizationId,
      actorUserId,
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
  expect(await report(first, { outcome: 'done' }, second)).toEqual({ code: 'forbidden' });
  expect(await report(first, { outcome: 'done' }, binding.userId, third)).toEqual({ code: 'forbidden' });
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
  await network(true, '&blocked=changed');
  expect(await report(second, { outcome: 'done' })).toEqual({ code: 'version_conflict' });
  await network(true);
  expect(await report(second, { outcome: 'done' })).toEqual({ code: 'accepted' });
  expect(await state()).toBe('execution_complete');
  expect(await report(third, { outcome: 'done' })).toEqual({ code: 'office_changed' });
  expect(await (await fetch(`${supabaseOf('test').url}/stand-in/outcomes`)).json()).toEqual({
    taken: ['partial', 'done'],
  });
  const list = async () => (await fetch(`${supabaseOf('test').url}/stand-in/outcomes`)).json();
  await phoneOf('zweibetriebe');
  expect(await list()).toEqual({ taken: [] });
  await phoneOf('funkloch');
  expect(await list()).toEqual({ taken: ['partial', 'done'] });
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

test('the stand-in rejects a foreign author, another organization and a revoked report job', async () => {
  await network(true);
  const { session, client } = await phoneOf('funkloch');
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  const { userId, organizationId } = binding;
  const capturedAt = '2026-12-24T11:00:00Z';
  const operationId = crypto.randomUUID();
  const payload = {
    authorId: userId,
    jobId: 'c0000000-0000-4000-8000-000000000001',
    artifactId: crypto.randomUUID(),
    revisionId: crypto.randomUUID(),
    title: 'Pumpe getauscht',
    content: { performedWork: 'Pumpe ersetzt.' },
    kind: 'work_report',
    visibility: 'internal_only',
    capturedAt,
    photos: [],
  };
  const operation = {
    kind: WORK_ARTIFACT_DRAFT_KIND,
    operationId,
    capturedAt,
    sentAt: capturedAt,
    actorUserId: userId,
    organizationId,
    payload,
  };
  const save = async (change: Record<string, unknown>, outcome: string, code = outcome) => {
    const reply = await client.request(
      binding,
      {
        path: FIELD_SYNC_OPERATIONS_PATH,
        method: 'POST',
        body: JSON.stringify({ operations: [{ ...operation, ...change }] }),
      },
      z.unknown(),
    );
    expect(reply).toMatchObject({
      value: { results: [{ operationId: change.operationId ?? operationId, outcome, code }] },
    });
  };
  await save({ payload: { ...payload, authorId: crypto.randomUUID() } }, 'retry', 'unauthenticated');
  await save({ actorUserId: crypto.randomUUID() }, 'retry', 'unauthenticated');
  await save({ organizationId: crypto.randomUUID() }, 'rejected', 'organization_mismatch');
  await save({}, 'accepted');
  await save({}, 'replayed');
  await save(
    { payload: { ...payload, photos: [{ documentId: crypto.randomUUID(), linkId: crypto.randomUUID() }] } },
    'rejected',
    'idempotency_conflict',
  );
  await network(true, '&revoked=true');
  await save({}, 'replayed');
  await save({ operationId: crypto.randomUUID() }, 'rejected', 'forbidden');
});

function photoRegistration() {
  const userId = crypto.randomUUID(),
    organizationId = crypto.randomUUID(),
    jobId = crypto.randomUUID(),
    documentId = crypto.randomUUID();
  let assigned = true;
  const reports = createStandInReports(
    'https://example.test',
    { userId, organizationId },
    () => assigned,
    new Map(),
  );
  const ticket = () => reports.ticket({ jobId, documentId, contentType: 'image/jpeg', sizeBytes: 3 });
  const upload = () => reports.store(documentId, new Uint8Array([0xff, 0xd8, 0xff]));
  const state = () => reports.stateOf(documentId)?.state;
  const capturedAt = '2026-12-24T11:00:00Z';
  const register = (uploaderId: string, changes: { fileName?: string; jobId?: string } = {}) =>
    reports.take({
      operations: [
        {
          kind: DOCUMENT_REGISTER_KIND,
          operationId: documentId,
          capturedAt,
          sentAt: capturedAt,
          organizationId,
          payload: { documentId, jobId, uploaderId, fileName: 'Foto.jpg', ...changes },
        },
      ],
    }).results[0];
  ticket();
  return {
    ticket,
    state,
    upload,
    register,
    userId,
    assign: (value: boolean) => {
      assigned = value;
    },
  };
}

test('a ticket renewal preserves uploaded bytes and cannot replace a registered photo', () => {
  const { ticket, state, upload, register, userId, assign } = photoRegistration();
  upload();
  ticket();
  expect(state()).toBe('uploaded');
  expect(register(crypto.randomUUID())).toMatchObject({ outcome: 'retry', code: 'unauthenticated' });
  expect(register(userId)?.code).toBe('accepted');
  for (const assigned of [true, false]) {
    assign(assigned);
    expect(register(userId, { fileName: ' Foto.jpg ' })?.code).toBe('replayed');
    expect(register(userId, { fileName: 'Neu.jpg' })?.code).toBe('idempotency_conflict');
    expect(register(userId, { jobId: crypto.randomUUID() })?.code).toBe('idempotency_conflict');
    expect(ticket()).toMatchObject({ outcome: 'rejected', code: 'idempotency_conflict' });
    expect(state()).toBe('registered');
  }
});

test('a refused registration discards staged bytes even if the assignment returns', () => {
  const { state, upload, register, userId, assign } = photoRegistration();
  upload();
  assign(false);
  expect(register(userId)?.code).toBe('forbidden');
  assign(true);
  expect([state(), register(userId)?.code]).toEqual(['reserved', 'upload_missing']);
  upload();
  expect(register(userId)?.code).toBe('accepted');
});

test('the first registration fixes the name and job even if bytes are still missing', () => {
  const { upload, register, userId } = photoRegistration();
  expect(register(userId)?.code).toBe('upload_missing');
  upload();
  expect(register(userId, { fileName: 'Neu.jpg' })?.code).toBe('idempotency_conflict');
  expect(register(userId, { jobId: crypto.randomUUID() })?.code).toBe('idempotency_conflict');
  expect(register(userId)?.code).toBe('accepted');
});

test('a coworker cannot read or renew the first employee’s photo ticket', async () => {
  await network(true);
  const documentId = crypto.randomUUID();
  const ticket = {
    path: '/api/field-sync/v1/uploads',
    method: 'POST',
    body: JSON.stringify({
      jobId: 'c0000000-0000-4000-8000-000000000001',
      documentId,
      contentType: 'image/jpeg',
      sizeBytes: 3,
    }),
  } as const;
  const first = await phoneOf('funkloch');
  const second = await phoneOf('zweibetriebe');
  const owner = first.session.binding();
  const coworker = second.session.binding();
  if (!owner || !coworker) throw new Error('No session');
  expect(owner.organizationId).toBe(coworker.organizationId);
  expect(await first.client.request(owner, ticket, z.unknown())).toMatchObject({ kind: 'ok' });
  const denied = { kind: 'refused', status: 403, verdict: FORBIDDEN };
  expect(
    await second.client.request(coworker, { path: `${ticket.path}/${documentId}` }, z.unknown()),
  ).toMatchObject(denied);
  expect(await second.client.request(coworker, ticket, z.unknown())).toMatchObject(denied);
});
