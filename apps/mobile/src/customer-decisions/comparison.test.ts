import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { fieldArtifactSchema, type FieldArtifact } from '@werkflow/contracts/field-artifact';
import { anna, quiet } from '../photos/fixtures';
import { meOf, OTHER_ORGANIZATION } from '../session/fixtures';
import { app } from '../visit-outcome/fixtures';
import { canCompare } from './rules';
import { mayReviewAgain } from './comparison';
import { differences } from './facts';
import { ANSWER, PNG, waitingDecision } from './fixtures';

beforeEach(() => void setSystemTime(new Date('2026-12-27T09:30:01.123Z')));
afterEach(() => void setSystemTime());

for (const [code, allowed] of [
  ['version_conflict', true],
  ['office_changed', true],
  ['idempotency_conflict', true],
  ['invalid', false],
  ['not_found', false],
  ['forbidden', false],
  ['deciding', false],
  ['future', false],
  [null, false],
] as const)
  test(`comparison eligibility for ${code}`, () => expect(canCompare(code)).toBe(allowed));

async function refused(change: boolean | 'void' = true, ink = true) {
  const running = await waitingDecision(false, ink);
  const { wire, reports, id, office } = running;
  if (change) wire.changeRevision = change;
  else
    wire.intercept = ({ step }) => {
      if (step === 'decision') office.change(id);
    };
  await reports.send();
  delete wire.intercept;
  expect(await reports.decisions.status(id)).toMatchObject({ progress: 'office_changed' });
  return running;
}

async function opened({ decisions, id }: Pick<Awaited<ReturnType<typeof refused>>, 'decisions' | 'id'>) {
  const result = await decisions.compare(id);
  if (typeof result === 'string') throw new Error(result);
  return result;
}

test('restart, new answer, full disk and double tap keep the visit behind exactly one replacement', async () => {
  const first = await refused();
  const { phone, id, wire, office, steps } = first;
  const visit = await first.report();
  first.session.setForeground(false);
  const next = app(phone);
  await next.signIn('anna');
  const { decisions } = next.reports;
  const view = await opened({ decisions, id });
  expect(view.signed).toBe(true);
  if (!view.latest) throw new Error('Missing current version');
  expect(differences(view.previous, view.latest)).toEqual([
    { label: 'Ausgeführte Arbeiten', before: 'Reparatur', after: 'Ventil und Dichtung ersetzt' },
  ]);
  const fresh = view.preview?.capture({ ...ANSWER, reason: 'Neu' }, PNG);
  if (!fresh) throw new Error('Expected review');
  expect(fresh.operationId).not.toBe(first.capture.operationId);
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('INSERT INTO customer_decisions')) throw new Error('full disk');
  };
  expect(await fresh.save()).toBe('not_saved');
  expect(await decisions.status(id)).toMatchObject({ operationId: first.capture.operationId });
  expect(next.reported()).toEqual([]);
  phone.database.phone.meddle = () => undefined;
  wire.intercept = ({ step }) => (step === 'ticket' ? new Response(null, { status: 503 }) : undefined);
  expect(await Promise.all([fresh.save(), fresh.save()])).toEqual(['on_device', 'not_saved']);
  await quiet();
  expect(await view.office()).toBe(false);
  expect(next.reported()).toEqual([]);
  expect(await decisions.status(id)).toMatchObject({
    operationId: fresh.operationId,
    revisionId: view.latest.revisionId,
  });
  expect(await next.device.use((db) => db.first('SELECT draft FROM customer_decisions'))).toEqual({
    draft: JSON.stringify(view.latest),
  });
  next.session.setForeground(false);
  delete wire.intercept;
  const last = app(phone);
  await last.signIn('anna');
  expect(last.reported()).toEqual([[visit, 'done']]);
  expect(office.arrived()).toMatchObject({ decisions: 1, signatures: 1, signedChanges: 1 });
  expect(steps().filter((step) => step === 'draft')).toHaveLength(1);
  expect(wire.requests.find((item) => item.step === 'decision')?.operation?.payload).toMatchObject({
    reason: 'Neu',
    revisionId: view.latest.revisionId,
  });
  expect(await last.reports.decisions.status(id)).toBeNull();
});

test('a voided revision only offers the office and releases the visit once', async () => {
  const running = await refused('void', false);
  const visit = await running.report();
  const view = await opened(running);
  expect(view.latest).toBeNull();
  expect(view.signed).toBe(false);
  expect(view.preview).toBeNull();
  expect(await Promise.all([view.office(), view.office()])).toEqual([true, false]);
  await quiet();
  expect(running.reported()).toEqual([[visit, 'done']]);
  expect(await running.unsent.count(anna)).toEqual([]);
});

