'use client';

import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { FormLayout } from '@/components/shared/form-layout';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { getSettingsRoute } from '@/lib/settings/sections';
import { useSettingsHeader } from './use-settings-header';

const MESSAGE = 'Einstellungen konnten nicht geladen werden';

/** The settings when the membership read failed: a page that draws its own frame keeps its title and navigation. */
export function SettingsLoadError(): ReactElement {
  const { section, ownsFrame } = getSettingsRoute(usePathname());
  const header = useSettingsHeader(section.slug);
  return ownsFrame ? (
    <FormLayout header={header} state={{ kind: 'failed', message: MESSAGE }} />
  ) : (
    <RegionLoadError title={MESSAGE} />
  );
}
