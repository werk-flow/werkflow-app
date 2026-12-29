import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { anna, ben, JOB, quiet } from '../photos/fixtures';
import { meOf, OTHER_ORGANIZATION } from '../session/fixtures';
import { app, DONE } from '../visit-outcome/fixtures';
import { ANSWER, PNG, waitingDecision, WORDING } from './fixtures';

const NOW = new Date('2026-12-27T09:30:01.123Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

for (const stage of ['ticket', 'PUT', 'register', 'decision'] as const)
  for (const change of ['handover', 'organization', 'outdated'])
    test(`${change} during ${stage} leaves the evidence solely for the recorder's return`, async () => {
      const { wire, steps, office, reports, session, decisions, id, signIn, unsent, client } =
        await waitingDecision();
      const answered = Promise.withResolvers<Response>();
      let reply: Response | undefined;
      wire.intercept = ({ step }, deliver) => {
        if (step !== stage) return;
        reply = deliver();
        return answered.promise;
      };
      const sending = reports.send();
      await quiet();
      const binding = session.binding();
      if (!reply || !binding) throw new Error('No request');
      if (change === 'handover') session.signOutHere();
      else if (change === 'organization') session.choose(binding, meOf(anna.userId, OTHER_ORGANIZATION));
      else session.checked(binding, 'outdated');
      if (stage === 'PUT') expect(wire.requests.at(-1)?.init?.signal?.aborted).toBe(true);
      answered.resolve(reply);
      await sending;
      if (change === 'handover') {
        await signIn('ben');
        expect(await unsent.count(ben)).toEqual([]);
      }
      await quiet();
      expect(steps().at(-1)).toBe(stage);
      expect(await decisions.status(id)).toBeNull();
      expect(await unsent.held()).toEqual(['decisions']);
      delete wire.intercept;
      if (change === 'outdated') await client.checkAccess();
      else {
        session.signOutHere();
        await quiet();
        await signIn('anna');
      }
      await quiet();
      expect(office.arrived()).toMatchObject({ decisions: 1, signatures: 1 });
      expect(steps().filter((step) => step === 'PUT')).toHaveLength(1);
      expect(await unsent.held()).toEqual([]);
    });

for (const change of ['expiry', 'lost access'])
  for (const retry of [false, true])
    test(`${change} across ${retry ? 'token renewal' : 'token retrieval'} prevents dispatch`, async () => {
      const { wire, reports, steps, session, id, device, decisions, unsent, capture } =
        await waitingDecision();
      const token = session.accessToken;
      let changed = false;
      wire.intercept = ({ step }) => {
        if (retry && step === 'decision')
          return Response.json({ outcome: 'retry', code: 'unauthenticated' }, { status: 401 });
      };
      session.accessToken = async (binding, refused) => {
        if (!changed && steps().at(-1) === (retry ? 'decision' : 'register') && !!refused === retry) {
          changed = true;
          if (change === 'expiry') setSystemTime(new Date('2027-01-03T09:30:01.124Z'));
          else await device.revokeReports(anna);
        }
        return token(binding);
      };
      await reports.send();
      expect(changed).toBe(true);
      expect(steps().filter((step) => step === 'decision')).toHaveLength(retry ? 1 : 0);
      expect(await decisions.status(id)).toMatchObject(
        change === 'expiry' ? { expired: true } : { edit: 'forbidden' },
      );
      expect(await unsent.count(anna)).toEqual([
        { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 0 },
      ]);
    });

test('a stalled PUT holds only its job and the receipt wakes its outcome after commit', async () => {
  const { phone, reports, wire, report, reported, endClock, office, visitOutcomes, device } =
    await waitingDecision();
  const waiting = Promise.withResolvers<void>();
  wire.intercept = async ({ step }, deliver) => {
    if (step === 'PUT') await waiting.promise;
    return deliver();
  };
  const sending = reports.send();
  await quiet();
  expect(wire.requests.at(-1)?.step).toBe('PUT');
  await endClock();
  const same = await report();
  const other = await report({ ...DONE, jobId: crypto.randomUUID() });
  expect(phone.server.envelopes[0]?.kind).toBe(TIME_TRANSITION_KIND);
  expect(reported()).toEqual([[other, 'done']]);
  expect(visitOutcomes.state().outcomes?.[0]?.ahead).toEqual([{ what: 'decisions', stopped: false }]);
  let committed = false;
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('DELETE FROM customer_decisions')) committed = true;
    if (committed && sql === 'COMMIT') throw new Error('disk full');
  };
  waiting.resolve();
  await sending;
  await quiet();
  expect(committed).toBe(true);
  expect(office.arrived().decisions).toBe(1);
  expect(reported()).toEqual([[other, 'done']]);
  phone.database.phone.meddle = () => undefined;
  expect(await device.use((db) => db.first('SELECT progress FROM customer_decisions'))).toEqual({
    progress: 'deciding',
  });
  await reports.refresh();
  await quiet();
  expect(wire.requests.filter((item) => item.step === 'decision')).toHaveLength(1);
  await reports.send();
  await quiet();
  expect(office.arrived().decisions).toBe(1);
  expect(reported()).toEqual([
    [other, 'done'],
    [same, 'done'],
  ]);
});

