'use client';

import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { AREA_COLUMN, PageBody, PageShell } from '@/components/shared/page-shell';
import { getSettingsRoute } from '@/lib/settings/sections';
import type { OrgRole } from '@/lib/roles';
import { SettingsNav, SettingsNavColumn } from './settings-nav';
import { useSettingsNavigation } from './use-settings-header';

/**
 * The settings path that decides the frame. Next keeps the settings mounted but hidden behind another area,
 * whose path must not frame them anew: the page would lose what the person typed and did not save.
 */
function useSettingsPathname(): string {
  const pathname = usePathname();
  const [last, setLast] = useState(pathname);
  if (pathname === last || !pathname.startsWith('/einstellungen')) return last;
  setLast(pathname);
  return pathname;
}

export function SettingsShell({ children }: { children: ReactNode }) {
  const { activeOrg } = useOrganization();
  // Until membership arrives, show only the links common to every role.
  const role = activeOrg?.role ?? 'employee';
  const nav = useSettingsNavigation();
  const route = getSettingsRoute(useSettingsPathname());
  const { ownsFrame } = route;
  return (
    <PageShell className="bg-background" rail={<SettingsNavColumn {...nav} />}>
      {!ownsFrame && <PageHeader title="Einstellungen" nav={<SettingsNav {...nav} />} />}
      {/* One place for the page in both frames: Next keeps a left page's entries in it. */}
      <PageBody className="min-w-0 pt-3" passThrough={ownsFrame}>
        <div {...(ownsFrame ? { className: 'contents' } : { style: AREA_COLUMN })}>
          {!ownsFrame && <SectionHeading route={route} role={role} organization={activeOrg?.name} />}
          {children}
        </div>
      </PageBody>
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
