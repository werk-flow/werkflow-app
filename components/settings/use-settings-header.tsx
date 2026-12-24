'use client';

import { useMemo, type ComponentProps } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import type { Header } from '@/components/shared/form-body';
import { getSettingsHref, getSettingsNavigation, getSettingsRoute } from '@/lib/settings/sections';
import type { SettingsSectionSlug } from '@/lib/settings/sections';
import { SettingsNav } from './settings-nav';

export type SettingsPicker = ComponentProps<typeof SettingsNav>['picker'];

/**
 * The header of a settings page that draws its own frame (`PAGE_FRAMES` in lib/settings/sections.ts), for the
 * page and its loading screen. Only a screen that takes input passes the `picker` (settings-nav.tsx says why).
 */
export function useSettingsHeader(slug: SettingsSectionSlug, picker?: SettingsPicker): Header {
  const { activeOrg } = useOrganization();
  // Until membership arrives, show only the links common to every role, as the shell does.
  const role = activeOrg?.role ?? 'employee';
  const nav = useMemo(() => getSettingsNavigation(role), [role]);
  const { section } = getSettingsRoute(getSettingsHref(slug));
  return { title: section.label, nav: <SettingsNav {...nav} picker={picker} /> };
}
