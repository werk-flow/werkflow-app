import { afterEach, beforeEach, expect, mock, setSystemTime, test } from 'bun:test';
import { WORK_ARTIFACT_LEGAL_NOTICE } from '@werkflow/copy/work-artifacts';
import { act, createElement, Fragment, useImperativeHandle, useRef, type Ref } from 'react';
import { refusedNotice } from '../material-messages';
import { ANSWER, PNG, previewing, waitingDecision } from '../customer-decisions/fixtures';
import type { CustomerPreview, Review } from '../customer-decisions/decisions';
import { quiet } from '../photos/fixtures';
import { textHost, buttons, confirm, tap, systemBack } from './fixtures';
import type { PadHandle } from './ui/signature-pad';

const finish = mock<PadHandle['finish']>(async () => PNG);
const back = mock();
const close = mock();
const fields = new Map<string, (value: string) => void>();
let stroke: () => void;
let drawing: object | undefined;
mock.module('expo', () => ({
  requireNativeView:
    () =>
    ({
      ref,
      onInk,
      accessibilityValue,
    }: {
      ref: Ref<PadHandle>;
      onInk: () => void;
      accessibilityValue: { text: string };
    }) => {
      drawing = useRef(null);
      stroke = onInk;
      useImperativeHandle(ref, () => ({ finish }));
      return accessibilityValue.text;
    },
}));
const input = ({
  label,
  onChange,
  error,
}: {
  label: string;
  onChange: (value: string) => void;
  error?: string;
}) => {
  fields.set(label, onChange);
  return error ?? label;
};
mock.module('@/components/ui/text-field', () => ({ TextField: input }));
mock.module('@/components/ui/choice-field', () => ({ ChoiceField: input }));
let refused = false;
let offline = false;
mock.module('expo-router', () => ({
  useIsFocused: () => true,
  useNavigation: mock(),
  useRouter: mock(),
  useLocalSearchParams: mock(),
}));
mock.module('@/components/stopped-work-banner', () => ({
  useStoppedWork: () => (refused ? { message: refusedNotice('Auftrag AUF-2026-2') } : null),
  StoppedWorkBanner: () => (refused ? 'Auftrag AUF-2026-2' : null),
}));
mock.module('@/components/session-banner', () => ({
  useSessionNotice: () => (offline ? { message: 'Offline' } : null),
  SessionBanner: () => (offline ? 'Offline' : null),
}));

const announce = mock<(message: string) => void>();
const { PageNotices } = await import('./notices');
const { CustomerReview } = await import('./customer-review');
const { returnToWorker } = await import('./worker-feedback');
// Load the shared phone first so this replaces only its announcement function.
mock.module('react-native', () => ({ AccessibilityInfo: { announceForAccessibility: announce } }));

beforeEach(() => {
  setSystemTime(new Date('2026-12-27T09:30:01.123Z'));
  for (const action of [confirm, finish, back, close]) action.mockClear();
  buttons.clear();
  fields.clear();
  refused = offline = false;
  drawing = undefined;
});
afterEach(() => {
  // These tests mount the modal without the app's hand-back screen.
  returnToWorker();
  setSystemTime();
});

function type(label: string, value: string) {
  const field = fields.get(label);
  if (!field) throw new Error('Missing field: ' + label);
  field(value);
}
async function press(label: string) {
  await act(async () => {
    tap(label);
    await quiet();
  });
}

async function review(preview: Review, check: (read: () => string) => Promise<void>) {
  const host = textHost();
  try {
    act(() => host.root.render(createElement(CustomerReview, { preview, back, close })));
    await check(host.text);
  } finally {
    host.close();
  }
}

test('a focused page defers another job’s notice through signing and hand-back, then reads it once', async () => {
  const { preview } = await previewing();
  const host = textHost();
  const message = 'Auftrag AUF-2026-2: Eine Materialbuchung wurde nicht übertragen.';
  announce.mockClear();
  const draw = (customer: boolean) =>
    act(() =>
      host.root.render(
        createElement(
          Fragment,
          null,
          createElement(PageNotices),
          customer && createElement(CustomerReview, { preview, back, close }),
        ),
      ),
    );
  try {
    draw(false);
    draw(true);
    refused = true;
    draw(true);
    expect(announce).not.toHaveBeenCalledWith(message);
    expect(host.text()).not.toContain('AUF-2026-2');
    act(() => {
      type('Name', 'Test');
      type('Entscheidung', 'customer_acknowledged');
      tap('Unterschrift starten');
    });
    offline = true;
    draw(true);
    act(() => stroke());
    await press('Übernehmen');
    await press('Speichern');
    expect(announce).toHaveBeenCalledWith('Auf diesem Gerät gespeichert');
    expect(announce).not.toHaveBeenCalledWith(message);
    offline = false;
    draw(true);
    await press('Zurück zu den Arbeitsnachweisen');
    draw(false);
    draw(false);
    expect(host.text()).toContain('AUF-2026-2');
    expect(announce).toHaveBeenCalledWith(message);
    expect(announce).toHaveBeenCalledTimes(2);
  } finally {
    host.close();
  }
});

