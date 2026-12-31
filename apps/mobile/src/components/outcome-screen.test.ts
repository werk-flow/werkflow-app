import { COMPARE_FAILED } from '../comparison-messages';
import { afterEach, beforeEach, expect, mock, setSystemTime, test } from 'bun:test';
import { act, createElement, Fragment, useRef, type ReactNode } from 'react';
import { previewing, waitingDecision } from '../customer-decisions/fixtures';
import { textHost, buttons, confirm, tap, tell, words } from './fixtures';
import { renderToStaticMarkup } from 'react-dom/server';
import { settled } from '../session/fixtures';
import { packOf } from '../store/fixtures';
import { quiet } from '../photos/fixtures';
import type { OpenReport, ReportsState } from '../reports/reports';
import { app, DONE, NOT_POSSIBLE, PARTIAL } from '../visit-outcome/fixtures';
import type { NewOutcome, StoredOutcome } from '../visit-outcome/outcome-store';

const { jobId } = DONE;
const held: StoredOutcome = {
  jobId,
  operationId: 'refused',
  report: DONE,
  state: 'stopped',
  capturedAt: '2026-12-24T11:00:00Z',
  since: '2026-12-24T11:00:00Z',
  reason: 'completion_blocked',
  gates: ['open_required_instructions'],
  ahead: [],
};
let packState: 'open' | 'cached' | 'stale' | 'handed_over' | 'offline' | 'failed' | 'gone' | 'cancelled' =
  'offline';
let row: StoredOutcome | null = held;
let readFailed = false;
const reload = mock<(id: string) => Promise<void>>(async () => undefined);
const reopen = mock<(id: string, operation: string) => Promise<boolean>>(async () => false);
const remove = mock<(id: string) => Promise<boolean | 'sealed'>>(async () => 'sealed');
let arrived = false;
let awaitingPack = true;
let person = 'anna';
const refresh = mock(async () => undefined);
let assigned = false;
const openReport = mock<(id: string) => Promise<OpenReport | null>>(async () => null);
const resend = mock<(id: string) => Promise<boolean>>(async () => false);
let reportState: ReportsState | undefined;
let conflict: Awaited<ReturnType<typeof waitingDecision>> | undefined;
let failedAttachment: StoredOutcome | null = null;
const retry = mock(async () => undefined);
const navigation = mock<(path: string) => void>();
const press = mock((report: NewOutcome['report']) => ({ report }));
const save = mock<(entry: NewOutcome, replaces: string | null) => Promise<string>>(async () => 'not_saved');
const end = mock(async () => 'ended');
type Field = { initial: string; onChange: (value: string) => void };
let field: (Field & { instance: object }) | undefined;

afterEach(() => void setSystemTime());

beforeEach(() => {
  packState = 'offline';
  row = held;
  person = 'anna';
  awaitingPack = true;
  refresh.mockClear();
  readFailed = arrived = assigned = false;
  reportState = undefined;
  conflict = undefined;
  failedAttachment = null;
  buttons.clear();
  reopen.mockClear();
  resend.mockClear();
  field = undefined;
  for (const action of [navigation, press, save, end, retry, tell, reload, confirm, remove])
    action.mockClear();
});

