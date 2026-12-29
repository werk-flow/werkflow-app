import { expect, test } from 'bun:test';

import { caseUsage, checkChart } from './photo-link';
import { photoAttemptsQuery, scopedReadQuery } from './readers';

const first = 'df60dd17-eb18-4f90-b2e1-4e16c80f4d15';
const second = '847bb7bc-2a3a-48d0-81d1-eccac99ce962';
const attempt = {
  slot: 'geraet',
  run_id: first,
  input_tokens: 110,
  cache_read_tokens: 3,
  cache_write_tokens: 4,
  output_tokens: 20,
  cost_micro_usd: 102,
};

test('a case adds every call per photo, including cached input and fractions of a US cent', () => {
  expect(
    caseUsage(
      ['geraet', 'anzeige'],
      [{ ...attempt, slot: 'anzeige', run_id: second, cost_micro_usd: 1 }, attempt, attempt],
    ),
  ).toEqual({
    photos: [
      { calls: 2, input_tokens: 234, output_tokens: 40, usd_cents: 0.0204 },
      { calls: 1, input_tokens: 117, output_tokens: 20, usd_cents: 0.0001 },
    ],
    total: { calls: 3, input_tokens: 351, output_tokens: 60, usd_cents: 0.0205 },
  });
});

test('missing, repeated or unrelated photo runs and invalid charges cannot yield a case total', () => {
  expect(() => caseUsage(['geraet', 'anzeige'], [attempt])).toThrow();
  expect(() => caseUsage(['geraet', 'geraet'], [attempt])).toThrow();
  expect(() => caseUsage(['anzeige'], [attempt])).toThrow();
  expect(() => caseUsage(['geraet'], [{ ...attempt, cost_micro_usd: null }])).toThrow();
  expect(() => caseUsage(['geraet'], [{ ...attempt, input_tokens: -1 }])).toThrow();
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

test('release and progress reads stay in the organization and exclude text, keys and customer data', () => {
  for (const [table, columns] of [
    ['automation_releases', ['organization_id']],
    ['photo_case_progress', ['id', 'open_round_id', 'request_id']],
    ['photo_case_rounds', ['id', 'case_id', 'answered_at']],
  ] as const) {
    const read = { table, columns, organizationId: first };
    expect(scopedReadQuery(read)).toEqual({
      query: `select ${columns.join(', ')} from public.${table} where organization_id = $1::uuid`,
      parameters: [first],
    });
    for (const column of [
      'answer',
      'wanted',
      'customer_phone',
      'customer_name',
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

test('ledger calls belong to the initial files of one case and organization', () => {
  const { query, parameters } = photoAttemptsQuery(first, second);
  expect(parameters).toEqual([first, second]);
  expect(query).toContain('f.organization_id = $1::uuid and f.case_id = $2::uuid and f.round_id is null');
  expect(query).toContain('r.organization_id = f.organization_id');
  expect(query).toContain("r.idempotency_key = 'photo-check:' || f.case_id::text || ':' || f.id::text");
  expect(query).toContain('a.organization_id = r.organization_id and a.run_id = r.id');
  expect(query.split('from')[0]?.replace(/\s+/g, ' ')).toBe(
    'select f.slot, a.run_id, a.input_tokens, a.cache_read_tokens, a.cache_write_tokens, a.output_tokens, a.cost_micro_usd ',
  );
  expect(() => photoAttemptsQuery('invalid', second)).toThrow();
  expect(() => photoAttemptsQuery(first, 'invalid')).toThrow();
  expect(() =>
    scopedReadQuery({ table: 'ai_run_attempts', columns: ['run_id'], organizationId: first }),
  ).toThrow();
});