test('the handover send waits for the outcome released by the receipt', async () => {
  const { phone, report, reported, send, unsent } = await waitingDecision();
  phone.server.away = true;
  const id = await report();
  phone.server.away = false;
  await send();
  expect(await unsent.count(anna)).toEqual([]);
  expect(reported()).toEqual([[id, 'done']]);
});

for (const stage of ['photo ticket', 'state'] as const)
  for (const retry of [false, true])
    test(`ordinary photo: losing access during token ${retry ? 'renewal' : 'retrieval'} stops ${stage}`, async () => {
      const { session, device, reports, wire, steps, decisions, id } = await waitingDecision(true);
      if (stage === 'state') {
        wire.intercept = ({ step }) => {
          if (step === 'photo PUT') throw new Error('cut');
        };
        await reports.send();
      }
      const before = steps().length;
      wire.intercept = ({ step }) => {
        if (retry && step === stage)
          return Response.json({ outcome: 'retry', code: 'unauthenticated' }, { status: 401 });
      };
      const token = session.accessToken;
      session.accessToken = async (binding, refused) => {
        if (!!refused === retry) await device.revokeReports(anna);
        return token(binding);
      };
      await reports.send();
      expect(steps().slice(before)).toEqual(retry ? [stage] : []);
      expect(await decisions.status(id)).toMatchObject({ edit: 'forbidden' });
    });

for (const [step, progress] of [
  ['draft', 'draft_accepted'],
  ['ticket', 'ticket'],
  ['PUT', 'uploading'],
  ['register', 'registering'],
  ['decision', 'deciding'],
] as const)
  test(`only the recorder in the same organization can resume expired ${progress} evidence without its draft`, async () => {
    const { phone, session, report, wire, office, id, steps, capture } = await waitingDecision();
    phone.server.away = true;
    const visit = await report();
    session.signOutHere();
    await quiet();
    setSystemTime(new Date('2027-01-03T09:30:01.122Z'));
    phone.server.away = false;
    wire.intercept = (request, deliver) => {
      if (request.step !== step) return;
      const receipt = deliver();
      setSystemTime(new Date('2027-01-03T09:30:01.124Z'));
      if (step !== 'draft') throw new Error('lost reply');
      return receipt;
    };
    const next = app(phone);
    await next.signIn('anna');
    const before = steps();
    delete wire.intercept;
    await next.send();
    expect(steps()).toEqual(before);
    expect(next.reported()).toEqual([]);
    expect(await next.reports.decisions.status(id)).toMatchObject({ progress, expired: true });
    const binding = next.session.binding();
    if (!binding) throw new Error('No binding');
    next.session.choose(binding, meOf(anna.userId, OTHER_ORGANIZATION));
    expect(await next.reports.resend(id)).toBe(false);
    next.session.signOutHere();
    await next.signIn('ben');
    expect(await next.reports.resend(id)).toBe(false);
    next.session.signOutHere();
    await next.signIn('anna');
    expect(steps()).toEqual(before);
    const status = await next.reports.decisions.status(id);
    expect(await next.reports.resend(id)).toBe(true);
    expect(status).toMatchObject({ canResend: true });
    await quiet();
    expect(await next.reports.decisions.status(id)).toBeNull();
    expect(steps().filter((step) => step === 'draft')).toHaveLength(1);
    expect(steps().filter((step) => step === 'PUT')).toHaveLength(1);
    expect(wire.requests.at(-1)?.operation).toMatchObject({
      operationId: capture.operationId,
      capturedAt: NOW.toISOString(),
    });
    expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
    expect(next.reported()).toEqual([[visit, 'done']]);
  });

for (const reason of ['still current', 'conflict', 'lost access'])
  test(`a detached decision cannot be renewed when ${reason}`, async () => {
    const { wire, reports, decisions, device, id, steps } = await waitingDecision();
    wire.intercept = ({ step }) => {
      if (step === 'ticket' && reason !== 'conflict') return new Response(null, { status: 503 });
    };
    wire.changeRevision = reason === 'conflict';
    await reports.send();
    if (reason === 'lost access') await device.revokeReports(anna);
    if (reason !== 'still current') setSystemTime(new Date('2027-01-03T09:30:01.124Z'));
    const before = steps();
    expect(await decisions.status(id)).toMatchObject({
      canResend: false,
      expired: reason !== 'still current',
    });
    expect(await reports.resend(id)).toBe(false);
    expect(steps()).toEqual(before);
  });

