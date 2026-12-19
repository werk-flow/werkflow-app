import { expect, test } from 'bun:test';
import { kiStarterCard } from '@/lib/ui/ki-starters';

// 10:00 in Berlin on 2026-12-16.
const NOW = new Date('2026-12-16T09:00:00.000Z');

test('a count card names its Aufträge, one in the singular', () => {
  expect(kiStarterCard({ kind: 'ohne_termin', count: 6 }, NOW)).toEqual({
    question: 'Welche Aufträge haben noch keinen Termin?',
    message: 'Welche Aufträge haben noch keinen Termin?',
    meta: '6 Aufträge',
  });
  expect(kiStarterCard({ kind: 'geparkt', count: 1 }, NOW).meta).toBe('1 Auftrag');
  expect(kiStarterCard({ kind: 'kunde', customer: 'Familie Berger', count: 2 }, NOW)).toEqual({
    question: 'Was ist bei Familie Berger offen?',
    message: 'Was ist bei Familie Berger offen?',
    meta: '2 Aufträge',
  });
});

test('the Anfrage card asks by customer and sends the number the tool finds it by', () => {
  expect(
    kiStarterCard(
      {
        kind: 'anfrage',
        number: 'ANF-2026-0042',
        customer: 'Erika Musterfrau',
        receivedAt: '2026-12-16T07:14:00Z',
      },
      NOW,
    ),
  ).toEqual({
    question: 'Fasse die Anfrage von Erika Musterfrau zusammen',
    message: 'Fasse die Anfrage ANF-2026-0042 von Erika Musterfrau zusammen',
    meta: 'heute, 08:14',
  });
  const unnamed = kiStarterCard(
    { kind: 'anfrage', number: 'ANF-2026-0043', customer: null, receivedAt: '2026-12-16T07:14:00Z' },
    NOW,
  );
  expect([unnamed.question, unnamed.message]).toEqual([
    'Fasse die Anfrage ANF-2026-0043 zusammen',
    'Fasse die Anfrage ANF-2026-0043 zusammen',
  ]);
});

test.each([
  ['2026-12-16T07:14:00Z', 'heute, 08:14'],
  // 23:30 Berlin on the 15th is yesterday; 00:30 Berlin on the 16th today, though still the 15th in UTC.
  ['2026-12-15T22:30:00Z', 'gestern, 23:30'],
  ['2026-12-15T23:30:00Z', 'heute, 00:30'],
  ['2026-12-12T08:05:00Z', '12.12., 09:05'],
  ['2025-12-30T08:05:00Z', '30.12.2025, 09:05'],
])('an Anfrage received at %s reads „%s“', (receivedAt, meta) => {
  expect(kiStarterCard({ kind: 'anfrage', number: 'ANF-1', customer: null, receivedAt }, NOW).meta).toBe(
    meta,
  );
});
