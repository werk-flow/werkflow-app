'use client';

import type { ReactNode, Ref } from 'react';

import { useFieldContext } from '@/components/ui/field';

/** Several checkbox rows as the one control of their `Field`: two columns on desktop, one on a phone. */
export function SettingsCheckboxGroup({
  children,
  groupRef,
}: {
  children: ReactNode;
  /** Takes the focus when a save without a choice is refused. */
  groupRef?: Ref<HTMLDivElement> | undefined;
}) {
  const field = useFieldContext();
  return (
    <div
      ref={groupRef}
      id={field?.controlId}
      role="group"
      tabIndex={-1}
      aria-labelledby={field?.labelId}
      aria-describedby={field?.describedBy}
      className="grid grid-cols-1 rounded-md focus-control sm:gap-x-6 md:grid-cols-2"
    >
      {children}
    </div>
  );
}