// Draw real routes and their outcome controls. Stand in only for the phone and unrelated sections.
mock.module('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ navigate: navigation, dismissTo: navigation }),
  useLocalSearchParams: () => ({ jobId, reportId: conflict?.id }),
  useNavigation: () => ({ isFocused: () => true, goBack: navigation }),
}));
mock.module('@/session/phone-session', () => ({
  bindQuestion: () => {
    const owner = person;
    return () => person === owner;
  },
  reportDecisions: {
    reopen,
    compare: (id: string, active: () => boolean) => conflict?.decisions.compare(id, active),
  },
  openingReport: () => null,
  startReport: mock(),
  openReport,
  sendReports: mock(),
  resendReport: resend,
  deleteReport: mock(),
  deleteOutcome: remove,
  refreshOutcomes: refresh,
  resendOutcome: mock(),
  sendOutcomes: retry,
  refreshReports: () => conflict?.reports.refresh(),
  refreshToday: mock(),
  reloadDay: mock(),
  startNewStore: mock(),
  refreshVisit: mock(),
  reloadPack: reload,
  usePack: (id: string) =>
    packState === 'failed' || packState === 'offline' || packState === 'gone'
      ? { pack: null, noAnswer: conflict && id !== jobId ? null : packState }
      : {
          pack: {
            ...packOf(jobId),
            executionState:
              packState === 'cancelled' || packState === 'handed_over' ? packState : 'in_progress',
          },
          noAnswer: packState === 'cached' ? 'offline' : packState === 'stale' ? 'failed' : null,
        },
  useDay: () => ({ day: { assignments: assigned ? [{ jobId }] : [] } }),
  useMe: () => null,
  useSessionState: () => ({ status: 'signedIn', check: 'confirmed' }),
  useReports: () => conflict?.reports.state() ?? reportState ?? { reports: [], waiting: [] },
  useUnsentTime: () => ({}),
  useVisitOutcomes: () => ({
    outcomes: [...(arrived || !row ? [] : [row]), ...(failedAttachment ? [failedAttachment] : [])],
    person,
    arrived: arrived ? [{ report: row?.report ?? DONE, operationId: held.operationId, awaitingPack }] : [],
    sending: false,
    failed: !!failedAttachment || readFailed,
    readFailed,
    failedAttachments: new Set(failedAttachment ? [failedAttachment.operationId] : []),
  }),
  useClock: () => ({
    shown: {
      state: {
        isClockedIn: true,
        legacyOpen: false,
        recoveryReason: null,
        currentActivity: { kind: 'work', jobId },
      },
    },
  }),
  pressOutcome: press,
  saveOutcome: save,
  prepareEnd: () => end,
}));
mock.module('@/components/report-editor', () => ({
  ReportEditor: ({ report, close }: { report: OpenReport; close: () => void }) => {
    buttons.set('close editor', close);
    return report.jobId;
  },
}));
mock.module('@/components/retry-banner', () => ({
  RetryBanner: ({ message, retry }: { message: string; retry: () => void }) => {
    buttons.set(message, retry);
    return message;
  },
}));
mock.module('@/components/ui/screen', () => ({
  Screen: ({ children, footer }: { children: ReactNode; footer?: ReactNode }) =>
    createElement(Fragment, null, children, footer),
  useShowPart: () => () => undefined,
}));
mock.module('@/components/ui/dictation-row', () => ({ DictationForm: words }));
mock.module('@/components/ui/text-field', () => ({
  TextField: (props: Field) => {
    field = { ...props, instance: useRef(null) };
    return null;
  },
}));
mock.module('@/components/ui/card-link', () => ({
  CardLink: ({ spoken, onPress }: { spoken: string; onPress: () => void }) => {
    buttons.set(spoken, onPress);
    return spoken;
  },
}));
const endGate = mock(async () => undefined);
let running = false;
const { WORKING } = await import('@werkflow/domain/fixtures/clock-state');
mock.module('@/components/clock-outside', () => ({
  useClockOutside: () => ({
    clock: running ? { ...WORKING, activeJobId: jobId, currentActivity: { kind: 'work', jobId } } : null,
    act: endGate,
  }),
}));
mock.module('@/components/use-now', () => ({ useNow: () => new Date(held.since) }));
for (const [file, names] of Object.entries({
  'age-line': 'AgeLine',
  'material-section': 'MaterialSection',
  'ui/skeleton': 'SkeletonLine',
  'ui/banner': 'Banner',
  'ui/status-pill': 'StatusPill',
  'ui/list-row': 'ChoiceRow',
  'ui/empty-state': 'EmptyState',
  'visit-head': 'VisitHead',
  'visit-details': 'VisitGoal VisitDetails',
  'visit-skeleton': 'HeadSkeleton DetailsSkeleton',
  'visit-clock': 'VisitClock',
  'clock-parts': 'ClockReview',
  'web-pages': 'openJobOnWeb',
  'time-card': 'TimeCard',
  'visit-card': 'VisitCard VisitPlaceholder',
}))
  mock.module('@/components/' + file, () =>
    Object.fromEntries(names.split(' ').map((name) => [name, words])),
  );

const { default: Visit } = await import('../app/(app)/(heute)/einsatz/[jobId]');
const { default: Editor } = await import('../app/(app)/(heute)/einsatz/abschluss/[jobId]');
const { default: Today } = await import('../app/(app)/(heute)/index');

test('the clock gate accepts only one end request while the question is open', async () => {
  const { OutcomeGates } = await import('./outcome-gates');
  running = true;
  renderToStaticMarkup(createElement(OutcomeGates, { jobId, jobNumber: null, gates: ['running_clock'] }));
  running = false;
  tap('Zeit beenden');
  tap('Zeit beenden');
  expect(endGate).toHaveBeenCalledTimes(1);
  await settled();
  tap('Zeit beenden');
  expect(endGate).toHaveBeenCalledTimes(2);
});

