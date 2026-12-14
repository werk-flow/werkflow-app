import type { OrgRole } from '@/lib/roles';

/**
 * Administration is Admin work alone: the subscription, organization-wide
 * settings, releases and exports. The server refuses Büro and employees with
 * this predicate, and the view that hides the control asks it too
 * (lib/ui/role-prechecks.ts).
 */
export function canAdminister(role: OrgRole): role is 'admin' {
  return role === 'admin';
}
