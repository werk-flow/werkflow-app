import type { ReactNode } from 'react';

import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

/** A labelled field while it loads. `Field` is client code, which a loading page would bring before its page. */
export function LoadingField({
  label,
  required = false,
  children = <Skeleton className="h-11 md:h-9" />,
}: {
  label: string;
  /** Shows the same mark as a required `Field`. */
  required?: boolean;
  /** What waits below the label when it is no single control. */
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <p className="text-action leading-normal font-medium">
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </p>
      {children}
    </div>
  );
}

/** An article with the field for its quantity (`QuantityRow`) while it loads. */
export function LoadingQuantityRow() {
  return (
    <ListRow
      skeleton
      variant="record"
      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
    >
      <div className="min-w-0 sm:flex-1">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-3/4" />
        </div>
        <div className="flex h-4 items-center">
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
      <div className="w-full sm:w-60">
        <Skeleton className="h-11 md:h-9" />
      </div>
    </ListRow>
  );
}
