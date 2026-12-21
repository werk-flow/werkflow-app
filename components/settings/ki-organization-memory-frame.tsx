import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { TextLink } from '@/components/ui/text-link';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { getSettingsHref } from '@/lib/settings/sections';

/** „Was WerkFlow KI über den Betrieb weiß“: the way back and the title above the page and its skeleton. */
export function KiOrganizationMemoryFrame({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <TextLink href={getSettingsHref('organisation')}>Zurück zu Organisation</TextLink>
        <SectionTitle as="h2">Was {AI_PRODUCT_NAME} über den Betrieb weiß</SectionTitle>
      </div>
      {children}
    </div>
  );
}
