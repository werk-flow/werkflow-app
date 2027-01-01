import { expect, test } from 'bun:test';

import { PHOTO_MOTIFS } from '../../photo-cases/customer-motifs';
import { OWNER_BUSINESS, OWNER_CASES, ownerCaseCounts } from './owner-test';

test('the chart shows a customer in every stage', () => {
  expect(ownerCaseCounts()).toEqual([
    { stage: 'gesendet', count: 2 },
    { stage: 'geoeffnet', count: 1 },
    { stage: 'fotos', count: 1 },
    { stage: 'geprueft', count: 1 },
    { stage: 'bereit', count: 2 },
  ]);
});

test('every customer has a name and a number of their own, from the range no phone uses', () => {
  const numbers = [OWNER_BUSINESS.profile.Telefon, ...OWNER_CASES.map(({ phone }) => phone)];
  for (const number of numbers) expect(number).toMatch(/^030 23125 \d{3}$/);
  expect(new Set(numbers).size).toBe(numbers.length);
  const names = [OWNER_BUSINESS.customer, ...OWNER_CASES.map(({ name }) => name)];
  expect(new Set(names).size).toBe(names.length);
});

test('no customer hands over more photos than the topic asks for', () => {
  for (const prepared of OWNER_CASES)
    if ('topic' in prepared)
      expect(prepared.pictures.length, prepared.name).toBeLessThanOrEqual(
        PHOTO_MOTIFS[prepared.topic].length,
      );
});