test('every retry offering to end current work ends it before saving the same operation', async () => {
  packState = 'open';
  renderToStaticMarkup(createElement(Editor));
  tap('Zeit beenden und abschließen');
  await settled();
  tap('Zeit beenden und abschließen');
  await settled();
  expect(end).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenCalledTimes(2);
  expect(end.mock.invocationCallOrder[1]).toBeLessThan(save.mock.invocationCallOrder[1] ?? 0);
  expect(press).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[1]?.[0]).toBe(save.mock.calls[0]?.[0]);
});

for (const [report, label] of [
  [PARTIAL, 'Teilweise erledigt melden'],
  [NOT_POSSIBLE, 'Nicht möglich melden'],
] as const)
  test(label + ' ignores late keyboard events while saving', async () => {
    packState = 'open';
    row = { ...held, report };
    renderToStaticMarkup(createElement(Editor));
    if (!field) throw new Error('Missing field');
    tap(label);
    field.onChange('too late');
    await settled();
    tap(label);
    await settled();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[0]).toBe(save.mock.calls[0]?.[0]);
  });

test('loss of assignment leaves only deletion for the refused report, unlike an offline pack', () => {
  const draw = () => renderToStaticMarkup(createElement(Visit));
  expect(draw()).toContain('Erneut senden');
  packState = 'gone';
  const lost = draw();
  expect(lost).toContain('Löschen');
  expect(lost).not.toContain('Erneut senden');
  expect(lost).not.toContain('Auftrag im Browser öffnen');
});

test('a deletion question cannot outlive the session that opened it', async () => {
  const answer = Promise.withResolvers<boolean>();
  confirm.mockImplementationOnce(() => answer.promise);
  renderToStaticMarkup(createElement(Visit));
  tap('Löschen');
  person = 'new session';
  answer.resolve(true);
  await settled();
  expect(remove).not.toHaveBeenCalled();
});

test('the card tells its person when deletion lost the race to dispatch', async () => {
  renderToStaticMarkup(createElement(Visit));
  tap('Löschen');
  await settled();
  expect(tell.mock.calls[0]?.[0].message).toContain('nicht mehr löschen');
});

test('retrying a failed attachment sends the saved report instead of just reading the list', () => {
  row = null;
  failedAttachment = saved;
  renderToStaticMarkup(createElement(Visit));
  tap([...buttons.keys()].find((label) => label.includes('zum Senden')) ?? '');
  expect(retry).toHaveBeenCalledTimes(1);
});

test('a receipt survives an unavailable pack but not confirmed loss of access', () => {
  arrived = true;
  expect(renderToStaticMarkup(createElement(Visit))).toContain('Übertragen');
  packState = 'gone';
  expect(renderToStaticMarkup(createElement(Visit))).not.toContain('Übertragen');
});

test('Heute links to the earlier outcome only when today has no visit for its job', () => {
  renderToStaticMarkup(createElement(Today));
  const links = () => [...buttons.keys()].filter((label) => label.includes('Erledigt'));
  expect(links()).toHaveLength(1);
  tap(links()[0] ?? '');
  expect(navigation).toHaveBeenCalledWith(`/einsatz/${jobId}`);
  buttons.clear();
  assigned = true;
  renderToStaticMarkup(createElement(Today));
  expect(links()).toHaveLength(0);
});

test('Heute still opens an earlier job’s pending decision after the server takes its draft', async () => {
  const { capture, reports, phone, comeBack } = await previewing();
  expect(await capture.save()).toBe('on_device');
  const home = () => {
    buttons.clear();
    reportState = reports.state();
    renderToStaticMarkup(createElement(Today));
    return [...buttons.keys()].filter((label) => label.startsWith('Test,'));
  };
  expect(home()).toHaveLength(1);
  phone.server.away = false;
  await comeBack();
  expect(reports.state().reports).toEqual([]);
  const links = home();
  expect(links).toHaveLength(1);
  expect(links[0]).toContain('Die Kundenentscheidung wartet auf diesem Gerät.');
  tap(links[0] ?? '');
  expect(navigation).toHaveBeenCalledWith(`/einsatz/arbeitsnachweis/${jobId}`);
  assigned = true;
  expect(home()).toEqual([]);
});

