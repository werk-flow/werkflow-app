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

/**
 * The header of a settings page that draws its own frame (`PAGE_FRAMES` in lib/settings/sections.ts), for the
 * page and its loading screen.
 */
export function useSettingsHeader(slug: SettingsSectionSlug): Header {
  const nav = useSettingsNavigation();
  const { section } = getSettingsRoute(getSettingsHref(slug));
  return {
    title: section.label,
    ...(slug === 'buchhaltung' && { description: section.description }),
    nav: <SettingsNav {...nav} />,
  };
}
