import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { DRAFT_NO_ACCESS_KEPT_MS } from '@werkflow/domain/draft-limits';
import { leavingWords } from '../messages';
import type { WorkKind } from '../outbox/unsent-work';
import { anna, ben, quiet } from '../photos/fixtures';
import { meOf, OTHER_ORGANIZATION } from '../session/fixtures';
import { app } from '../visit-outcome/fixtures';
import { ANSWER, PNG, previewing, waitingDecision, WORDING } from './fixtures';

const NOW = new Date('2026-12-27T09:30:01.123Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

test('handover names decisions and signatures without giving the next person access', async () => {
  const { reports, unsent, capture, session, id, decisions, phone, comeBack, signIn } = await previewing();
  const heard: (WorkKind[] | null)[] = [];
  const notice = unsent.watch(reports.subscribe, (kinds) => heard.push(kinds));
  expect(await capture.save()).toBe('on_device');
  await quiet();
  expect(heard.at(-1)).toEqual(['reports', 'decisions']);
  phone.server.reply = (what) => (what === 'POST uploads' ? 'cut' : undefined);
  phone.server.away = false;
  await comeBack();
  expect(heard.at(-1)).toEqual(['decisions']);
  const work = await unsent.count(anna);
  expect(work).toEqual([
    { kind: 'decisions', ids: [capture.operationId], here: 1, elsewhere: 0, sendable: 1 },
  ]);
  const words = leavingWords('handOver', {
    work,
    counts: { here: 0, elsewhere: 0 },
    tried: false,
    outdated: false,
    stopped: false,
  });
  expect(words.message).toContain('Kundenentscheidungen und Unterschriften');
  expect(words.propose).toBe('Jetzt senden');
  session.signOutHere();
  await quiet();
  expect(await decisions.status(id)).toBeNull();
  await signIn('ben');
  expect(reports.state().waiting).toEqual([]);
  expect(await unsent.held()).toEqual(['decisions']);
  expect(await unsent.count(ben)).toEqual([]);
  expect(await decisions.status(id)).toBeNull();
  expect(await decisions.reopen(id, capture.operationId)).toBe(false);
  session.signOutHere();
  await quiet();
  await signIn('anna');
  expect(await decisions.status(id)).toMatchObject({
    operationId: capture.operationId,
    progress: 'ticket',
  });
  notice.end();
});

test('an organization switch invalidates the opening preview and holds work in its own organization', async () => {
  const { open, unsent, capture, session, id, decisions } = await previewing();
  const first = session.binding();
  if (!first) throw new Error('No session');
  const elsewhere = { ...anna, organizationId: OTHER_ORGANIZATION };
  session.choose(first, meOf(anna.userId, OTHER_ORGANIZATION));
  expect(await capture.save()).toBe('not_saved');
  expect(await decisions.preview(open, WORDING)).toBeNull();
  const next = session.binding();
  if (!next) throw new Error('No session');
  session.choose(next, meOf(anna.userId));
  await quiet();
  expect(await capture.save()).toBe('not_saved');
  expect(await unsent.held()).toEqual(['reports']);
  const fresh = (await decisions.preview(open, WORDING))?.capture(ANSWER, PNG);
  if (!fresh) throw new Error('No new preview');
  expect(await fresh.save()).toBe('on_device');
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  session.choose(binding, meOf(anna.userId, OTHER_ORGANIZATION));
  await quiet();
  expect(await decisions.reopen(id, fresh.operationId)).toBe(false);
  expect(await unsent.count(elsewhere)).toContainEqual({
    kind: 'decisions',
    ids: [fresh.operationId],
    here: 0,
    elsewhere: 1,
    sendable: 0,
  });
  expect(await decisions.status(id)).toBeNull();
});

test('a blocked version stops capture even across an unblock and keeps committed work', async () => {
  const { session, capture, decisions, id, open, unsent, phone, comeBack } = await previewing();
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  session.checked(binding, 'outdated');
  expect(await decisions.preview(open, WORDING)).toBeNull();
  session.checked(binding, meOf(anna.userId));
  await quiet();
  expect(await capture.save()).toBe('not_saved');
  const fresh = await decisions.preview(open, WORDING);
  const saved = fresh?.capture(
    { decision: 'customer_acknowledged', signer: { name: 'Test', relationship: 'Mieter' } },
    null,
  );
  expect(await saved?.save()).toBe('on_device');
  session.checked(binding, 'outdated');
  phone.server.away = false;
  await comeBack();
  expect(await decisions.reopen(id, saved?.operationId ?? '')).toBe(false);
  expect(await unsent.held()).toEqual(['reports', 'decisions']);
  expect(phone.server.envelopes).toEqual([]);
});

for (const stage of ['local', 'after acceptance', 'photo refused'])
  test(`lost access ${stage} holds the evidence seven days and then deletes it for any user`, async () => {
    const { client, device, session, phone, capture, comeBack, unsent, decisions, id } = await previewing(
      stage === 'photo refused',
    );
    expect(await capture.save()).toBe('on_device');
    if (stage === 'after acceptance')
      phone.server.reply = (what) => (what === 'POST uploads' ? 'cut' : undefined);
    if (stage === 'photo refused')
      phone.server.reply = (what) =>
        what === 'POST uploads'
          ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
          : undefined;
    phone.server.away = false;
    if (stage !== 'local') await comeBack();
    if (stage === 'after acceptance') expect(await unsent.held()).toEqual(['decisions']);
    if (stage !== 'photo refused') {
      phone.server.members.delete(anna.userId);
      phone.database.phone.meddle = (sql) => {
        if (sql.startsWith('UPDATE customer_decisions')) throw new Error('disk full');
      };
      await client.checkAccess();
      expect(session.state()).toMatchObject({ status: 'signedOut', reason: 'no_membership' });
      await quiet();
      expect(await phone.database.parts.readRefusals()).toContain(anna.userId);
      phone.database.phone.meddle = () => undefined;
    } else {
      expect(await decisions.status(id)).toMatchObject({ edit: 'forbidden' });
      expect(await decisions.reopen(id, capture.operationId)).toBe(false);
      session.signOutHere();
    }
    await quiet();
    expect(await unsent.held()).toContain('decisions');
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS - 1));
    const next = app(phone);
    await next.signIn('ben');
    expect(await next.unsent.held()).toContain('decisions');
    expect(await next.unsent.count(ben)).toEqual([]);
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
    await next.comeBack();
    expect(await next.unsent.held()).toEqual([]);
    expect(await device.use((db) => db.all('SELECT png FROM customer_decisions', []))).toEqual([]);
  });

