import { expect, test } from 'bun:test';
import { JOB } from '../photos/fixtures';
import type { StoredBooking } from './booking-store';
import { picksOf, targetOf } from './choices';
import { articleOf, LAGER, LINE, PIPE, SEAL } from './fixtures';
import { materialLines } from './lines';

const pack = (article = SEAL, overflow = false): NonNullable<Parameters<typeof targetOf>[1]> => ({
  job: {
    id: JOB,
    jobNumber: 'A-7',
    title: 'Heizung',
    requestedOutcome: null,
    priority: 'mittel',
    plannedDate: null,
    plannedTime: null,
    plannedWorkingMinutes: null,
    customerName: null,
    customerPhone: null,
    siteName: null,
    siteAddress: null,
    accessNotes: null,
    contactName: null,
    contactRole: null,
    contactPhone: null,
    project: null,
  },
  materialLines: {
    items: [
      { id: LINE, ...article, plannedQuantity: 2, takenQuantity: 0, usedQuantity: 0, returnedQuantity: 0 },
    ],
    overflow,
  },
});
const refused: StoredBooking = {
  operationId: 'old',
  lineId: LINE,
  jobId: JOB,
  jobLabel: 'Auftrag A-7',
  action: 'take',
  newLine: false,
  ...SEAL,
  quantity: 3,
  location: LAGER,
  note: null,
  capturedAt: '2026-12-24T12:00:00.000Z',
  state: 'refused',
  reason: 'version_conflict',
};
/** The line the refused booking goes onto when it is made anew; null for a new one, undefined for no form. */
const lineOfAnew = (old: Partial<StoredBooking>, now = pack()): string | null | undefined =>
  targetOf({ jobId: JOB, replaces: 'old' }, now, materialLines(now, [{ ...refused, ...old }], JOB))?.lineId;

test('a refused booking goes anew onto its line, and a take onto a new one where the job has the line no more', () => {
  expect(lineOfAnew({})).toBe(LINE);
  expect(lineOfAnew({ newLine: true, lineId: 'made here' })).toBeNull();
  // The office put another article on the line.
  expect(lineOfAnew({}, pack(PIPE))).toBeNull();
  // A cut list says nothing about the line.
  expect(lineOfAnew({}, pack(PIPE, true))).toBe(LINE);
  expect(lineOfAnew({ action: 'return' }, pack(PIPE))).toBe(LINE);
  // Somebody booked it anew already.
  expect(lineOfAnew({ state: 'waiting' })).toBeUndefined();
});

test('a step of a line books on it, and a link that names nothing of the job opens no form', () => {
  const lines = materialLines(pack(), [], JOB);
  expect(targetOf({ jobId: JOB, action: 'use', lineId: LINE }, pack(), lines)).toMatchObject({
    action: 'use',
    lineId: LINE,
    jobLabel: 'Auftrag A-7',
  });
  expect(targetOf({ jobId: JOB, action: 'use', lineId: 'another' }, pack(), lines)).toBeNull();
  expect(targetOf({ jobId: JOB, action: 'steal', lineId: LINE }, pack(), lines)).toBeNull();
  expect(targetOf({ jobId: JOB, action: 'take' }, pack(), lines)).toBeNull();
});

test('the articles to take are the job’s, the recent ones and the found ones, each once and on its line', () => {
  const lines = materialLines(pack(), [], JOB);
  const [seal, pipe] = [articleOf(SEAL), articleOf(PIPE)];
  const names = (...given: Parameters<typeof picksOf>) =>
    picksOf(...given).map(({ article, line, known }) => [article.name, line?.id ?? null, known !== null]);
  expect(names(lines, [], [], '')).toEqual([['Dichtung', LINE, false]]);
  expect(names(lines, [pipe, seal], [], '')).toEqual([
    ['Dichtung', LINE, true],
    ['Rohr', null, true],
  ]);
  expect(names(lines, [pipe], [], ' ROHR ')).toEqual([['Rohr', null, true]]);
  // The server may match by what the phone does not see in the article.
  expect(names(lines, [], [seal, pipe], 'großhandel')).toEqual([
    ['Dichtung', LINE, true],
    ['Rohr', null, true],
  ]);
});