test('a final refusal after registration discards just that unused upload, and an unanswered discard is retryable', async () => {
  const running = await refused(false);
  const { wire, office, steps, decisions, id } = running;
  expect(office.arrived().signatures).toBe(1);
  const view = await opened(running);
  wire.intercept = ({ step }) => (step === 'discard' ? new Response(null, { status: 503 }) : undefined);
  expect(await view.office()).toBe(false);
  expect(await decisions.status(id)).toMatchObject({ progress: 'office_changed' });
  delete wire.intercept;
  expect(await view.office()).toBe(true);
  expect(steps().slice(-2)).toEqual(['discard', 'discard']);
  expect(office.arrived().signatures).toBe(0);
  expect(await decisions.status(id)).toBeNull();
});

test('a missing receipt is never eligible for comparison or signature cleanup', async () => {
  const { wire, reports, id, decisions, office, steps } = await waitingDecision();
  wire.intercept = ({ step }, deliver) => {
    if (step === 'decision') {
      deliver();
      throw new Error('lost receipt');
    }
  };
  await reports.send();
  expect(await decisions.compare(id)).toBe('failed');
  expect(steps().at(-1)).toBe('decision');
  expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
});

test('offline, malformed or wrong report reads retain the answer, and access loss seals it', async () => {
  const running = await refused();
  const { phone, wire, decisions, id, office, preview } = running;
  phone.server.away = true;
  expect(await decisions.compare(id)).toBe('offline');
  phone.server.away = false;
  for (const response of [
    {},
    { ...office.current(preview.draft.jobId, id), artifactId: crypto.randomUUID() },
  ]) {
    wire.intercept = ({ step }) => (step === 'current' ? Response.json(response) : undefined);
    expect(await decisions.compare(id)).toBe('failed');
  }
  delete wire.intercept;
  const view = await opened(running);
  wire.intercept = ({ step }) =>
    step === 'current'
      ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
      : undefined;
  expect(await decisions.compare(id)).toBe('failed');
  expect(await decisions.status(id)).toMatchObject({ edit: 'forbidden' });
  expect(await view.office()).toBe(false);
  expect(running.reports.state().waiting[0]).toMatchObject({ title: '', answer: null, refusal: 'forbidden' });
});

for (const who of ['person', 'organization'])
  test(`a different ${who} cannot see or settle the opened comparison`, async () => {
    const running = await refused();
    const { session, signIn, decisions, id, steps } = running;
    const view = await opened(running);
    const binding = session.binding();
    if (!binding) throw new Error('No binding');
    if (who === 'person') {
      session.signOutHere();
      await quiet();
      await signIn('ben');
    } else session.choose(binding, meOf(anna.userId, OTHER_ORGANIZATION));
    expect(view.preview?.capture(ANSWER, PNG)).toBeNull();
    expect(await view.office()).toBe(false);
    expect(await decisions.compare(id)).toBe('failed');
    expect(steps().filter((step) => step === 'current')).toHaveLength(1);
  });

// Golden sample for the server revision in customer_decisions.draft. Existing draft samples stay unchanged.
const snapshot: FieldArtifact = {
  artifactId: '10000000-0000-4000-8000-000000000001',
  revisionId: '10000000-0000-4000-8000-000000000002',
  revisionNumber: 2,
  capturedAt: '2026-12-27T09:30:00Z',
  title: 'Regiearbeit',
  summary: null,
  customerStatement: null,
  requiresCustomerResponse: true,
  requiresSignature: false,
  decision: null,
  attachments: [
    { documentId: '10000000-0000-4000-8000-000000000003', name: 'Test.jpg', kind: 'supporting_evidence' },
  ],
  content: {
    kind: 'change_work',
    changeDescription: 'Leitung',
    changeReason: 'Schaden',
    requestedByContext: 'Bauleitung',
    expectedLaborMinutes: null,
    actualLaborMinutes: 0,
    expectedMaterialSummary: null,
    actualMaterialSummary: null,
    authorizationState: 'requested',
    authorizedBy: null,
    authorizationChannel: null,
    authorizedOn: null,
    priceBasis: 'agreed_price',
    scheduleImpact: null,
  },
};

