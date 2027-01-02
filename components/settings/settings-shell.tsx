'use client';

import type { ReactNode } from 'react';

import { PageShell } from '@/components/shared/page-shell';
import { SettingsNavColumn } from './settings-nav';
import { useSettingsNavigation } from './use-settings-header';

/** The settings' navigation beside the page. Each page draws its own title, and below `lg` the link strip. */
export function SettingsShell({ children }: { children: ReactNode }) {
  return (
    <PageShell className="bg-background" rail={<SettingsNavColumn {...useSettingsNavigation()} />}>
      {children}
    </PageShell>
  );
}
