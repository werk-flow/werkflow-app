import type { ReactElement, ReactNode } from 'react';
import { Rows3 } from 'lucide-react';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/** Reserve the field before hydration knows whether the toolbar has room for it. */
export function BoardSearchSkeleton() {
  return (
    <>
      <IconButtonSkeleton className="hidden sm:block 2xl:hidden" />
      <Skeleton className="hidden h-9 w-40 2xl:block" />
    </>
  );
}

/** The board settings inside Filter. */
export const BOARD_HORIZON_CLASS = 'h-11 w-[7.5rem] md:h-9';

// The filter and its placeholder keep room for three digits and, on wide panes, the label.
export function BoardFilterSlot({ children }: { children: ReactNode }) {
  return (
    <div className="grid shrink-0">
      <span aria-hidden className="w-21" />
      <span aria-hidden className="hidden w-32 @2xl:block" />
      {/* The count cannot widen the track. The employee touch minimum still applies to the button. */}
      <div className="w-0 min-w-full">{children}</div>
    </div>
  );
}

export const BOARD_FILTER_LABEL = 'Filter';

export function BoardDensityLabel({ compact }: { compact: boolean }): ReactElement {
  return (
    <>
      <Rows3 className="size-4" aria-hidden="true" />
      <span>{compact ? 'Kompakt' : 'Komfortabel'}</span>
    </>
  );
}
