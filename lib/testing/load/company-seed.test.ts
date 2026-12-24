// Rule test: the made-up company's day is one a field worker can start, and its SQL takes ids only.
import { expect, test } from 'bun:test';

import {
  clockedOutSql,
  COMPANY,
  countsSql,
  SEEDED_TABLES,
  timeSql,
  todaysJobNumbers,
  workSql,
} from './company-seed';

const org = '11111111-1111-4111-8111-111111111111';
const owner = '22222222-2222-4222-8222-222222222222';
const first = '33333333-3333-4333-8333-333333333333';

test('everybody has three different open jobs today, and at most two people share one', () => {
  const people = new Map<number, number>();
  for (let worker = 0; worker < COMPANY.fieldWorkers; worker += 1) {
    const jobs = todaysJobNumbers(worker);
    expect(new Set(jobs).size).toBe(COMPANY.visitsPerDay);
    for (const job of jobs) {
      expect(job).toBeGreaterThan(0);
      expect(job).toBeLessThanOrEqual(COMPANY.openJobs);
      people.set(job, (people.get(job) ?? 0) + 1);
    }
  }
  expect(Math.max(...people.values())).toBe(2);
});

test('the seed fills each table it later counts and removes', () => {
  const sql = workSql(org, owner, first) + timeSql(org, owner, first);
  const filled = new Set([...sql.matchAll(/insert into public\.(\w+)\(/g)].map((match) => match[1]));
  expect([...filled].sort()).toEqual([...SEEDED_TABLES].sort());
});

test('the SQL refuses a value that is no id or no instant', () => {
  expect(() => workSql("x'; drop table jobs; --", owner, first)).toThrow('ids only');
  expect(() => countsSql('x')).toThrow('id only');
  expect(() => clockedOutSql(org, 'yesterday')).toThrow('an instant');
});
