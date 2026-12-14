import type { InviteRole } from '@/lib/invites/actions';
import type { Database } from '@werkflow/database-types';

/** A member's role in an organization, as the database enum names it. */
export type OrgRole = Database['public']['Enums']['org_role'];

/**
 * Whether a value from a form control names a role. `ROLE_LABELS` names every role the
 * enum knows, so the check needs no generated enum table in the client bundle.
 */
export function isOrgRole(value: string): value is OrgRole {
  return Object.hasOwn(ROLE_LABELS, value);
}

/**
 * German role labels with gender-inclusive format
 */
export const ROLE_LABELS: Readonly<Record<OrgRole, string>> = {
  admin: 'Admin',
  buero: 'Büro',
  employee: 'Handwerker/in',
};

/** Roles an invitation may grant, labelled from the one label table. */
export const INVITE_ROLE_OPTIONS: { value: InviteRole; label: string }[] = (
  ['buero', 'employee'] as const
).map((value) => ({ value, label: ROLE_LABELS[value] }));

/**
 * Whether a Büro member may change or remove a member with this role: an employee only. The
 * check is an allow-list, so a role this build does not know, such as one a newer release added
 * before a rollback, stays out of a Büro member's reach.
 */
export function bueroMayManage(role: string): boolean {
  return role === 'employee';
}

/**
 * Get the German label for a role
 */
export function getRoleLabel(role: OrgRole): string {
  return ROLE_LABELS[role];
}