test('the waiting visit can replay its expired decision without the draft and clears the summary on receipt', async () => {
  setSystemTime(new Date('2026-12-27T09:00:00Z'));
  const { reports, wire, report, visitOutcomes, reported, capture, id, preview, office, signIn, session } =
    await waitingDecision();
  wire.intercept = ({ step }, deliver) => {
    if (step !== 'decision') return;
    deliver();
    throw new Error('lost receipt');
  };
  await reports.send();
  const visit = await report();
  expect(reports.state().reports).toEqual([]);
  expect(office.arrived().decisions).toBe(1);
  const label = 'Kundenentscheidung erneut senden';
  const draw = () => {
    reportState = reports.state();
    row = visitOutcomes.state().outcomes?.[0] ?? null;
    return renderToStaticMarkup(createElement(Visit));
  };
  expect(draw()).not.toContain(label);
  session.signOutHere();
  await quiet();
  setSystemTime(new Date('2027-01-03T09:00:01Z'));
  await signIn('anna');
  expect(reported()).toEqual([]);
  const stopped = draw();
  expect(stopped).toContain('Deine Meldung wartet auf eine Kundenentscheidung');
  expect(stopped).toContain(label);
  expect(stopped).toContain('Eine Kundenentscheidung wurde nicht übertragen.');
  expect(renderToStaticMarkup(createElement(Today))).toContain(
    'Eine Kundenentscheidung wurde nicht übertragen.',
  );
  expect(stopped).toContain('Mit Vorbehalt bestätigt');
  packState = 'gone';
  expect(draw()).not.toContain(label);
  packState = 'offline';
  const before = wire.requests.length;
  const original = wire.requests.at(-1)?.operation;
  if (!original) throw new Error('Missing decision request');
  delete wire.intercept;
  resend.mockImplementationOnce(reports.resend);
  draw();
  tap(label);
  await quiet();
  expect(resend).toHaveBeenCalledWith(id);
  expect(wire.requests.slice(before).map(({ step }) => step)).toEqual(['decision']);
  expect(wire.requests.at(-1)?.operation).toEqual({ ...original, sentAt: new Date().toISOString() });
  expect(wire.requests.at(-1)?.operation).toMatchObject({
    operationId: capture.operationId,
    payload: { artifactId: id, revisionId: preview.draft.revisionId },
  });
  expect(office.arrived()).toMatchObject({ signatures: 1, decisions: 1 });
  expect(reported()).toEqual([[visit, 'done']]);
  expect(reports.state().waiting).toEqual([]);
  expect(draw()).not.toContain('Eine Kundenentscheidung wurde nicht übertragen.');
  expect(draw()).not.toContain('Die Kundenentscheidung wartet');
});

test('renewing offline on the report page keeps the answer but removes the action until it expires again', async () => {
  setSystemTime(new Date('2026-12-27T09:00:00Z'));
  const { ReportPage } = await import('./report-page');
  const { reports, phone, wire, signIn, session, id } = await waitingDecision(false, false);
  wire.intercept = ({ step }) => (step === 'decision' ? new Response(null, { status: 503 }) : undefined);
  await reports.send();
  session.signOutHere();
  await quiet();
  setSystemTime(new Date('2027-01-03T09:00:01Z'));
  await signIn('anna');
  phone.server.away = true;
  const draw = () => {
    reportState = reports.state();
    return renderToStaticMarkup(createElement(ReportPage, { jobId, reports: [] }));
  };
  const label = 'Kundenentscheidung erneut senden';
  packState = 'gone';
  const lost = draw();
  expect(lost).toContain('Du hast keinen Zugriff mehr auf diesen Auftrag.');
  for (const hidden of [label, 'Abgelehnt', 'Test']) expect(lost).not.toContain(hidden);
  packState = 'offline';
  expect(draw()).toContain(label);
  resend.mockImplementationOnce(reports.resend);
  tap(label);
  await quiet();
  expect(resend).toHaveBeenCalledWith(id);
  const renewed = draw();
  expect(renewed).toContain('Abgelehnt');
  expect(renewed).toContain('Die Kundenentscheidung wartet auf diesem Gerät.');
  expect(renewed).not.toContain(label);
  delete wire.intercept;
  phone.server.away = false;
  await reports.send();
  expect(draw()).not.toContain('Abgelehnt');
});

