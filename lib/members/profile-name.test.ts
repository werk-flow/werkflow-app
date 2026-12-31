import { describe, expect, test } from 'bun:test';
import { RoundCountingDatabase } from '@/lib/testing/fixtures/postgrest-rounds';
import type { InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';
import { formatProfileName, getInitials, getNameInitials, getManagerAssigneeOptions } from './profile-name';

const ORGANIZATION = 'organization-1';
const OTHER_ORGANIZATION = 'organization-2';

function assigneeDatabase(tables: InMemoryTables) {
  return new RoundCountingDatabase(tables, (name) => {
    throw new Error(`Unexpected RPC ${name}`);
  });
}

async function assigneeOptions(tables: InMemoryTables, organizationId = ORGANIZATION) {
  const admin = assigneeDatabase(tables).client();
  const result = await getManagerAssigneeOptions(admin, organizationId);
  if (!result.success) throw new Error(result.error);
  return result.options;
}

describe('formatProfileName', () => {
  test('joins the name parts that exist', () => {
    expect(formatProfileName({ first_name: 'Erika', last_name: 'Muster', email: 'erika@example.test' })).toBe(
      'Erika Muster',
    );
    expect(formatProfileName({ first_name: null, last_name: 'Muster', email: 'erika@example.test' })).toBe(
      'Muster',
    );
    expect(formatProfileName({ first_name: 'Erika', last_name: '', email: null })).toBe('Erika');
  });

  test('falls back to the email address and then to a placeholder', () => {
    expect(formatProfileName({ first_name: null, last_name: null, email: 'erika@example.test' })).toBe(
      'erika@example.test',
    );
    expect(formatProfileName({ first_name: '', last_name: '', email: null })).toBe('Unbekannt');
  });
});

describe('getInitials', () => {
  test('uses the upper-cased first letter of each name part that exists', () => {
    expect(getInitials('erika', 'muster')).toBe('EM');
    expect(getInitials('Özlem', null)).toBe('Ö');
    expect(getInitials(null, 'Muster')).toBe('M');
    expect(getInitials(null, null)).toBe('');
  });

  test('takes the first and the last word of a whole name', () => {
    expect(getNameInitials('Anna Maria von Berg')).toBe('AB');
    expect(getNameInitials('Özlem')).toBe('Ö');
  });
});

describe('getManagerAssigneeOptions', () => {
  const tables: InMemoryTables = {
    organization_members: [
      { organization_id: ORGANIZATION, user_id: 'office', role: 'buero' },
      { organization_id: ORGANIZATION, user_id: 'owner', role: 'admin' },
      { organization_id: ORGANIZATION, user_id: 'worker', role: 'employee' },
      { organization_id: ORGANIZATION, user_id: 'no-profile', role: 'buero' },
      { organization_id: OTHER_ORGANIZATION, user_id: 'foreign-owner', role: 'admin' },
    ],
    profiles: [
      { id: 'office', first_name: 'Zoe', last_name: 'Zimmer', email: 'zoe@example.test' },
      { id: 'owner', first_name: 'Ärmel', last_name: 'Adam', email: 'adam@example.test' },
      { id: 'worker', first_name: 'Willi', last_name: 'Worker', email: 'willi@example.test' },
      { id: 'foreign-owner', first_name: 'Frieda', last_name: 'Fremd', email: 'frieda@example.test' },
    ],
  };

  test('offers the admin and office members of the organization, sorted by German collation', async () => {
    expect(await assigneeOptions(tables)).toEqual([
      { userId: 'owner', name: 'Ärmel Adam' },
      { userId: 'no-profile', name: 'Unbekannt' },
      { userId: 'office', name: 'Zoe Zimmer' },
    ]);
  });

  test('never offers field workers or members of another organization', async () => {
    const userIds = (await assigneeOptions(tables)).map((option) => option.userId);
    expect(userIds).not.toContain('worker');
    expect(userIds).not.toContain('foreign-owner');
    expect(await assigneeOptions(tables, OTHER_ORGANIZATION)).toEqual([
      { userId: 'foreign-owner', name: 'Frieda Fremd' },
    ]);
  });

  test('excludes suspended managers and blocked starts only in the requested organization', async () => {
    const options = await assigneeOptions({
      ...tables,
      employee_records: [
        { id: 'a', organization_id: ORGANIZATION, user_id: 'office' },
        { id: 'b', organization_id: ORGANIZATION, user_id: 'owner' },
        { id: 'c', organization_id: OTHER_ORGANIZATION, user_id: 'no-profile' },
      ],
      personnel_access_lifecycles: [
        { employee_record_id: 'a', state: 'suspended' },
        {
          employee_record_id: 'b',
          state: 'scheduled',
          scheduled_state: 'active',
          scheduled_for: '2000-01-01T00:00:00Z',
        },
        { employee_record_id: 'c', state: 'ended' },
      ],
      personnel_onboarding_requirements: [
        { id: 'blocker', employee_record_id: 'b', blocks_access: true, state: 'open' },
      ],
    });
    expect(options).toEqual([{ userId: 'no-profile', name: 'Unbekannt' }]);
  });

  test.each(['organization_members', 'personnel_access_lifecycles', 'profiles'])(
    'a failed %s read is load_failed, never an empty list',
    async (table) => {
      const database = assigneeDatabase(tables);
      database.failingTables.add(table);
      expect(await getManagerAssigneeOptions(database.client(), ORGANIZATION)).toEqual({
        success: false,
        error: 'load_failed',
      });
    },
  );

  test('returns no options for an organization without managers', async () => {
    expect(await assigneeOptions({ organization_members: [], profiles: [] })).toEqual([]);
  });
});
