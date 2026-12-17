import type { ReactElement } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * A `TabsList` that still loads: one bar as wide as its tabs. It draws the
 * boxes itself, because the real ones would add the tabs' code to a loading
 * screen. `className` takes the list's own height and padding.
 */
export function TabStripSkeleton({
  labels,
  className,
}: {
  /** The tabs' words, in their order. */
  labels: readonly string[];
  className?: string;
}): ReactElement {
  return (
    <Skeleton
      className={cn(
        'flex h-9 w-fit max-w-full gap-0.5 overflow-hidden p-0.5 text-sm font-medium whitespace-nowrap',
        className,
      )}
    >
      {labels.map((label) => (
        <span key={label} className="invisible px-3">
          {label}
        </span>
      ))}
    </Skeleton>
  );
}
