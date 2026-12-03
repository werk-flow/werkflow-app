import { addLocalDays } from '@/lib/date-time/berlin';
import type { MaintenanceDueStatus } from './types';

/**
 * A due item is überfällig while it is still owed (open, or with a visit job
 * but no recorded outcome) and its due date lies before `today`, the Berlin
 * calendar day. Dates are ISO `YYYY-MM-DD`, so they compare as strings.
 * `read_maintenance_workspace_page` applies the same rule in the database.
 */
export function isMaintenanceDueOverdue(
  due: { dueDate: string; status: MaintenanceDueStatus },
  today: string,
): boolean {
  return (due.status === 'open' || due.status === 'visit_created') && due.dueDate < today;
}

/**
 * An open due item, one without a visit job, belongs in Aufgaben while it is
 * überfällig or due within the lead time: on `today` or up to
 * the organization’s lookahead in Berlin days after it. A visit job, an exception or
 * a completion takes it out. `read_manager_attention_sets` returns the
 * candidates through at least the previous build's fixed window, with a
 * day of midnight slack; this rule decides the exact configured window.
 */
export function isMaintenanceDueForAufgaben(
  due: { dueDate: string; status: MaintenanceDueStatus },
  today: string,
  lookaheadDays: number,
): boolean {
  return due.status === 'open' && due.dueDate <= addLocalDays(today, lookaheadDays);
}
