import type { OrgRole } from '@/lib/roles';

// Stands in for what the KI page's loading view (components/loading-states/ki-page-skeleton.tsx) reads
// from the app shell: the shell lists WerkFlow KI, and the person has the spec's role.

export const useKiReleased = (): boolean => true;

export function KiNotReleasedSkeleton(): null {
  return null;
}

export function useOrganization(): { activeOrg: { orgId: string; role: OrgRole } } {
  return {
    activeOrg: { orgId: '00000000-0000-4000-8000-0000000000a1', role: window.uiContractKiRole ?? 'buero' },
  };
}
