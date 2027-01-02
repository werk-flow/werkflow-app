'use client';

import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

import { FormLayout } from '@/components/shared/form-layout';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { getSettingsRoute } from '@/lib/settings/sections';
import { KiOrganizationMemoryFrame } from './ki-organization-memory-frame';
import { useSettingsHeader } from './use-settings-header';

const MESSAGE = 'Einstellungen konnten nicht geladen werden';

/** The settings when the membership read failed: the page keeps its title and navigation. */
export function SettingsLoadError(): ReactElement {
  const { section, knowledge } = getSettingsRoute(usePathname());
  const header = useSettingsHeader(section.slug);
  if (knowledge)
    return (
      <KiOrganizationMemoryFrame>
        <RegionLoadError title={MESSAGE} />
      </KiOrganizationMemoryFrame>
    );
  return <FormLayout header={header} state={{ kind: 'failed', message: MESSAGE }} />;
}
