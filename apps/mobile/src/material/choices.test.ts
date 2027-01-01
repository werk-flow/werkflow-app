import { expect, test } from 'bun:test';
import { materialBookingPayloadSchema } from '@werkflow/contracts/material';
import { anna, JOB } from '../photos/fixtures';
import type { StoredBooking } from './booking-store';
import { picksOf, targetOf } from './choices';
import { articleOf, LAGER, LINE, offlinePhone, PIPE, SEAL } from './fixtures';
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
      {
        id: LINE,
        ...article,
        plannedQuantity: 2,
        takenQuantity: 0,
        usedQuantity: 0,
        returnedQuantity: 0,
        jobTakenQuantity: 0,
        jobUsedQuantity: 0,
        jobReturnedQuantity: 0,
        preferredLocation: null,
      },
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
  lostAt: null,
};
/** The line the refused booking goes onto when it is made anew; null for a new one, undefined for no form. */
const lineOfAnew = (old: Partial<StoredBooking>, now = pack()): string | null | undefined =>
  targetOf({ jobId: JOB, replaces: 'old' }, now, materialLines(now, [{ ...refused, ...old }], JOB))?.lineId;

test('a refused booking goes anew onto its line, and a take onto a new one where the job has the line no more', () => {
  expect(lineOfAnew({})).toBe(LINE);
  expect(lineOfAnew({ newLine: true, lineId: 'made here' })).toBeNull();
  // The office put another article on the line.
  expect(lineOfAnew({}, pack(PIPE))).toBeNull();
  expect(lineOfAnew({}, pack(PIPE, true))).toBeNull();
  // Only an omitted line in a cut list can still have the original article.
  const omitted = pack(PIPE, true);
  omitted.materialLines.items = [];
  expect(lineOfAnew({}, omitted)).toBe(LINE);
  expect(lineOfAnew({ action: 'return' }, omitted)).toBe(LINE);
  const complete = pack();
  complete.materialLines.items = [];
  expect(lineOfAnew({ action: 'return', reason: 'not_found' }, complete)).toBeUndefined();
  expect(lineOfAnew({ action: 'use' }, complete)).toBeUndefined();
  expect(lineOfAnew({}, complete)).toBeNull();
  expect(lineOfAnew({ action: 'return' }, pack(PIPE))).toBeUndefined();
  expect(lineOfAnew({ action: 'use' }, pack(PIPE, true))).toBeUndefined();
  expect(lineOfAnew({ reason: 'forbidden' })).toBeUndefined();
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

test('the open picker follows the renewed pack while a chosen form keeps its article', () => {
  const before = picksOf(materialLines(pack(), [], JOB), [], [], '');
  const after = picksOf(materialLines(pack(PIPE), [], JOB), [articleOf(SEAL)], [], '');
  expect(before[0]?.article.itemId).toBe(SEAL.itemId);
  expect(after.map(({ article, line }) => [article.itemId, line?.id])).toEqual([
    [PIPE.itemId, LINE],
    [SEAL.itemId, undefined],
  ]);
});

test('catalog stock wins over recent stock in both directions for an unplanned take', () => {
  const full = articleOf(PIPE);
  const empty = { ...full, availableQuantity: 0, stockByLocation: [] };
  expect(picksOf([], [empty], [full], 'Rohr')[0]?.known).toEqual(full);
  expect(picksOf([], [full], [empty], 'Rohr')[0]?.known).toEqual(empty);
  expect(picksOf([], [empty], [], '')[0]?.known).toEqual(empty);
});

test('a failed stock lookup supplies no cached override for the selected catalog result', async () => {
  const { material } = await offlinePhone();
  expect(await material.article(SEAL)).toBe('failed');
});

test('a successful stock search without that article is distinct from a failed lookup', async () => {
  const { material, online } = await offlinePhone();
  await online();
  expect(await material.article(PIPE)).toBeNull();
  expect(await material.article(SEAL)).toEqual(articleOf(SEAL));
});

test('a booking note outside the contract never enters the queue and can be corrected', async () => {
  const { material, begin, box, held } = await offlinePhone();
  const max = materialBookingPayloadSchema.options[0].shape.note.unwrap().maxLength;
  if (max === null) throw new Error('Booking notes need a limit.');
  const draft = begin('take');
  const save = (note: string) => material.save(draft, { quantity: 1, place: LAGER, note });
  const note = 'x'.repeat(max);
  expect(await save(note + 'x')).toBe('invalid_note');
  expect(held()).toEqual([]);
  expect(await box.read(anna)).toEqual([]);
  expect(await save(' ' + note + ' ')).toBe('on_device');
  expect(material.state().bookings[0]?.note).toBe(note);
});

test('a booking note the database cannot hold is not saved, and an emoji is', async () => {
  const { material, begin, box, held } = await offlinePhone();
  const draft = begin('take');
  const save = (note: string) => material.save(draft, { quantity: 1, place: LAGER, note });
  for (const note of ['Rohr\u0000neu', 'Rohr neu \ud83d', '\udc00 Rohr neu'])
    expect(await save(note)).toBe('invalid_note');
  expect(held()).toEqual([]);
  expect(await box.read(anna)).toEqual([]);
  expect(await save('Rohr neu 😀')).toBe('on_device');
  expect(material.state().bookings[0]?.note).toBe('Rohr neu 😀');
});