test('a one-character name explains the minimum before signing and a second character clears it', async () => {
  const { preview } = await previewing();
  await review(preview, async (read) => {
    act(() => {
      type('Name', ' A ');
      type('Entscheidung', 'customer_acknowledged');
      tap('Unterschrift starten');
    });
    expect(read()).toContain('Bitte einen Namen mit mindestens 2 Zeichen angeben.');
    act(() => type('Name', 'Ab'));
    await press('Unterschrift starten');
    expect(read()).toContain('Noch nicht unterschrieben');
  });
});

test('the frozen preview includes measurements, dates, pictures and wording but no internal references or hidden text', async () => {
  const { open, reports, decisions } = await previewing(true);
  open.form.kind = 'measurement';
  open.form.lines = [
    { id: crypto.randomUUID(), description: 'Rohr', quantity: '2,5', unit: 'meter', location: 'Bad' },
  ];
  open.form.texts = {
    ...open.form.texts,
    measurementDate: '271226',
    measurementLocation: 'Flur',
    instructionItemId: crypto.randomUUID(),
    customerStatement: ' Vor Ort ',
    performedWork: 'Verborgener Text',
  };
  expect(await reports.write(open)).toBe(true);
  const preview = await decisions.preview(open, WORK_ARTIFACT_LEGAL_NOTICE);
  if (!preview) throw new Error('Missing measurement');
  open.form.texts = { title: 'Nachträglich' };
  await review(preview, async (read) => {
    for (const word of [
      'Test',
      'Aufmaß',
      '27.12.2026',
      'Flur',
      'Rohr',
      '2,5',
      'Bad',
      'Vor Ort',
      'Foto 1',
      WORK_ARTIFACT_LEGAL_NOTICE,
    ])
      expect(read()).toContain(word);
    for (const word of [
      'Verborgener Text',
      'Nachträglich',
      open.form.jobLabel,
      preview.draft.authorId,
      preview.draft.content.instructionItemId ?? '',
    ])
      expect(read()).not.toContain(word);
    await press('Ohne Aussage zurück zum Entwurf');
    expect(confirm).not.toHaveBeenCalled();
    expect(back).toHaveBeenCalledTimes(1);
    expect(await decisions.status(open.reportId)).toBeNull();
  });
});

test.each(['complete', 'truncated'])(
  'the iPhone pad strips EXIF and accepts only complete drawings (%s)',
  async (kind) => {
    // Two synthetic pixels in the iPhone encoder's chunk order. IHDR, sRGB, eXIf,
    // pHYs, iDOT, two IDAT chunks and IEND. Each chunk includes its checksum.
    const header = Uint8Array.fromBase64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAIAAAAW4yFwAAAAAXNSR0IArs4c6Q==');
    const exif = Uint8Array.fromBase64('AAAADmVYSWZNTQAqAAAACAAAAAAAAADSU5M=');
    const rest = Uint8Array.fromBase64(
      'AAAACXBIWXMAAAsTAAALEwEAmpwYAAAAHGlET1QAAAACAAAAAAAAAAEAAAAoAAAAAQAAAAEAAABA4GwANQAAAAxJREFUeJxiYGBgAAAAAP//1/3Z3gAAAApJREFUY/j//z8ABgIC/jiyzgYAAAAASUVORK5CYII=',
    );
    const original = new Uint8Array([...header, ...exif, ...rest]);
    const { preview } = await previewing();
    expect(preview.capture(ANSWER, original)).toBeNull();
    const capture = mock(preview.capture);
    await review({ ...preview, capture }, async (read) => {
      act(() => {
        type('Name', 'Test');
        type('Entscheidung', 'customer_acknowledged');
        tap('Unterschrift starten');
      });
      act(() => stroke());
      finish.mockResolvedValueOnce(kind === 'complete' ? original : original.slice(0, -1));
      await press('Übernehmen');
      if (kind === 'truncated') {
        expect(read()).not.toContain('Speichern');
        expect(read()).toContain('Bitte den Finger anheben und erneut versuchen.');
        return;
      }
      await press('Speichern');
      expect(capture.mock.calls[0]?.[1]).toEqual(new Uint8Array([...header, ...rest]));
      expect(read()).toContain('Bitte das Gerät zurückgeben.');
    });
  },
);

