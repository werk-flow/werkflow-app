import { ORGANIZATION_A, ORGANIZATION_B } from './action-boundary-world';
import type { InMemoryTables } from './in-memory-admin';

const ACTIVE_ID = '3a000000-0000-4000-8000-000000000001';
export const SUSPENDED_ID = '3a000000-0000-4000-8000-000000000002';
const BLOCKED_START_ID = '3a000000-0000-4000-8000-000000000003';
export const LEFT_ID = '3a000000-0000-4000-8000-000000000004';
const FOREIGN_ID = '3a000000-0000-4000-8000-000000000005';

/**
 * Office members of two organizations. In the caller's, one has access, one is suspended, one may not start yet and one
 * has left: no membership, and the profile is still there.
 */
export function seedManagerAssignees(tables: InMemoryTables): void {
  const office = (user_id: string, organization_id: string) => ({ user_id, organization_id, role: 'buero' });
  tables.organization_members = [
    office(ACTIVE_ID, ORGANIZATION_A),
    office(SUSPENDED_ID, ORGANIZATION_A),
    office(BLOCKED_START_ID, ORGANIZATION_A),
    office(FOREIGN_ID, ORGANIZATION_B),
  ];
  tables.profiles = [
    { id: ACTIVE_ID, first_name: 'Anna', last_name: 'Aktiv', email: 'anna@example.test' },
    { id: SUSPENDED_ID, first_name: 'Gesa', last_name: 'Gesperrt', email: 'gesa@example.test' },
    { id: BLOCKED_START_ID, first_name: 'Nele', last_name: 'Neu', email: 'nele@example.test' },
    { id: LEFT_ID, first_name: 'Emil', last_name: 'Ehemalig', email: 'emil@example.test' },
    { id: FOREIGN_ID, first_name: 'Frieda', last_name: 'Fremd', email: 'frieda@example.test' },
  ];
  tables.employee_records = [
    {
      id: 'suspended-record',
      organization_id: ORGANIZATION_A,
      user_id: SUSPENDED_ID,
      personnel_access_lifecycles: [{ state: 'suspended', scheduled_state: null, scheduled_for: null }],
      personnel_onboarding_requirements: [],
    },
    {
      id: 'blocked-start-record',
      organization_id: ORGANIZATION_A,
      user_id: BLOCKED_START_ID,
      personnel_access_lifecycles: [
        { state: 'scheduled', scheduled_state: 'active', scheduled_for: '2000-01-01T00:00:00Z' },
      ],
      personnel_onboarding_requirements: [{ id: 'blocker', blocks_access: true, state: 'open' }],
    },
  ];
}

/** The one person of {@link seedManagerAssignees} who can take over a record of the caller's organization. */
export const ASSIGNABLE_MANAGERS = [{ userId: ACTIVE_ID, name: 'Anna Aktiv' }];
