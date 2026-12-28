import { expect, test } from 'bun:test';
import { WORK_ARTIFACT_KINDS, type WorkArtifactKind } from '@werkflow/contracts/work-artifact-types';
import { checkedForm, newReportForm, reportDraft, shownFields, type ReportForm } from './report-form';
import { shownMoment, typedDay, typedInstant } from './typed-moment';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const id = (last: number): string => `f0000000-0000-4000-8000-00000000000${last}`;
const form = (texts: Record<string, string>, more: Partial<ReportForm> = {}): ReportForm => {
  const blank = newReportForm(id(1), 'Auftrag 1', NOW, null);
  return { ...blank, ...more, texts: { ...blank.texts, ...texts } };
};
const GOOD = { title: 'Pumpe getauscht', performedWork: 'Umwälzpumpe ersetzt.' };

test('a day and a time are read as people type them on a number pad', () => {
  for (const [typed, day] of [
    ['24.12.2026', '2026-12-24'],
    [' 4.1.27 ', '2027-01-04'],
    ['24,12,2026', '2026-12-24'],
    ['24122026', '2026-12-24'],
    ['241226', '2026-12-24'],
    ['31.02.2026', null],
    ['24.13.2026', null],
    ['1122026', null],
    ['24.12.', null],
    ['', null],
  ] as const)
    expect(typedDay(typed), typed).toBe(day);
  for (const time of ['7:30', '07.30', '730', '0730'])
    expect(typedInstant('24.12.2026', time), time).toBe('2026-12-24T06:30:00.000Z');
  for (const time of ['24:00', '7:60', '7', '']) expect(typedInstant('24.12.2026', time), time).toBeNull();
  // In spring the clock jumps from 2 to 3.
  expect(typedInstant('28.03.2027', '02:30')).toBeNull();
  expect(shownMoment('2026-12-24T06:30:00.000Z')).toEqual({ day: '24.12.2026', time: '07:30' });
});

test('a new report is of now, and begins when the clock on the job did', () => {
  const { saved } = checkedForm({
    ...newReportForm(id(1), 'Auftrag 1', NOW, '2026-12-24T06:30:20.000Z'),
    texts: { ...newReportForm(id(1), 'Auftrag 1', NOW, '2026-12-24T06:30:20.000Z').texts, ...GOOD },
  });
  expect(saved).toEqual({
    title: 'Pumpe getauscht',
    kind: 'work_report',
    visibility: 'internal_only',
    capturedAt: '2026-12-24T12:00:00.000Z',
    content: { performedWork: 'Umwälzpumpe ersetzt.', visitStartedAt: '2026-12-24T06:30:00.000Z' },
  });
});

test('before preview the editor marks every field containing text the server cannot store', () => {
  const bad = 'Pumpe\0neu';
  const message = 'Ein Zeichen lässt sich nicht speichern. Bitte gib den Text neu ein.';
  const customer = form(
    { ...GOOD, summary: bad, customerStatement: 'Teil\ud800' },
    { visibility: 'customer_facing' },
  );
  expect(checkedForm(customer).problems).toEqual({ summary: message, customerStatement: message });
  const measurement = form(
    { ...GOOD, title: bad, performedWork: bad, measurementLocation: 'Bad' },
    {
      kind: 'measurement',
      lines: [{ id: id(2), description: bad, location: bad, quantity: '1', unit: 'meter' }],
    },
  );
  expect(checkedForm(measurement).problems).toEqual({
    title: message,
    performedWork: message,
    'measurementLineDescription.0': message,
    'measurementLineLocation.0': message,
  });
});

test('a broken rule of a draft stands at its field, in the web’s words', () => {
  const problemsOf = (texts: Record<string, string>, more?: Partial<ReportForm>) =>
    checkedForm(form(texts, more)).problems;
  expect(problemsOf({})).toEqual({
    title: 'Bitte gib einen Titel mit mindestens 3 Zeichen an.',
    performedWork: 'Bitte beschreibe die ausgeführten Arbeiten.',
  });
  expect(
    problemsOf({
      ...GOOD,
      visitStartedAt: '24.12.2026',
      'visitStartedAt.time': '1000',
      visitEndedAt: '24.12.2026',
      'visitEndedAt.time': '930',
    }),
  ).toEqual({ visitEndedAt: 'Das Ende muss nach dem Beginn liegen.' });
  expect(problemsOf({ ...GOOD, nextVisitAt: '7.1.2027' })).toEqual({
    nextVisitAt: 'Bitte gib Datum und Uhrzeit an.',
  });
  expect(problemsOf({ title: 'Aufmaß', measurementLocation: 'Keller' }, { kind: 'measurement' })).toBeNull();
  for (const length of [500, 501]) {
    const line = {
      id: id(2),
      description: 'x'.repeat(length),
      location: '',
      quantity: '1',
      unit: 'meter' as const,
    };
    const problems = problemsOf({ title: 'Aufmaß' }, { kind: 'measurement', lines: [line] });
    if (length === 500) expect(problems).toBeNull();
    else expect(problems?.['measurementLineDescription.0']).toBeDefined();
  }
  const line = { id: id(2), description: '', location: '', quantity: '0', unit: 'meter' as const };
  expect(problemsOf({ title: 'Aufmaß' }, { kind: 'measurement', lines: [line] })).toEqual({
    'measurementLineDescription.0': 'Bitte gib eine Bezeichnung an.',
    'measurementLineQuantity.0': 'Bitte gib eine Menge über 0 an.',
  });
  expect(
    problemsOf(
      {
        title: 'Extra',
        changeDescription: 'a',
        changeReason: 'b',
        requestedByContext: 'c',
        actualLaborMinutes: '1,5',
      },
      { kind: 'change_work' },
    ),
  ).toEqual({ actualLaborMinutes: 'Bitte gib die Zeit in ganzen Minuten an.' });
});

