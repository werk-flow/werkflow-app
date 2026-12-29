import { expect, test } from 'bun:test';
import {
  blockerWords,
  doneCount,
  evidenceStatus,
  executionWord,
  instructionDetails,
  materialFacts,
  whenLine,
} from './visit-messages';

test('the visits of today win over the planned day', () => {
  const visits = [
    { startAt: '2026-12-23T06:30:00.000Z', endAt: '2026-12-23T11:00:00.000Z' },
    { startAt: null, endAt: null },
  ];
  const job = { plannedDate: '2026-12-24', plannedTime: '07:30:00' };
  expect(whenLine({ visits }, job)).toBe('Heute 07:30–12:00 Uhr, Ganztägig');
  expect(whenLine(null, job)).toBe('24.12.2026, 07:30 Uhr');
  expect(whenLine(null, { ...job, plannedTime: null })).toBe('24.12.2026');
  expect(whenLine(null, { plannedDate: null, plannedTime: null })).toBe('Noch kein Termin geplant');
});

test('a code this version does not know shows no code', () => {
  expect([executionWord('later'), executionWord('toString')]).toEqual([
    'Arbeitsstand unbekannt',
    'Arbeitsstand unbekannt',
  ]);
  expect(evidenceStatus('later')).toBeNull();
});

test('a blocker says its reason, what is next and when the office looks again', () => {
  const blocker = {
    id: '1',
    kind: 'blocker',
    reason: 'material',
    details: 'Rohr fehlt',
    nextReviewDate: '2026-12-24',
  };
  expect(blockerWords(blocker)).toEqual({
    title: 'Material',
    details: 'Rohr fehlt',
    review: 'Wiedervorlage: 24.12.2026',
  });
  expect(blockerWords({ ...blocker, kind: 'parking', details: null, nextReviewDate: null })).toEqual({
    title: 'Geparkt',
    details: 'Kein nächster Schritt beschrieben.',
    review: 'Wiedervorlage: Ohne Datum',
  });
  expect(blockerWords({ ...blocker, reason: null }).title).toBe('Kontext fehlt (Altbestand)');
});

test('an instruction names its group and what may be left out, as on the web', () => {
  const item = {
    id: '1',
    content: 'Filter wechseln',
    itemKind: 'checklist',
    groupLabel: null,
    notes: null,
    requirementState: 'required',
    isCompleted: true,
    completionVersion: 1,
  };
  expect(instructionDetails(item)).toBeNull();
  expect(instructionDetails({ ...item, groupLabel: 'Keller' })).toBe('Keller · Checkliste · Erforderlich');
  expect(instructionDetails({ ...item, itemKind: 'task', requirementState: 'optional' })).toBe(
    'Aufgabe · Optional',
  );
  expect(doneCount([item, { ...item, isCompleted: false }])).toBe('1 von 2');
});

test('material says what is planned and what was booked, and no zero', () => {
  const line = {
    id: '1',
    itemId: '2',
    name: 'Kupferrohr',
    unit: 'meter',
    plannedQuantity: 4,
    takenQuantity: 2.5,
    jobTakenQuantity: 3,
    jobUsedQuantity: 0,
    jobReturnedQuantity: 1,
    preferredLocation: null,
    usedQuantity: 0,
    returnedQuantity: 1,
  };
  expect(materialFacts(line)).toEqual([
    'Bedarf 4 Meter',
    '2,5 Meter entnommen · 1 Meter zurück · 1,5 Meter noch offen',
  ]);
  expect(materialFacts({ ...line, plannedQuantity: 0, takenQuantity: 0, returnedQuantity: 0 })).toEqual([]);
});
