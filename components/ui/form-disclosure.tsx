'use client';

import { plainButtonClassName } from '@/components/ui/plain-button';

import * as React from 'react';
import { ChevronRight } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

// 44 px high for a finger. It reaches into the gap above, but takes its own room below: there it would
// run into the next section or lengthen a dialog's scroll area.
const TRIGGER_SPACE = '-mt-3 py-3 md:mt-0 md:py-0';

/**
 * The canonical collapsible form section („Weitere Angaben"). Registry rule:
 * never use native <details>/<summary> for this — the browser's marker
 * triangle is off-brand. This component mirrors the app's established
 * expand affordance (the project-row chevron in unified-auftraege-table):
 * a ChevronRight that rotates 90° with a 200ms transition.
 */
export function FormDisclosure({
  label = 'Weitere Angaben',
  labelSuffix,
  defaultOpen = false,
  disabled,
  children,
  className,
}: {
  label?: string;
  /** Hidden text after the label, for a list where every row has the same one. */
  labelSuffix?: string;
  defaultOpen?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const contentId = React.useId();

  return (
    <div className={className}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls={contentId}
        className={plainButtonClassName(
          cn(
            TRIGGER_SPACE,
            'flex items-center gap-1.5 rounded-sm text-left text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
          ),
        )}
      >
        <ChevronRight
          className={cn('size-4 shrink-0 transition-transform duration-200', open && 'rotate-90')}
        />
        {label}
        {labelSuffix && <span className="sr-only">{labelSuffix}</span>}
      </button>
      {open && (
        <div id={contentId} className="md:mt-3">
          {children}
        </div>
      )}
    </div>
  );
}

/** A closed section that still loads, in the closed section's own space. `className` gives its label's width. */
export function FormDisclosureSkeleton({ className }: { className: string }) {
  return (
    <div>
      <div className={TRIGGER_SPACE}>
        <Skeleton className={cn('h-5', className)} />
      </div>
    </div>
  );
}
