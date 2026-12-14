import type { OrgRole } from '@/lib/roles';

/**
 * Office work is Admin and Büro work: planning, customers, invoices, other
 * members' records. An employee does only their own. The action context
 * computes `isManagerOrAbove` with this predicate, so every server refusal of
 * an employee and the view that hides the control ask the same rule
 * (lib/ui/role-prechecks.ts).
 */
export function canDoOfficeWork(role: OrgRole): role is 'admin' | 'buero' {
  return role === 'admin' || role === 'buero';
}
