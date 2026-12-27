'use client';

import { useMemo } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import type { Header } from '@/components/shared/form-body';
import { getSettingsHref, getSettingsNavigation, getSettingsRoute } from '@/lib/settings/sections';
import type { SettingsSectionSlug } from '@/lib/settings/sections';
import { SettingsNav } from './settings-nav';

/** The settings areas of the person's role. Until membership arrives, only those common to every role. */
export function useSettingsNavigation(): ReturnType<typeof getSettingsNavigation> {
  const { activeOrg } = useOrganization();
  const role = activeOrg?.role ?? 'employee';
  return useMemo(() => getSettingsNavigation(role), [role]);
}

// Reads the role itself: the organization's value changes with every address, and the page that was left
// stays mounted while hidden. Read in the page, it would draw the whole hidden page again.
function OwnSettingsNav() {
  return <SettingsNav {...useSettingsNavigation()} />;
}

/**
 * The header of a settings page that draws its own frame (`PAGE_FRAMES` in lib/settings/sections.ts), for the
 * page and its loading screen.
 */
export function useSettingsHeader(slug: SettingsSectionSlug): Header {
  const { section } = getSettingsRoute(getSettingsHref(slug));
  return {
    title: section.label,
    ...(slug === 'buchhaltung' && { description: section.description }),
    nav: <OwnSettingsNav />,
  };
}