test('closing another job’s editor restores the route’s expired decision and its resend button', async () => {
  const { ReportPage } = await import('./report-page');
  setSystemTime(new Date('2026-12-27T09:00:00Z'));
  const { reports, phone, wire, signIn, session, draft } = await waitingDecision();
  wire.intercept = ({ step }) => (step === 'ticket' ? new Response(null, { status: 503 }) : undefined);
  await reports.send();
  session.signOutHere();
  await quiet();
  setSystemTime(new Date('2027-01-03T09:00:01Z'));
  await signIn('anna');
  phone.server.away = true;
  const other = await draft(crypto.randomUUID());
  openReport.mockImplementationOnce(reports.open);
  reportState = reports.state();
  const host = textHost();
  const label = 'Kundenentscheidung erneut senden';
  try {
    act(() => host.root.render(createElement(ReportPage, { jobId, reports: reports.state().reports ?? [] })));
    expect(host.text()).toContain(label);
    await act(async () => {
      tap('Bearbeiten');
      await quiet();
    });
    expect(host.text()).toContain(other.jobId);
    buttons.delete(label);
    act(() => tap('close editor'));
    expect(host.text()).not.toContain(other.jobId);
    expect(host.text()).toContain(label);
    expect(buttons.has(label)).toBe(true);
  } finally {
    host.close();
  }
});

for (const code of [
  'office_changed',
  'version_conflict',
  'idempotency_conflict',
  'invalid',
  'not_found',
  'future_code',
  'forbidden',
])
  test(`a detached decision refused with ${code} shows a stop without renewal on every worker surface`, async () => {
    const { ReportPage } = await import('./report-page');
    const { wire, reports } = await waitingDecision();
    wire.intercept = ({ step, operation }) =>
      step === 'decision'
        ? Response.json({
            results: [
              {
                operationId: operation?.operationId,
                outcome: code === 'office_changed' || code === 'version_conflict' ? 'conflict' : 'rejected',
                code,
              },
            ],
          })
        : undefined;
    await reports.send();
    await quiet();
    row = null;
    reportState = reports.state();
    expect(reportState.reports).toEqual([]);
    const page = renderToStaticMarkup(createElement(ReportPage, { jobId, reports: [] }));
    const home = renderToStaticMarkup(createElement(Today));
    const visit = renderToStaticMarkup(createElement(Visit));
    for (const screen of [page, home, visit]) {
      expect(screen).toContain('Eine Kundenentscheidung wurde nicht übertragen.');
      expect(screen).not.toContain('Die Kundenentscheidung wartet');
      expect(screen).not.toContain('Kundenentscheidung erneut senden');
      if (code === 'forbidden') {
        expect(screen).toContain('Du hast keinen Zugriff mehr auf diesen Auftrag.');
        expect(screen).not.toContain('Mit Vorbehalt bestätigt');
        expect(screen).not.toContain('Test');
      }
    }
    expect(page).not.toContain('Der Entwurf liegt jetzt beim Auftrag.');
    if (code === 'forbidden') {
      expect(page).not.toContain('Im Browser öffnen');
      // Another report of the job arrived before access went: it brings the way to the job back no more.
      reportState = { ...reportState, arrived: [{ reportId: 'earlier', jobId, title: 'Früher' }] };
      const both = renderToStaticMarkup(createElement(ReportPage, { jobId, reports: [] }));
      expect(both).toContain('Früher');
      expect(both).not.toContain('Im Browser öffnen');
    } else expect(page).toContain('Mit Vorbehalt bestätigt');
  });

for (const code of ['invalid', 'forbidden'])
  test(`a draft refused with ${code} also marks its attached decision as stopped`, async () => {
    const { ReportPage } = await import('./report-page');
    const { wire, reports } = await waitingDecision();
    wire.intercept = ({ step, operation }) =>
      step === 'draft'
        ? Response.json({
            results: [
              {
                operationId: operation?.operationId,
                outcome: 'rejected',
                code,
              },
            ],
          })
        : undefined;
    await reports.send();
    reportState = reports.state();
    const page = renderToStaticMarkup(
      createElement(ReportPage, { jobId, reports: reportState.reports ?? [] }),
    );
    expect(page).toContain('Eine Kundenentscheidung wurde nicht übertragen.');
    expect(page).not.toContain('Die Kundenentscheidung wartet');
    if (code === 'forbidden') {
      expect(page).not.toContain('Mit Vorbehalt bestätigt');
      expect(reportState.reports?.[0]?.decision?.answer).toBeNull();
    }
  });

