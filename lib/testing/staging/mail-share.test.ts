import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DAILY_TEST_MAILS, MAILS_PER_RUN, mailShareRefusal, testMailsIn, testMailsQuery } from './mail-share';

test('a journey starts while its own mails still fit the share, and not one mail later', () => {
  const last = DAILY_TEST_MAILS - MAILS_PER_RUN.invoice;
  expect(mailShareRefusal('invoice', last)).toBeNull();
  expect(mailShareRefusal('invoice', last + 1)).toContain(`${last + 1} test mails today`);
  expect(mailShareRefusal('smoke', last + 1)).toBeNull();
});

test("the share leaves production most of Resend's 100 mails", () => {
  expect(DAILY_TEST_MAILS).toBeLessThan(50);
});

test('the count starts at midnight UTC, when Resend starts its day', () => {
  // 00:30 in Berlin still belongs to the day before.
  const query = testMailsQuery(new Date('2026-12-31T23:30:00.000Z'));
  expect(query.get('iso_timestamp_start')).toBe('2026-12-31T00:00:00.000Z');
  expect(query.get('iso_timestamp_end')).toBe('2026-12-31T23:31:00.000Z');
});

test('an answer without exactly one count throws instead of reading as no mails', () => {
  expect(testMailsIn({ result: [{ mails: 107 }] })).toBe(107);
  for (const answer of [
    { result: [] },
    { error: 'timeout' },
    { error: 'timeout', result: [{ mails: 0 }] },
    { result: [{ mails: null }] },
    { result: [{ mails: -1 }] },
    null,
  ])
    expect(() => testMailsIn(answer)).toThrow();
});

// check:changed scans .claude/skills/staging-journey/SKILL.md
test("the skill states each journey's mails and the share", () => {
  const skill = readFileSync(
    resolve(import.meta.dir, '../../../.claude/skills/staging-journey/SKILL.md'),
    'utf8',
  );
  for (const [journey, mails] of Object.entries(MAILS_PER_RUN))
    expect(skill).toMatch(new RegExp(`^bun run staging:${journey} .*\\b${mails} mails\\b`, 'm'));
  expect(skill).toContain(`${DAILY_TEST_MAILS} test mails a day`);
});
