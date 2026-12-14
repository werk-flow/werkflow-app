import { describe, expect, test } from 'bun:test';
import { bueroMayManage } from './roles';

describe('bueroMayManage', () => {
  test('a Büro member manages employees only, and never a role this build does not know', () => {
    expect(bueroMayManage('employee')).toBe(true);
    expect(bueroMayManage('buero')).toBe(false);
    expect(bueroMayManage('admin')).toBe(false);
    // A newer release may add a role; until this build knows it, the guard fails closed.
    expect(bueroMayManage('projektleitung')).toBe(false);
  });
});
