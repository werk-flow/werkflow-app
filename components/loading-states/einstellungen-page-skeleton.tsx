'use client';

import type { ReactElement } from 'react';
import { usePathname } from 'next/navigation';

import { SettingsShell } from '@/components/settings/settings-shell';
import { KiOrganizationMemorySkeleton } from './ki-memory-skeleton';
import { getSettingsRoute } from '@/lib/settings/sections';
import { SettingsSectionSkeleton } from './settings-section-skeleton';

/** The section skeleton of the current route, for boundaries that sit above the subpage (layout guard, org switch). */
export function EinstellungenContentSkeleton(): ReactElement {
  const { section, knowledge } = getSettingsRoute(usePathname());
  return knowledge ? <KiOrganizationMemorySkeleton /> : <SettingsSectionSkeleton slug={section.slug} />;
}

/**
 * Org-switch overlay: SwitchTargetScope supplies the destination membership, including its navigation.
 * Inert, because a loading screen takes no input and its focus would leave with it.
 */
export function EinstellungenPageSkeleton(): ReactElement {
  return (
    <div inert className="h-full">
      <SettingsShell>
        <EinstellungenContentSkeleton />
      </SettingsShell>
    </div>
  );
}
