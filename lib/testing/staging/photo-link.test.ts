import { expect, test } from 'bun:test';

import { caseUsage, checkChart } from './photo-link';
import { scopedReadQuery } from './readers';

const first = 'df60dd17-eb18-4f90-b2e1-4e16c80f4d15';
const second = '847bb7bc-2a3a-48d0-81d1-eccac99ce962';
const attempt = {
  run_id: first,
  input_tokens: 110,
  cache_read_tokens: 3,
  cache_write_tokens: 4,
  output_tokens: 20,
  cost_micro_usd: 102,
};

test('a case adds every call per photo, including cached input and fractions of a US cent', () => {
  expect(
    caseUsage([first, second], [{ ...attempt, run_id: second, cost_micro_usd: 1 }, attempt, attempt]),
  ).toEqual({
    photos: [
      { calls: 2, input_tokens: 234, output_tokens: 40, usd_cents: 0.0204 },
      { calls: 1, input_tokens: 117, output_tokens: 20, usd_cents: 0.0001 },
    ],
    total: { calls: 3, input_tokens: 351, output_tokens: 60, usd_cents: 0.0205 },
  });
});

test('missing, repeated or unrelated photo runs and invalid charges cannot yield a case total', () => {
  expect(() => caseUsage([first, second], [attempt])).toThrow();
  expect(() => caseUsage([first, first], [attempt])).toThrow();
  expect(() => caseUsage([second], [attempt])).toThrow();
  expect(() => caseUsage([first], [{ ...attempt, cost_micro_usd: null }])).toThrow();
  expect(() => caseUsage([first], [{ ...attempt, input_tokens: -1 }])).toThrow();
});

test('one customer moves through all five chart positions, without skipping, repeating or going back', () => {
  const charts = [
    [1, 0, 0, 0, 0],
    [0, 1, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, 1, 0],
    [0, 0, 0, 0, 1],
  ];
  expect(() => checkChart(charts)).not.toThrow();
  expect(() => checkChart(charts.slice(0, 4))).toThrow();
  for (const bad of [
    [0, 0, 0, 0, 0],
    [0, 1, 1, 0, 0],
    [0, 0, 0, 1, 0],
    [0, 1, 0, 0, 0],
    [0, 0, 2, 0, 0],
  ])
    expect(() => checkChart(charts.with(2, bad))).toThrow();
  expect(() => checkChart(charts.toReversed())).toThrow();
});

test('release and charge reads stay in the organization and exclude text, keys and customer data', () => {
  for (const [table, columns] of [
    ['automation_releases', ['organization_id']],
    ['ai_run_attempts', Object.keys(attempt)],
  ] as const) {
    const read = { table, columns, organizationId: first };
    expect(scopedReadQuery(read)).toEqual({
      query: `select ${columns.join(', ')} from public.${table} where organization_id = $1::uuid`,
      parameters: [first],
    });
    for (const column of [
      'idempotency_key',
      'model_id',
      'prompt_version',
      'name',
      'address',
      'phone',
      'text',
    ])
      expect(() => scopedReadQuery({ ...read, columns: [...columns, column] })).toThrow();
  }
});
