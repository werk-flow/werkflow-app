import { describe, expect, test } from 'bun:test';
import { Constants } from '@werkflow/database-types';
import { bueroMayManage, isOrgRole } from './roles';

describe('bueroMayManage', () => {
  test('a Büro member manages employees only, and never a role this build does not know', () => {
    expect(bueroMayManage('employee')).toBe(true);
    expect(bueroMayManage('buero')).toBe(false);
    expect(bueroMayManage('admin')).toBe(false);
    // A newer release may add a role; until this build knows it, the guard fails closed.
    expect(bueroMayManage('projektleitung')).toBe(false);
  });
});

test('isOrgRole names exactly the roles of the database enum', () => {
  for (const role of Constants.public.Enums.org_role) expect(isOrgRole(role)).toBe(true);
  for (const value of ['projektleitung', '', 'toString', '__proto__', 'constructor'])
    expect(isOrgRole(value)).toBe(false);
});