const saved = { ...held, state: 'saved', reason: null, gates: [] };
const states = {
  none: null,
  saved,
  sealed: { ...saved, state: 'sent' },
  refused: held,
  unreadable: { ...saved, report: null },
  lost: { ...held, reason: 'forbidden' },
};
for (const pack of ['open', 'cached', 'cancelled', 'offline', 'failed', 'gone'] as const)
  for (const [name, outcome] of Object.entries(states))
    test(`${pack} pack with ${name} outcome agrees on the card, finish button and direct link`, () => {
      packState = pack;
      // A different job failed to attach. This one is still readable.
      const other = 'c0000000-0000-4000-8000-000000000002';
      failedAttachment = {
        ...saved,
        jobId: other,
        operationId: 'another',
        report: { ...DONE, jobId: other },
      };
      row = outcome;
      const visit = renderToStaticMarkup(createElement(Visit));
      const takesReport = pack === 'open' || pack === 'cached';
      const canChange = takesReport && (name === 'saved' || name === 'refused');
      const canStart = takesReport && name === 'none';
      const canRetry = name === 'refused' && pack !== 'cancelled' && pack !== 'gone';
      expect(visit).not.toContain('zum Senden');
      expect(visit.includes('Einsatz abschließen')).toBe(canStart);
      expect(visit.includes('Ändern')).toBe(canChange);
      expect(visit.includes('Erneut senden')).toBe(canRetry);
      expect(visit.includes('Auftrag im Browser öffnen')).toBe(canRetry);
      expect(visit.includes('Löschen')).toBe(name !== 'none' && name !== 'sealed');
      buttons.clear();
      const direct = renderToStaticMarkup(createElement(Editor));
      expect(direct.includes('Wie ist der Einsatz ausgegangen?')).toBe(canStart || canChange);
      if (pack === 'failed' || pack === 'offline') {
        tap(pack === 'failed' ? 'Der Auftrag konnte nicht geladen werden' : 'Gerade kein Netz');
        expect(reload).toHaveBeenCalledWith(jobId);
      }
      if (canStart) {
        readFailed = true;
        expect(renderToStaticMarkup(createElement(Visit))).not.toContain('Einsatz abschließen');
        expect(renderToStaticMarkup(createElement(Editor))).not.toContain('Wie ist der Einsatz ausgegangen?');
      }
    });

for (const pack of ['cached', 'stale', 'failed', 'offline'] as const)
  test(`${pack} pack awaiting renewal after partial acceptance offers a retry instead of a new report`, () => {
    row = { ...saved, report: PARTIAL };
    arrived = true;
    packState = pack;
    const visit = renderToStaticMarkup(createElement(Visit));
    expect(visit).toContain('Übertragen');
    expect(visit).not.toContain('Einsatz abschließen');
    expect(visit).not.toContain('Ändern');
    buttons.clear();
    expect(renderToStaticMarkup(createElement(Editor))).not.toContain('Wie ist der Einsatz ausgegangen?');
    tap(
      pack === 'offline' || pack === 'cached'
        ? 'Gerade kein Netz'
        : 'Der Auftrag konnte nicht geladen werden',
    );
    expect(reload).toHaveBeenCalledWith(jobId);
  });

test('an accepted completion stops announcing a future handover once the pack records it', () => {
  arrived = true;
  expect(renderToStaticMarkup(createElement(Visit))).toContain('Als Nächstes folgt die Übergabe.');
  awaitingPack = false;
  packState = 'handed_over';
  const visit = renderToStaticMarkup(createElement(Visit));
  expect(visit).toContain('Der Auftrag ist abgeschlossen.');
  expect(visit).not.toContain('Als Nächstes folgt die Übergabe.');
});

// The phone doubles above render only text. Give React a text host so one route stays mounted across updates.
async function editing(
  check: (draw: () => string) => void | Promise<void>,
  opening: StoredOutcome = { ...saved, report: PARTIAL },
) {
  const { root, text, close } = textHost();
  const draw = () => {
    field = undefined;
    buttons.clear();
    act(() => root.render(createElement(Editor)));
  };
  try {
    packState = 'open';
    row = opening;
    draw();
    if (!field) throw new Error('Missing opening field');
    const { instance, onChange } = field;
    act(() => onChange('Noch offen: der Heizkörper'));
    await check(() => {
      draw();
      expect(field?.instance).toBe(instance);
      expect(field?.initial).toBe('Noch offen: der Heizkörper');
      return text();
    });
    person = 'other organization';
    row = null;
    arrived = false;
    draw();
    expect(field).toBeUndefined();
  } finally {
    close();
  }
}

test('a failed outcome read suspends submission and keeps the mounted field through retry', async () => {
  await editing((draw) => {
    readFailed = true;
    draw();
    expect(buttons.has('Teilweise erledigt melden')).toBe(false);
    tap('Deine Meldungen auf diesem Gerät konnten nicht gelesen werden.');
    expect(refresh).toHaveBeenCalledTimes(1);
    readFailed = false;
    draw();
    expect(buttons.has('Teilweise erledigt melden')).toBe(true);
  });
});

