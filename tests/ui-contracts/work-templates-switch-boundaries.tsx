import { WorkTemplatesPageSkeleton } from '@/components/loading-states/work-templates-page-skeleton';
import { WorkTemplatesSwitchPlaceholder } from '@/components/loading-states/work-templates-switch-placeholder';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { BannerProvider } from '@/components/ui/banner';
import { ContractPathname } from './service-boundaries';

/** The switch scope supplies the destination as activeOrg, including null for a missing membership. */
export function WorkTemplatesSwitchFixture() {
  return (
    <ContractPathname value="/arbeitsvorlagen">
      <BannerProvider>
        <h1>Komponentenverträge</h1>
        {(['admin', 'buero', 'employee', null] as const).map((role) => (
          <OrganizationProvider
            key={role ?? 'unknown'}
            initialMemberships={
              role
                ? [{ orgId: role, name: role, uniqueCode: role, role, joinedAt: '2026-09-01T00:00:00Z' }]
                : []
            }
            initialActiveOrgId={role}
            initialActiveOrgCookieNeedsSync={false}
          >
            <section aria-label={role ?? 'unknown'}>
              <div role="group" aria-label="Platzhalter" className="h-dvh">
                <WorkTemplatesSwitchPlaceholder />
              </div>
              <div className="h-dvh">
                <WorkTemplatesPageSkeleton />
              </div>
            </section>
          </OrganizationProvider>
        ))}
      </BannerProvider>
    </ContractPathname>
  );
}
