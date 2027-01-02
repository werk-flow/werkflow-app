import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { OrgRole } from '@/lib/roles';

/** The places the field worker knows by another word than the office. */
export const ROLE_NAMES = {
  '/dashboard': { office: 'Start', field: 'Heute' },
  '/auftraege': { office: 'Aufträge', field: 'Meine Aufträge' },
  '/inventar': { office: 'Inventar', field: 'Lager' },
} as const;

/** The way back from a field worker's page to the list of their jobs. */
export const FIELD_JOBS_BACK = { label: ROLE_NAMES['/auftraege'].field, href: '/auftraege' } as const;

export type RoleNamedHref = keyof typeof ROLE_NAMES;

/** What a member with `role` calls the place, or null while the role is unknown: show a placeholder then. */
export function roleNameOf(href: RoleNamedHref, role: OrgRole | undefined): string | null {
  if (role === undefined) return null;
  return ROLE_NAMES[href][canDoOfficeWork(role) ? 'office' : 'field'];
}
