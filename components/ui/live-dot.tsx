import type * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Someone is working on this job right now, never a state. The solid dot stays and a copy behind it grows and fades, on
 * the compositor alone; under reduced motion only the solid dot shows. `className` places it.
 */
export function LiveDot({ className }: { className?: string }): React.ReactNode {
  return (
    <span
      data-slot="live-dot"
      title="Jemand arbeitet gerade an diesem Auftrag"
      className={cn('relative inline-flex size-2.5 shrink-0', className)}
    >
      <span className="absolute inset-0 rounded-full bg-ongoing-mid opacity-75 motion-safe:animate-ping" />
      <span className="relative size-full rounded-full bg-ongoing-mid" />
    </span>
  );
}
