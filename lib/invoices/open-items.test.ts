import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { formatWholeEuros } from '@/lib/document-rendering/format';
import { openItemListParams, openItemSummary, parseOpenItemListQuery } from './open-items';

const OPENS_WITH = { side: 'customer', overdueOnly: false, search: '', page: 1 } as const;

test('the address keeps the side, the deadline, the search and the page, and an unknown value opens the customers', () => {
  const query = { side: 'supplier', overdueOnly: true, search: 'GS-30098 ', page: 3 } as const;
  const address = Object.fromEntries(
    Object.entries(openItemListParams(query)).map(([key, value]) => [key, String(value)]),
  );
  expect(address).toEqual({ bei: 'lieferanten', frist: 'ueberfaellig', q: 'GS-30098 ', page: '3' });
  expect(parseOpenItemListQuery(address)).toEqual(query);

  expect(Object.values(openItemListParams(OPENS_WITH))).toEqual([null, null, null, null]);
  expect(parseOpenItemListQuery({ bei: 'alle', frist: ['ueberfaellig'], q: ['a', 'b'], page: '-1' })).toEqual(
    OPENS_WITH,
  );
});

test('the summary names the side and leaves out what is not overdue', () => {
  const figure = { openCents: 0, overdueCents: 0, itemCount: 7, overdueCount: 3 };
  expect(openItemSummary('customer', figure)).toBe('7 offene Posten bei Kunden, 3 überfällig');
  expect(openItemSummary('supplier', { ...figure, itemCount: 1, overdueCount: 0 })).toBe(
    '1 offener Posten bei Lieferanten',
  );
});

test('a figure rounds to the nearest euro and keeps the sign with the number', () => {
  expect([1286509, 591950, 483735, 49, -49, -50].map(formatWholeEuros)).toEqual([
    '12.865\u00a0€',
    '5.920\u00a0€',
    '4.837\u00a0€',
    '0\u00a0€',
    '0\u00a0€',
    '-1\u00a0€',
  ]);
});

test('only the office reads or pays its own items, reads fail independently and a successful write refreshes the page', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/open-items-page-access.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
