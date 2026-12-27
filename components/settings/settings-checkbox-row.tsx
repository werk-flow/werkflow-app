import type { ReactNode } from 'react';

import { Skeleton } from '@/components/ui/skeleton';

/** A checkbox with its words: the whole row is one 44 px target. */
export function SettingsCheckboxRow({ label, checkbox }: { label: ReactNode; checkbox: ReactNode }) {
  return (
    <label className="flex min-h-11 min-w-0 items-center gap-2.5 text-action">
      {checkbox}
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </label>
  );
}

/** The row's `ListCheckbox` while its value loads. */
export const SETTINGS_CHECKBOX_PLACEHOLDER = <Skeleton className="size-4.5 shrink-0 rounded-xs" />;