test('the open edit stays sealed through dispatch, acceptance and pack renewal', async () => {
  await editing((draw) => {
    const stillSealed = () => {
      expect(draw()).toContain('Meldung schon abgeschickt');
      expect(buttons.has('Teilweise erledigt melden')).toBe(false);
    };
    row = { ...saved, report: PARTIAL, state: 'sent' };
    stillSealed();
    arrived = true;
    stillSealed();
    awaitingPack = false;
    stillSealed();
  });
});

test('the editor keeps its own replacement on screen until dismissal after a real save', async () => {
  const running = app();
  await running.signIn('anna');
  running.phone.server.away = true;
  const previous = await running.report(PARTIAL);
  const [opening] = running.visitOutcomes.state().outcomes ?? [];
  if (!opening) throw new Error('Missing saved report');
  const leaving = Promise.withResolvers<void>();
  press.mockImplementationOnce((report) => {
    const entry = running.visitOutcomes.press(report);
    if (!entry) throw new Error('Missing session');
    return entry;
  });
  save.mockImplementationOnce(async (entry, replaces) => {
    const result = await running.visitOutcomes.save(entry, replaces);
    row = running.visitOutcomes.state().outcomes?.[0] ?? null;
    await leaving.promise;
    return result;
  });
  await editing(async (draw) => {
    const label = 'Teilweise erledigt melden';
    await act(async () => {
      tap(label);
      await quiet();
    });
    expect(row?.operationId).not.toBe(previous);
    expect(row?.report).toEqual({ outcome: 'partial', jobId, openPoint: 'Noch offen: der Heizkörper' });
    expect(navigation).not.toHaveBeenCalled();
    const before = draw();
    const visible = buttons.has(label);
    await act(async () => {
      leaving.resolve();
      await settled();
    });
    expect(navigation).toHaveBeenCalledWith(`/einsatz/${jobId}`);
    expect(before).not.toContain('Zu diesem Auftrag kannst du gerade nichts melden.');
    expect(visible).toBe(true);
    expect(draw()).not.toContain('Zu diesem Auftrag kannst du gerade nichts melden.');
    expect(buttons.has(label)).toBe(true);
    act(() => tap(label));
    expect(save).toHaveBeenCalledTimes(1);
  }, opening);
});

test('confirmation after a pack retired the accepted row still announces the receipt', async () => {
  const running = app();
  await running.signIn('anna');
  running.phone.server.away = true;
  const id = await running.report(PARTIAL);
  row = running.visitOutcomes.state().outcomes?.[0] ?? null;
  const answer = Promise.withResolvers<boolean>();
  confirm.mockImplementationOnce(() => answer.promise);
  remove.mockImplementationOnce(running.visitOutcomes.remove);
  renderToStaticMarkup(createElement(Visit));
  tap('Löschen');
  running.phone.server.away = false;
  await running.send();
  await quiet();
  expect(await running.standing()).toEqual([]);
  arrived = true;
  packState = 'gone';
  expect(renderToStaticMarkup(createElement(Visit))).not.toContain('Löschen');
  answer.resolve(true);
  await quiet();
  expect(remove).toHaveBeenCalledWith(id);
  expect(tell.mock.calls[0]?.[0].message).toContain('nicht mehr löschen');
});

test('a refused picture requires confirmation for the displayed decision, and a sealed report has no edit', async () => {
  const { ReportCard } = await import('./report-card');
  const { capture, reports, id } = await previewing(true);
  await capture.save();
  const report = reports.state().reports?.[0];
  if (!report?.decision) throw new Error('Missing decision');
  const decision = report.decision;
  const card = (edit: 'discard_and_renew' | 'reconcile') =>
    renderToStaticMarkup(
      createElement(ReportCard, {
        report: {
          ...report,
          photos: report.photos.map((photo) => ({ ...photo, state: 'stopped', reason: 'file_missing' })),
          decision: {
            ...decision,
            edit,
          },
        },
        edit: mock(),
        otherJob: false,
      }),
    );
  expect(card('reconcile')).not.toContain('Entwurf ändern');
  const text = card('discard_and_renew');
  expect(text).toContain('Mit Vorbehalt bestätigt');
  expect(text).toContain('entferne oder ersetze das Foto');
  expect(text).toContain('wartet auf diesem Gerät');
  confirm.mockResolvedValueOnce(false);
  tap('Entwurf ändern');
  await quiet();
  expect(reopen).not.toHaveBeenCalled();
  tap('Entwurf ändern');
  await quiet();
  expect(reopen).toHaveBeenCalledWith(id, capture.operationId);
});

