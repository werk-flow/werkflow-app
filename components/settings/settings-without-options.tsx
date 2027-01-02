'use client';

import { EmptyStateSkeleton } from '@/components/loading-states/empty-state-skeleton';
import { FormLayout } from '@/components/shared/form-layout';
import type { SettingsSectionSlug } from '@/lib/settings/sections';
import { useSettingsHeader } from './use-settings-header';

const NO_OPTIONS = {
  title: 'Noch keine Einstellungen',
  reason: 'Für diesen Bereich gibt es noch nichts einzustellen.',
  nextStep: 'Sobald es Einstellungen gibt, findest du sie hier.',
};

/**
 * A settings area without options yet, and the same page while it loads. Its `loading.tsx` takes it through
 * `SettingsSectionSkeleton`: imported there directly, it cuts a script of every cold start in two.
 */
export function SettingsWithoutOptions({
  slug,
  loading = false,
}: {
  slug: SettingsSectionSlug;
  loading?: boolean;
}) {
  return (
    <FormLayout
      header={useSettingsHeader(slug)}
      state={{
        kind: 'empty',
        empty: NO_OPTIONS,
        ...(loading && { placeholder: <EmptyStateSkeleton {...NO_OPTIONS} /> }),
      }}
    />
  );
}
