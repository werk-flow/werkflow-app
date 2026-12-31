import type { OrganizationDocument } from '@/lib/documents/types';
import type { SiteContact } from '@/lib/service-cases/site-contact';
import type { MaintenanceCoverageItem, MaintenancePlanItem } from './types';

export type MaintenanceContractDetail = {
  coverage: Omit<MaintenanceCoverageItem, 'runningPlanCount'>;
  /** Null when the one site's address and contact could not be read, and for a contract of every site. */
  site: SiteContact | null;
};

export type MaintenanceContractFiles = { coverageId: string; documents: OrganizationDocument[] };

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
