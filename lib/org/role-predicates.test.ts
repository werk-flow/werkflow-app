import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { canAdminister } from './can-administer';
import { canDoOfficeWork } from './can-do-office-work';

const ROLES = ['admin', 'buero', 'employee'] as const;

test('office work is Admin and Büro work; administration is Admin work alone', () => {
  expect(ROLES.map((role) => canDoOfficeWork(role))).toEqual([true, true, false]);
  expect(ROLES.map((role) => canAdminister(role))).toEqual([true, false, false]);
});

// The actions need module mocks for identity, cookies and the database, which
// would leak into other test files; the fixture runs them in its own process.
test('with a role rule’s predicate false, the server refuses that role every sample action before it writes', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/role-predicate-boundaries.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
});
