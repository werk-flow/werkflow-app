import type { MaintenanceCoverageItem, MaintenancePlanItem } from './types';

export type MaintenanceContractDetail = {
  coverage: Omit<MaintenanceCoverageItem, 'runningPlanCount'>;
};

export type MaintenanceContractPlanPage = {
  plans: MaintenancePlanItem[];
  total: number;
  page: number;
  today: string;
};

export function maintenanceContractHref(coverageNumber: string): string {
  return `/service/wartung/vertraege/${encodeURIComponent(coverageNumber)}`;
}

/** A page can end inside an Einsatzort; the next page repeats its heading. */
export function groupContractPlans<T extends Pick<MaintenancePlanItem, 'siteId' | 'siteName'>>(
  plans: readonly T[],
): Array<{ siteId: string; siteName: string; plans: T[] }> {
  const groups = new Map<string, { siteId: string; siteName: string; plans: T[] }>();
  for (const plan of plans) {
    const group = groups.get(plan.siteId) ?? { siteId: plan.siteId, siteName: plan.siteName, plans: [] };
    group.plans.push(plan);
    groups.set(plan.siteId, group);
  }
  return [...groups.values()];
}