/** Something typed into every field of every kind. */
const EVERYTHING = Object.fromEntries(
  WORK_ARTIFACT_KINDS.flatMap((kind) => {
    const texts: Record<string, string> = { defectState: 'resolved', authorizationState: 'authorized' };
    const shown = shownFields({ kind, visibility: 'customer_facing', texts });
    return [...shown.kind, ...shown.customer].flatMap((field): [string, string][] => {
      if (field.type === 'moment') return [];
      if (field.type === 'day') return [[field.key, '24.12.2026']];
      if (field.type === 'minutes') return [[field.key, '90']];
      if (field.type === 'check') return [[field.key, 'true']];
      if (field.type === 'choice')
        return [[field.key, texts[field.key] ?? Object.keys(field.options).at(-1) ?? '']];
      return [[field.key, field.label]];
    });
  }),
);

test('the server takes every field of every kind, and never what belongs to another kind alone', () => {
  const lines = [
    { id: id(2), description: 'Rohr', location: 'Keller', quantity: '2,5', unit: 'meter' as const },
  ];
  const drafts = new Map(
    WORK_ARTIFACT_KINDS.map((kind): [WorkArtifactKind, ReturnType<typeof reportDraft>] => [
      kind,
      reportDraft(
        {
          reportId: id(3),
          jobId: id(4),
          form: form(
            {
              ...EVERYTHING,
              title: 'Alles',
              nextVisitAt: '15.1.2027',
              'nextVisitAt.time': '1000',
              visitStartedAt: '24.12.2026',
              'visitStartedAt.time': '0730',
              instructionItemId: id(5),
            },
            { kind, visibility: 'customer_facing', lines },
          ),
        },
        id(6),
        [{ linkId: id(7), documentId: id(8) }],
      ),
    ]),
  );
  for (const [kind, draft] of drafts) {
    expect(draft, kind).toMatchObject({
      kind,
      authorId: id(6),
      content: {
        instructionItemId: id(5),
        nextVisitAt: '2027-01-15T09:00:00.000Z',
        requiresSignature: true,
        // Typed before the person changed the kind: nothing typed is lost.
        performedWork: 'Ausgeführte Arbeiten',
        progress: 'Fortschritt',
      },
      photos: [{ linkId: id(7), documentId: id(8) }],
    });
    expect(draft?.content.visitStartedAt !== undefined, kind).toBe(kind === 'work_report');
    expect(draft?.content.measurementLines !== undefined, kind).toBe(kind === 'measurement');
    expect(draft?.content.defectSeverity !== undefined, kind).toBe(kind === 'defect');
    expect(draft?.content.authorizedBy !== undefined, kind).toBe(kind === 'change_work');
  }
});

test('what the person may not see is not sent', () => {
  const texts = {
    ...GOOD,
    changeDescription: 'a',
    changeReason: 'b',
    requestedByContext: 'c',
    authorizedBy: 'Frau Beispiel',
    requiresSignature: 'true',
  };
  const { saved } = checkedForm(form(texts, { kind: 'change_work' }));
  expect(saved?.content.authorizedBy).toBeUndefined();
  expect(saved?.content.requiresSignature).toBeUndefined();
  expect(
    checkedForm(form({ ...texts, authorizationState: 'rejected' }, { kind: 'change_work' })).saved?.content
      .authorizedBy,
  ).toBe('Frau Beispiel');
});

test('labor minutes use the shared range even with leading zeroes', () => {
  const texts = {
    title: 'Extra',
    changeDescription: 'a',
    changeReason: 'b',
    requestedByContext: 'c',
    actualLaborMinutes: '0000090',
  };
  expect(checkedForm(form(texts, { kind: 'change_work' })).saved?.content.actualLaborMinutes).toBe('0000090');
});