for (const mode of ['cold start', 'signed out', 'outdated'])
  test(`lost work expires offline at seven days on ${mode}, without a send pass`, async () => {
    const { phone, device, session, unsent, report, capture, comeBack } = await previewing(true);
    await capture.save();
    await report();
    await device.revokeReports(anna);
    const binding = session.binding();
    if (!binding) throw new Error('No session');
    if (mode === 'outdated') session.checked(binding, 'outdated');
    else session.signOutHere();
    await quiet();
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS - 1));
    await comeBack();
    expect(await unsent.held()).toEqual(['reports', 'photos', 'decisions', 'outcomes']);
    expect(phone.disk.kept.size).toBe(1);
    setSystemTime(new Date(NOW.getTime() + DRAFT_NO_ACCESS_KEPT_MS));
    if (mode === 'cold start') {
      app(phone);
      await quiet();
    } else await comeBack();
    expect(await unsent.held()).toEqual([]);
    expect(phone.disk.kept.size).toBe(0);
  });

for (const cause of ['forbidden', 'membership'])
  test(`lost access after draft acceptance (${cause}) leaves only a redacted notice for its recorder`, async () => {
    const { reports, wire, id, open, session, signIn, device } = await waitingDecision();
    wire.intercept = ({ step }) =>
      step === 'ticket'
        ? cause === 'forbidden'
          ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
          : new Response(null, { status: 503 })
        : undefined;
    await reports.send();
    if (cause === 'membership') {
      await device.revokeReports(anna);
      await reports.refresh();
    }
    const notice = [
      {
        reportId: id,
        jobId: open.jobId,
        title: '',
        answer: null,
        refusal: 'forbidden' as const,
        canResend: false,
      },
    ];
    expect(reports.state().waiting).toEqual(notice);
    expect(reports.state().arrived).toEqual([]);
    expect(await reports.resend(id)).toBe(false);
    session.signOutHere();
    await quiet();
    await signIn('ben');
    expect(reports.state().waiting).toEqual([]);
    session.signOutHere();
    await quiet();
    await signIn('anna');
    expect(reports.state().waiting).toEqual(notice);
  });