for (const step of ['draft', 'ticket'] as const)
  test(`both the report and waiting visit offer comparison after a ${step} conflict`, async () => {
    const { ReportPage } = await import('./report-page');
    const { id, wire, reports, report, visitOutcomes, phone } = await waitingDecision();
    if (step === 'ticket') wire.changeRevision = true;
    else
      wire.intercept = ({ step, operation }, deliver) => {
        if (step === 'draft') {
          deliver();
          return Response.json({
            results: [{ operationId: operation?.operationId, outcome: 'conflict', code: 'version_conflict' }],
          });
        }
      };
    await reports.send();
    await report();
    reportState = reports.state();
    row = visitOutcomes.state().outcomes?.[0] ?? null;
    const page = renderToStaticMarkup(
      createElement(ReportPage, { jobId, reports: reportState.reports ?? [] }),
    );
    expect(page).toContain('Versionen vergleichen');
    buttons.clear();
    expect(renderToStaticMarkup(createElement(Visit))).toContain('Versionen vergleichen');
    tap('Versionen vergleichen');
    expect(navigation).toHaveBeenCalledWith('/einsatz/vergleich/' + id);
    const hidden = () => {
      for (const screen of [
        renderToStaticMarkup(createElement(ReportPage, { jobId, reports: reportState?.reports ?? [] })),
        renderToStaticMarkup(createElement(Visit)),
      ]) {
        expect(screen).not.toContain('Mit Vorbehalt bestätigt');
        expect(screen).not.toContain('Versionen vergleichen');
      }
    };
    packState = 'gone';
    hidden();
    packState = 'open';
    wire.intercept = ({ step }) =>
      step === 'current'
        ? Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 })
        : undefined;
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('FROM reports LEFT JOIN')) throw new Error('disk');
    };
    expect(await reports.decisions.compare(id)).toBe('failed');
    phone.database.phone.meddle = () => undefined;
    reportState = reports.state();
    expect(reportState.failed).toBe(true);
    expect(await reports.decisions.status(id)).toMatchObject({ edit: 'forbidden' });
    hidden();
  });

test('comparison retry restores the local list and an interrupted customer review stays closed', async () => {
  conflict = await waitingDecision();
  const { wire, reports, phone } = conflict;
  wire.changeRevision = true;
  await reports.send();
  mock.module('@/components/ui/choice-field', () => ({ ChoiceField: words }));
  const { default: Compare } = await import('../app/(app)/(heute)/einsatz/vergleich/[reportId]');
  const host = textHost();
  const draw = async () => {
    await act(async () => host.root.render(createElement(Compare)));
    await act(quiet);
  };
  const failRead = async () => {
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('FROM reports LEFT JOIN')) throw new Error('disk');
    };
    await reports.refresh();
    await draw();
    phone.database.phone.meddle = () => undefined;
    expect(reports.state().failed).toBe(true);
  };
  try {
    await conflict.report();
    await draw();
    expect(host.text()).toContain('Aktuelle Version vorlegen');
    const answer = Promise.withResolvers<boolean>();
    confirm.mockImplementationOnce(() => answer.promise);
    act(() => tap('Dem Büro überlassen'));
    packState = 'gone';
    await draw();
    expect(host.text()).toContain('Du hast keinen Zugriff mehr');
    await act(async () => {
      answer.resolve(true);
      await quiet();
    });
    expect(await reports.decisions.status(conflict.id)).toMatchObject({ progress: 'office_changed' });
    expect(conflict.reported()).toEqual([]);
    packState = 'open';
    await draw();
    await failRead();
    expect(host.text()).toContain(COMPARE_FAILED);
    await act(async () => {
      tap(COMPARE_FAILED);
      await quiet();
    });
    await act(quiet);
    expect(host.text()).toContain('Aktuelle Version vorlegen');
    act(() => tap('Aktuelle Version vorlegen'));
    expect(host.text()).toContain('Ventil und Dichtung ersetzt');
    packState = 'gone';
    await reports.refresh();
    await draw();
    expect(host.text()).toContain('Bitte das Gerät zurückgeben.');
    await failRead();
    expect(host.text()).not.toContain('Ventil und Dichtung ersetzt');
    packState = 'open';
    await reports.refresh();
    await draw();
    expect(host.text()).toContain('Bitte das Gerät zurückgeben.');
  } finally {
    host.close();
  }
});
