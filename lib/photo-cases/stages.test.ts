import { describe, expect, test } from 'bun:test';

import { furtherLinkAction, isReminderDue, PHOTO_CASE_STAGES, stageColumns, stageDate } from './stages';

const CREATED = '2026-12-01T08:00:00.000Z';
const LATER = '2026-12-01T09:00:00.000Z';
const NEW_CASE = {
  started_at: CREATED,
  link_opened_at: null,
  photos_at: null,
  checked_at: null,
  received_at: null,
};
const REACHED = {
  gesendet: NEW_CASE,
  geoeffnet: { ...NEW_CASE, link_opened_at: LATER },
  fotos: { ...NEW_CASE, link_opened_at: LATER, photos_at: LATER },
  geprueft: { ...NEW_CASE, link_opened_at: LATER, photos_at: LATER, checked_at: LATER },
  bereit: { ...NEW_CASE, link_opened_at: LATER, photos_at: LATER, checked_at: LATER, received_at: LATER },
};

/** The stages whose stored times, as the page's reads ask for them, match the case. */
const stagesOf = (row: Readonly<Record<keyof typeof NEW_CASE, string | null>>) =>
  PHOTO_CASE_STAGES.filter((stage) => {
    const { reached, open } = stageColumns(stage);
    return row[reached] !== null && open.every((column) => row[column] === null);
  });

describe('stageColumns', () => {
  for (const stage of PHOTO_CASE_STAGES) {
    test(`places the case at ${stage}`, () => expect(stagesOf(REACHED[stage])).toEqual([stage]));
  }

  test('a check that never ran holds no sent case back', () => {
    expect(stagesOf({ ...REACHED.bereit, checked_at: null })).toEqual(['bereit']);
    expect(stagesOf({ ...NEW_CASE, received_at: LATER })).toEqual(['bereit']);
  });

  test('every combination of times stands in exactly one stage', () => {
    const times = [null, LATER];
    for (const link_opened_at of times)
      for (const photos_at of times)
        for (const checked_at of times)
          for (const received_at of times)
            expect(
              stagesOf({ started_at: CREATED, link_opened_at, photos_at, checked_at, received_at }),
            ).toHaveLength(1);
  });
});

describe('stageDate', () => {
  const LATEST_LINK = '2026-12-04T08:00:00.000Z';
  const times = { ...REACHED.bereit, link_issued_at: LATEST_LINK, photos_at: '2026-12-02T08:00:00.000Z' };

  test('a sent link shows the latest one, so a reminded customer looks reminded', () => {
    expect(stageDate('gesendet', times)).toBe(LATEST_LINK);
  });

  test('every other stage shows when the customer reached it', () => {
    expect(stageDate('geoeffnet', times)).toBe(LATER);
    expect(stageDate('fotos', times)).toBe('2026-12-02T08:00:00.000Z');
  });
});

test('only a due reminder with a working link says „Erinnern“', () => {
  expect(furtherLinkAction({ reminderDue: true, linkExpired: true }).label).toBe('Neuer Link');
  expect(furtherLinkAction({ reminderDue: true, linkExpired: false }).label).toBe('Erinnern');
  expect(furtherLinkAction({ reminderDue: false, linkExpired: false }).label).toBe('Neuer Link');
});

describe('isReminderDue', () => {
  const link = { photos_at: null, received_at: null, link_issued_at: CREATED, request_open: null };
  const twoDaysOn = new Date('2026-12-03T08:00:00.000Z');

  test('from two days after the latest link without a photo', () => {
    expect(isReminderDue(link, twoDaysOn)).toBe(true);
    expect(isReminderDue(link, new Date(twoDaysOn.getTime() - 1))).toBe(false);
  });

  test('never once a photo or the whole case arrived', () => {
    expect(isReminderDue({ ...link, photos_at: LATER }, twoDaysOn)).toBe(false);
    expect(isReminderDue({ ...link, received_at: LATER }, twoDaysOn)).toBe(false);
  });

  test('for something asked later only while its Anfrage is open', () => {
    expect(isReminderDue({ ...link, request_open: true }, twoDaysOn)).toBe(true);
    expect(isReminderDue({ ...link, request_open: false }, twoDaysOn)).toBe(false);
  });
});