async function twoReports(signSecond: boolean) {
  const first = await waitingDecision();
  const { phone, reports, open } = first;
  phone.server.away = true;
  const second = reports.start({ jobLabel: 'B', jobId: JOB, startedAt: null });
  if (!second) throw new Error('Missing second draft');
  second.form.texts = open.form.texts;
  if (signSecond) {
    second.form.visibility = 'customer_facing';
    await reports.write(second);
    const preview = await reports.decisions.preview(second, WORDING);
    expect(await preview?.capture(ANSWER, PNG)?.save()).toBe('on_device');
  } else expect(await reports.finish(second)).toBe(true);
  await quiet();
  return first;
}

for (const trigger of ['resend', 'handover', 'refresh'])
  test(`during a slow second draft, ${trigger} ${trigger === 'refresh' ? 'leaves' : 'retries'} the failed ticket`, async () => {
    const { reports, wire, id, steps, decisions, phone, send, office, signIn, session } =
      await twoReports(false);
    session.signOutHere();
    await quiet();
    setSystemTime(new Date('2027-01-03T09:30:00Z'));
    phone.server.away = false;
    const held = Promise.withResolvers<void>();
    let drafts = 0;
    wire.intercept = ({ step }, deliver) => {
      if (step === 'ticket') return new Response(null, { status: 503 });
      if (step === 'draft' && ++drafts === 2) return held.promise.then(deliver);
    };
    await signIn('anna');
    expect(drafts).toBe(2);
    expect(await decisions.status(id)).toMatchObject({ progress: 'ticket' });
    delete wire.intercept;
    if (trigger === 'resend') {
      setSystemTime(new Date('2027-01-03T09:30:02Z'));
      expect(await decisions.status(id)).toMatchObject({ canResend: true });
      expect(await reports.resend(id)).toBe(true);
    }
    const waiting = trigger === 'handover' ? send() : reports.refresh();
    held.resolve();
    await waiting;
    await quiet();
    expect(steps().filter((step) => step === 'ticket')).toHaveLength(trigger === 'refresh' ? 1 : 2);
    expect(office.arrived().decisions).toBe(trigger === 'refresh' ? 0 : 1);
  });

test('a handover after one failed decision retries it and shares the still-running second ticket', async () => {
  const { phone, reports, wire, steps, send, office } = await twoReports(true);
  phone.server.away = false;
  const unavailable = () => new Response(null, { status: 503 });
  wire.intercept = ({ step }) => (step === 'ticket' ? unavailable() : undefined);
  await reports.send();
  const before = steps().length;
  const held = Promise.withResolvers<Response>();
  let tickets = 0;
  wire.intercept = ({ step }) => {
    if (step === 'ticket') return ++tickets === 1 ? unavailable() : held.promise;
  };
  const first = reports.send();
  await quiet();
  expect(tickets).toBe(2);
  delete wire.intercept;
  const handover = send();
  held.resolve(unavailable());
  await Promise.all([first, handover]);
  expect(steps().slice(before)).toEqual(['ticket', 'ticket', 'ticket', 'PUT', 'register', 'decision']);
  const ticketsSent = wire.requests
    .slice(before)
    .filter(({ step }) => step === 'ticket')
    .map(({ init }) => init?.body);
  expect(ticketsSent).toHaveLength(3);
  expect(ticketsSent[2]).toBe(ticketsSent[0]);
  expect(ticketsSent[2]).not.toBe(ticketsSent[1]);
  expect(office.arrived().decisions).toBe(1);
});

test('renewal during a ticket request lets the same attempt finish the decision and visit', async () => {
  const { phone, report, session, signIn, steps, reports, id, wire, office, reported } =
    await waitingDecision();
  phone.server.away = true;
  const visit = await report();
  session.signOutHere();
  await quiet();
  setSystemTime(new Date('2027-01-03T09:30:00Z'));
  phone.server.away = false;
  const ticket = Promise.withResolvers<void>();
  wire.intercept = ({ step }, deliver) => (step === 'ticket' ? ticket.promise.then(deliver) : undefined);
  await signIn('anna');
  expect(steps()).toEqual(['draft', 'ticket']);
  setSystemTime(new Date('2027-01-03T09:30:02Z'));
  expect(await reports.resend(id)).toBe(true);
  ticket.resolve();
  await quiet();
  expect(steps()).toEqual(['draft', 'ticket', 'PUT', 'register', 'decision']);
  expect(office.arrived().decisions).toBe(1);
  expect(reported()).toEqual([[visit, 'done']]);
});