test('a stored second revision compares billing basis, requirements and document identity even for identical names', () => {
  const draft = fieldArtifactSchema.parse(snapshot);
  if (draft.content.kind !== 'change_work') throw new Error('Missing change');
  const changed = {
    ...draft,
    requiresCustomerResponse: false,
    requiresSignature: true,
    content: { ...draft.content, priceBasis: 'time_and_material' as const },
    attachments: draft.attachments.map((item) => ({ ...item, documentId: crypto.randomUUID() })),
  };
  expect(differences(draft, changed).map((item) => item.label)).toEqual([
    'Abrechnung',
    'Kundenentscheidung erforderlich',
    'Unterschrift erforderlich',
    'Foto ersetzt',
  ]);
  expect(differences(draft, { ...draft, attachments: [] })).toEqual([
    { label: 'Foto entfernt', before: 'Test.jpg' },
  ]);
  const empty = { ...draft, attachments: [] };
  expect(differences(empty, draft)).toEqual([{ label: 'Foto hinzugefügt', after: 'Test.jpg' }]);
  const proof = {
    ...draft,
    attachments: draft.attachments.map((item) => ({ ...item, kind: 'closure_proof' as const })),
  };
  expect(differences(draft, proof)).toEqual([
    { label: 'Test.jpg', before: 'Nachweis', after: 'Abschlussnachweis' },
  ]);
  const both = { ...draft, attachments: [...draft.attachments, ...proof.attachments] };
  expect(differences(both, both)).toEqual([]);
  expect(differences(both, { ...both, attachments: both.attachments.toReversed() })).toEqual([]);
  const roles = 'Abschlussnachweis, Nachweis';
  expect(differences(both, proof)).toEqual([
    { label: 'Test.jpg', before: roles, after: 'Abschlussnachweis' },
  ]);
  expect(differences(draft, both)).toEqual([{ label: 'Test.jpg', before: 'Nachweis', after: roles }]);
  expect(differences(both, empty)).toEqual([{ label: 'Foto entfernt', before: 'Test.jpg' }]);
  expect(differences(empty, both)).toEqual([{ label: 'Foto hinzugefügt', after: 'Test.jpg' }]);
  const replaced = (from: typeof draft) => ({
    ...from,
    attachments: from.attachments.map((item) => ({ ...item, documentId: 'another-document' })),
  });
  expect(differences(draft, replaced(proof))).toEqual([
    { label: 'Foto ersetzt', before: 'Test.jpg · Nachweis', after: 'Test.jpg · Abschlussnachweis' },
  ]);
  expect(differences(draft, replaced(draft))).toEqual([
    { label: 'Foto ersetzt', before: 'Test.jpg', after: 'Test.jpg' },
  ]);
  const pdf = {
    ...draft,
    attachments: draft.attachments.map((item) => ({ ...item, name: 'Prüfprotokoll.pdf' })),
  };
  expect(differences(empty, pdf)).toEqual([{ label: 'Anhang hinzugefügt', after: 'Prüfprotokoll.pdf' }]);
  expect(differences(pdf, empty)).toEqual([{ label: 'Anhang entfernt', before: 'Prüfprotokoll.pdf' }]);
});

for (const [current, yes] of [
  [null, false],
  [snapshot, true],
  [{ ...snapshot, decision: 'customer_acknowledged' }, false],
  [{ ...snapshot, revisionId: 'same' }, false],
] as const)
  test(`a new decision needs a different, undecided, live revision (${current?.decision ?? current?.revisionId ?? 'void'})`, () =>
    expect(mayReviewAgain('same', current)).toBe(yes));

test('a stopped draft and its photo leave together only after confirmation, even when the disk fills', async () => {
  const running = await waitingDecision(true);
  const { wire, phone, reports, id, office, device } = running;
  wire.intercept = ({ step, operation }, deliver) => {
    if (step === 'draft') {
      deliver();
      office.change(id);
      return Response.json({
        results: [{ operationId: operation?.operationId, outcome: 'rejected', code: 'idempotency_conflict' }],
      });
    }
  };
  await reports.send();
  const view = await opened(running);
  expect(view.latest?.attachments).toHaveLength(1);
  phone.database.phone.meddle = (sql) => {
    if (sql.startsWith('DELETE FROM customer_decisions')) throw new Error('full');
  };
  expect(await view.office()).toBe(false);
  phone.database.phone.meddle = () => undefined;
  await reports.refresh();
  expect(reports.state().reports?.[0]?.photos).toHaveLength(1);
  expect(await view.office()).toBe(true);
  expect(reports.state().reports).toEqual([]);
  expect(await device.use((db) => db.first('SELECT * FROM photos'))).toBeNull();
  expect(office.arrived().photos).toBe(1);
  expect(running.steps()).not.toContain('discard');
});

