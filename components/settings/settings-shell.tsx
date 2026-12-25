'use client';

import { usePathname } from 'next/navigation';
import { useMemo, type ComponentProps, type ReactNode } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { AREA_COLUMN, PageBody, PageShell } from '@/components/shared/page-shell';
import { getSettingsNavigation, getSettingsRoute } from '@/lib/settings/sections';
import type { OrgRole } from '@/lib/roles';
import { SettingsNav, SettingsNavColumn } from './settings-nav';

export function SettingsShell({
  picker,
  children,
}: Pick<ComponentProps<typeof SettingsNav>, 'picker'> & { children: ReactNode }) {
  const { activeOrg } = useOrganization();
  // Until membership arrives, show only the links common to every role.
  const role = activeOrg?.role ?? 'employee';
  const nav = useMemo(() => getSettingsNavigation(role), [role]);
  const route = getSettingsRoute(usePathname());
  return (
    <PageShell className="bg-background" rail={<SettingsNavColumn {...nav} />}>
      {route.ownsFrame ? (
        children
      ) : (
        <>
          <PageHeader title="Einstellungen" nav={<SettingsNav {...nav} picker={picker} />} />
          <PageBody className="min-w-0 pt-3">
            <div style={AREA_COLUMN}>
              <SectionHeading route={route} role={role} organization={activeOrg?.name} />
              {children}
            </div>
          </PageBody>
        </>
      )}
    </PageShell>
  );
}

function SectionHeading({
  route,
  role,
  organization,
}: {
  route: ReturnType<typeof getSettingsRoute>;
  role: OrgRole;
  organization: string | undefined;
}) {
  const { section, knowledge } = route;
  const readOnly = role === 'buero' && section.adminOnlyWrites && !knowledge;
  return (
    <div className="mb-6 flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0 space-y-1">
        <h2 data-area-title="" className="text-lg font-semibold wrap-anywhere">
          {section.label}
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{section.description}</p>
      </div>
      <div className="min-w-0 text-sm text-muted-foreground wrap-anywhere lg:text-right">
        <p>
          {section.scope === 'user'
            ? 'Persönliche Einstellungen'
            : `Gilt für ${organization ?? 'die aktive Organisation'}`}
        </p>
        {readOnly && (
          <p className="text-warning-text">
            Du kannst diesen Bereich einsehen, aber nur Admins können ihn bearbeiten.
          </p>
        )}
      </div>
    </div>
  );
}
