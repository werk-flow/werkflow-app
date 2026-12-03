import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getMaintenanceCatalogs } from '@/lib/maintenance/actions';
import type { MaintenanceTemplateOption } from '@/lib/maintenance/types';
import { getReplacementRenewalDate } from './actions';

/** One background read prepares the successor plan after its contract is saved. */
export async function getReplacementRenewalPlan(
  input: Parameters<typeof getReplacementRenewalDate>[0],
): Promise<ActionResult<{ nextDueDate: string | null; templates: MaintenanceTemplateOption[] }>> {
  const [date, catalogs] = await Promise.all([getReplacementRenewalDate(input), getMaintenanceCatalogs()]);
  if (!date.success) return date;
  if (!catalogs.success) return catalogs;
  return { success: true, nextDueDate: date.nextDueDate, templates: catalogs.catalogs.templates };
}