test('a failed save keeps the accepted pad and retries one capture, including a double tap', async () => {
  const { preview, phone, decisions, id } = await previewing();
  const capture = mock(preview.capture);
  await review({ ...preview, capture }, async (read) => {
    act(() => {
      type('Name', ' Test ');
      type('Entscheidung', 'customer_acknowledged');
      tap('Unterschrift starten');
    });
    expect(read()).toContain('Noch nicht unterschrieben');
    expect(read()).not.toContain('Übernehmen');
    const first = drawing;
    act(() => stroke());
    await press('Neu zeichnen');
    expect(drawing).not.toBe(first);
    expect(read()).not.toContain('Übernehmen');
    act(() => stroke());
    const second = drawing;
    finish.mockResolvedValueOnce(null);
    await press('Übernehmen');
    expect(read()).toContain('Bitte den Finger anheben und erneut versuchen.');
    await press('Übernehmen');
    expect(read()).not.toContain('Auf diesem Gerät gespeichert');
    phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('INSERT INTO customer_decisions')) throw new Error('Full disk');
    };
    await act(async () => {
      tap('Speichern');
      tap('Speichern');
      await quiet();
    });
    expect(drawing).toBe(second);
    expect(read()).toContain('Unterschrift erfasst');
    expect(read()).toContain('Test');
    expect(read()).toContain('Erneut speichern');
    expect(read()).toContain('Bitte erneut versuchen oder den Entwurf prüfen.');
    expect(read()).not.toContain('Auf diesem Gerät gespeichert');
    expect(await decisions.status(id)).toBeNull();
    phone.database.phone.meddle = () => undefined;
    await press('Erneut speichern');
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0]?.[1]).toBe(PNG);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(await decisions.status(id)).toMatchObject({ progress: 'local' });
    expect(read()).toContain('Auf diesem Gerät gespeichert');
    expect(read()).toContain('Bitte das Gerät zurückgeben.');
    expect(read()).not.toContain('Übertragen');
    await press('Zurück zu den Arbeitsnachweisen');
    expect(close).toHaveBeenCalledTimes(1);
  });
});

for (const decision of ['customer_refused', 'customer_reserved'] as const)
  test(decision + ' requires a reason and can be saved without ink', async () => {
    const { preview, reports } = await previewing();
    await review(preview, async (read) => {
      act(() => {
        type('Entscheidung', decision);
        type('Name', ' Test ');
        type('Bezug zum Kunden', '');
      });
      await press('Ohne Unterschrift fortfahren');
      expect(read()).toContain('Bitte den Bezug zum Kunden angeben.');
      expect(read()).toContain('mindestens 3 Zeichen');
      act(() => {
        type('Bezug zum Kunden', 'Mieterin');
        type('Begründung der Kundin oder des Kunden', 'Erklärung');
      });
      await press('Ohne Unterschrift fortfahren');
      expect(read()).toContain('Erklärung');
      await press('Speichern');
      expect(reports.state().reports?.[0]?.decision?.answer).toBe(decision);
      expect(finish).not.toHaveBeenCalled();
    });
  });

test('system back protects text and ink, and a stale capture needs a fresh preview', async () => {
  const { preview, session } = await previewing();
  await review(preview, async (read) => {
    await press('Unterschrift starten');
    expect(read()).toContain('Bitte den Namen angeben.');
    expect(read()).toContain('Bitte eine Entscheidung wählen.');
    expect(read()).toContain('Bitte die markierten Angaben prüfen.');
    act(() => type('Name', 'Test\0'));
    await press('Unterschrift starten');
    expect(read()).toContain('Bitte diese Angabe prüfen.');
    act(() => type('Name', 'Test'));
    confirm.mockResolvedValueOnce(false);
    await act(async () => systemBack());
    expect(back).not.toHaveBeenCalled();
    act(() => {
      type('Entscheidung', 'customer_acknowledged');
      tap('Unterschrift starten');
    });
    act(() => stroke());
    await press('Übernehmen');
    session.signOutHere();
    await press('Speichern');
    expect(read()).toContain('Anmeldung hat sich geändert. Bitte das Gerät zurückgeben.');
    expect(read()).not.toContain('Erneut speichern');
    await press('Zurück zum Entwurf');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(back).toHaveBeenCalledTimes(1);
  });
});

