'use client';

import type { ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';
import { ORGANIZATION_MEMORY_LINK } from '@/components/settings/settings-card-texts';
import { SettingsNav } from '@/components/settings/settings-nav';
import { useSettingsNavigation } from '@/components/settings/use-settings-header';
import { AreaTextPage } from '@/components/shared/area-text-row';
import { getSettingsHref } from '@/lib/settings/sections';

function OrganizationScope() {
  const { activeOrg } = useOrganization();
  return <p className="wrap-anywhere">Gilt für {activeOrg?.name ?? 'die aktive Organisation'}</p>;
}

/** The same path, scope and settings navigation throughout the read. */
export function KiOrganizationMemoryFrame({ children }: { children: ReactNode }) {
  const { groups, ariaLabel } = useSettingsNavigation();
  return (
    <AreaTextPage
      title={ORGANIZATION_MEMORY_LINK}
      nav={<SettingsNav groups={groups} ariaLabel={ariaLabel} />}
      back={{ href: getSettingsHref('organisation'), label: 'Zurück zu Organisation' }}
      summary={<OrganizationScope />}
    >
      {children}
    </AreaTextPage>
  );
}