test('a second conflict compares the frozen server snapshot after restart and never sends another draft', async () => {
  const running = await refused();
  const { wire, office, phone, session, id, steps } = running;
  const first = await opened(running);
  if (!first.latest) throw new Error('Missing revision');
  office.change(id);
  expect(await first.preview?.capture(ANSWER, PNG)?.save()).toBe('on_device');
  await quiet();
  session.setForeground(false);
  const restarted = app(phone);
  await restarted.signIn('anna');
  const second = await opened({ decisions: restarted.reports.decisions, id });
  expect(second.previous).toEqual(first.latest);
  expect(second.latest?.revisionId).not.toBe(first.latest.revisionId);
  expect(steps().filter((step) => step === 'draft')).toHaveLength(1);
  expect(wire.requests.filter((item) => item.step === 'ticket')).toHaveLength(2);
});

test('the saved registered refusal replays a lost discard receipt and never deletes a second document', async () => {
  const running = await refused(false);
  const { wire, device, id, phone, session, office } = running;
  expect(await device.use((db) => db.first('SELECT progress FROM customer_decisions'))).toEqual({
    progress: 'registered:office_changed',
  });
  const view = await opened(running);
  wire.intercept = ({ step }, deliver) => {
    if (step === 'discard') {
      deliver();
      throw new Error('lost receipt');
    }
  };
  expect(await view.office()).toBe(false);
  expect(office.arrived().signatures).toBe(0);
  session.setForeground(false);
  delete wire.intercept;
  const next = app(phone);
  await next.signIn('anna');
  expect(await (await opened({ decisions: next.reports.decisions, id })).office()).toBe(true);
  const sent = wire.requests.filter((item) => item.step === 'discard').map((item) => item.init?.body);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toBe(sent[0]);
});

for (const [stage, progress] of [
  ['draft', 'draft_sealed'],
  ['register', 'registering'],
  ['decision', 'deciding'],
] as const)
  test(`a conflict without a ${stage} receipt leaves the answer for replay, even after acceptance`, async () => {
    const { wire, office, reports, decisions, id, steps, report, reported } = await waitingDecision();
    wire.intercept = ({ step }, deliver) => {
      if (step === stage) {
        deliver();
        return Response.json({ outcome: 'conflict', code: 'version_conflict' }, { status: 409 });
      }
    };
    await reports.send();
    const visit = await report();
    expect(await decisions.compare(id)).toBe('failed');
    expect(await decisions.status(id)).toMatchObject({ progress });
    expect(reported()).toEqual([]);
    delete wire.intercept;
    await reports.send();
    await quiet();
    expect(await decisions.status(id)).toBeNull();
    expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
    expect(steps()).not.toContain('discard');
    expect(reported()).toEqual([[visit, 'done']]);
  });

test('the golden saved server revision survives restart and an answered successor allows only the office', async () => {
  const { wire, device, id, phone, session } = await refused();
  const frozen = { ...snapshot, artifactId: id };
  await device.use((db) =>
    db.run(
      "UPDATE customer_decisions SET draft=?, revision_id=?, payload=json_set(payload,'$.revisionId',?)",
      [JSON.stringify(frozen), snapshot.revisionId, snapshot.revisionId],
    ),
  );
  session.setForeground(false);
  wire.intercept = ({ step }) =>
    step === 'current'
      ? Response.json({
          ...frozen,
          revisionId: crypto.randomUUID(),
          revisionNumber: 3,
          decision: 'customer_acknowledged',
        })
      : undefined;
  const next = app(phone);
  await next.signIn('anna');
  const comparison = await opened({ decisions: next.reports.decisions, id });
  expect(comparison.previous).toEqual(frozen);
  expect(comparison.preview).toBeNull();
  expect(await comparison.office()).toBe(true);
});

test('loss of access on discard hides the old answer and leaves the server signature alone', async () => {
  const running = await refused(false);
  const view = await opened(running);
  running.wire.intercept = ({ step }) =>
    step === 'discard'
      ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
      : undefined;
  expect(await view.office()).toBe(false);
  expect(running.reports.state().waiting[0]).toMatchObject({ title: '', answer: null, refusal: 'forbidden' });
  expect(running.office.arrived().signatures).toBe(1);
});
