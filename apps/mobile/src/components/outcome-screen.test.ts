import { beforeEach, expect, mock, test } from 'bun:test';
import { act, createElement, Fragment, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { settled } from '../session/fixtures';
import { packOf } from '../store/fixtures';
import { quiet } from '../photos/fixtures';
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
const confirm = mock(async () => true);
const remove = mock<(id: string) => Promise<boolean | 'sealed'>>(async () => 'sealed');
let arrived = false;
let awaitingPack = true;
let person = 'anna';
const refresh = mock(async () => undefined);
let assigned = false;
let failedAttachment: StoredOutcome | null = null;
const retry = mock(async () => undefined);
const tell = mock<(notice: { message: string }) => void>();
const navigation = mock<(path: string) => void>();
const press = mock((report: NewOutcome['report']) => ({ report }));
const save = mock<(entry: NewOutcome, replaces: string | null) => Promise<string>>(async () => 'not_saved');
const end = mock(async () => 'ended');
const buttons = new Map<string, () => void>();
type Field = { initial: string; onChange: (value: string) => void };
let field: (Field & { instance: object }) | undefined;

beforeEach(() => {
  packState = 'offline';
  row = held;
  person = 'anna';
  awaitingPack = true;
  refresh.mockClear();
  readFailed = arrived = assigned = false;
  failedAttachment = null;
  buttons.clear();
  field = undefined;
  for (const action of [navigation, press, save, end, retry, tell, reload, confirm, remove])
    action.mockClear();
});

// Draw real routes and their outcome controls. Stand in only for the phone and unrelated sections.
const words = (props: { children?: ReactNode; label?: string; message?: string }) =>
  props.children ?? props.label ?? props.message ?? null;
mock.module('react-native', () => ({ StyleSheet: { create: Object }, View: words }));
mock.module('expo-router', () => ({
  useRouter: () => ({ navigate: navigation, dismissTo: navigation }),
  useLocalSearchParams: () => ({ jobId }),
}));
mock.module('@/session/phone-session', () => ({
  bindQuestion: () => {
    const owner = person;
    return () => person === owner;
  },
  deleteOutcome: remove,
  refreshOutcomes: refresh,
  resendOutcome: mock(),
  sendOutcomes: retry,
  refreshReports: mock(),
  refreshToday: mock(),
  reloadDay: mock(),
  startNewStore: mock(),
  refreshVisit: mock(),
  reloadPack: reload,
  usePack: () =>
    packState === 'failed' || packState === 'offline' || packState === 'gone'
      ? { pack: null, noAnswer: packState }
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
  useReports: () => ({ reports: [] }),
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
mock.module('@/components/questions', () => ({ confirmDeletion: confirm, tell }));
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
mock.module('@/components/ui/button', () => ({
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => {
    buttons.set(label, onPress);
    return label;
  },
}));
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
  'ui/text': 'Text Heading',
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

function tap(label: string) {
  const button = buttons.get(label);
  if (!button) throw new Error('Missing button: ' + label);
  button();
}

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
  const messages = new Set<Text>();
  const add = (node: Text) => messages.add(node);
  const noop = () => undefined;
  const ownerDocument = {
    addEventListener: noop,
    defaultView: { HTMLIFrameElement: class {} },
    createTextNode: (text: string) => ({ nodeValue: text }),
  };
  const body = {
    nodeType: 1,
    tagName: 'DIV',
    ownerDocument,
    addEventListener: noop,
    appendChild: add,
    insertBefore: add,
    removeChild: (node: Text) => messages.delete(node),
  };
  Object.assign(globalThis, { window: { document: { body } }, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(window.document.body);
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
      return Array.from(messages, (message) => message.nodeValue).join(' ');
    });
    person = 'other organization';
    row = null;
    arrived = false;
    draw();
    expect(field).toBeUndefined();
  } finally {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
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