for (const [priceBasis, label, other] of [
  ['agreed_price', 'Preis vereinbart', 'Nach Aufwand'],
  ['time_and_material', 'Nach Aufwand', 'Preis vereinbart'],
] as const)
  test(`the frozen change report shows Abrechnung as ${label} without an amount`, async () => {
    const { open, reports, decisions } = await previewing();
    open.form.kind = 'change_work';
    open.form.texts = {
      title: 'Regiearbeit',
      changeDescription: 'Rohr verlängert',
      changeReason: 'Umbau',
      requestedByContext: 'Bauleitung',
      expectedLaborMinutes: '90',
      actualLaborMinutes: '0',
      expectedMaterialSummary: 'Kupfer',
      actualMaterialSummary: 'Stahl',
      authorizationState: 'authorized',
      authorizedBy: 'Frau Beispiel',
      authorizationChannel: 'written_on_record',
      authorizedOn: '241226',
      priceBasis,
      scheduleImpact: 'Ein Tag später',
      requiresCustomerResponse: 'true',
      requiresSignature: 'true',
    };
    expect(await reports.write(open)).toBe(true);
    const preview = await decisions.preview(open, WORK_ARTIFACT_LEGAL_NOTICE);
    if (!preview) throw new Error('Missing change report');
    expect(preview.draft.content.priceBasis).toBe(priceBasis);
    await review(preview, async (read) => {
      const shown = read();
      for (const value of [
        'Abrechnung',
        label,
        'Rohr verlängert',
        'Umbau',
        'Bauleitung',
        '90',
        'Tatsächliche Arbeitsminuten 0',
        'Kupfer',
        'Stahl',
        'Autorisiert',
        'Frau Beispiel',
        'Schriftlich auf dem Nachweis',
        '24.12.2026',
        'Ein Tag später',
        'Kundenentscheidung erforderlich',
        'Unterschrift erforderlich',
      ])
        expect(shown).toContain(value);
      expect(shown).not.toContain(other);
      expect(shown).not.toContain('€');
      expect(shown).not.toContain('Den Betrag trägt das Büro ein.');
    });
  });

test('an optional note stays with its own frozen measurement line', async () => {
  const { CustomerReport } = await import('./customer-report');
  const { preview } = await previewing();
  const draft: CustomerPreview['draft'] = {
    ...preview.draft,
    kind: 'measurement',
    content: {
      measurementLines: [
        { description: 'Rohr', quantity: '2', unit: 'meter', note: 'Hinter der Wand' },
        { description: 'Ventil', quantity: '1', unit: 'piece', note: 'Unter dem Becken' },
      ],
    },
  };
  const host = textHost();
  try {
    act(() => host.root.render(createElement(CustomerReport, { draft })));
    expect(host.text().replace(/\s+/g, ' ')).toContain(
      'Rohr 2 m Hinter der Wand Ventil 1 Stk. Unter dem Becken',
    );
  } finally {
    host.close();
  }
});

test('the fresh customer sees only the current revision, with empty answers and no comparison', async () => {
  const { wire, reports, decisions, id } = await waitingDecision();
  wire.changeRevision = true;
  await reports.send();
  const view = await decisions.compare(id);
  if (typeof view === 'string' || !view.preview) throw new Error('Missing second revision');
  await review(view.preview, async (read) => {
    expect(read()).toContain('Version 2');
    expect(read()).toContain('Ventil und Dichtung ersetzt');
    for (const worker of [
      'Reparatur',
      'Testgrund',
      'Mit Vorbehalt bestätigt',
      'Unterschriebene Version',
      'Dem Büro überlassen',
    ])
      expect(read()).not.toContain(worker);
    await press('Unterschrift starten');
    expect(read()).toContain('Bitte den Namen angeben.');
    expect(read()).toContain('Bitte eine Entscheidung wählen.');
    await press('Ohne Antwort zurück');
    expect(back).toHaveBeenCalledTimes(1);
  });
  expect(await decisions.status(id)).toMatchObject({ progress: 'office_changed' });
});
