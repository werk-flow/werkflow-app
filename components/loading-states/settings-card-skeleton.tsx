import type { ReactElement, ReactNode } from 'react';

import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { BUTTON_TEXT_CLASS } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

// Every settings subpage is a stack of cards (title, description, a field
// grid, an optional footer with the save button). Its skeleton is built from
// the same Card parts, so padding and gaps cannot drift. A module of its own,
// so a settings section's lazy part can show it without importing every
// section's skeleton (components/settings/invoice-number-series.tsx).

/** A labelled field whose control still loads: the label and the helper text are the field's own. */
export function SettingsFieldSkeleton({
  label,
  required,
  description,
}: {
  label: string;
  required?: boolean;
  description?: string;
}): ReactElement {
  return (
    <Field label={label} required={required ?? false} description={description}>
      <Skeleton className={cn(FIELD_WORKER_TARGET_CLASS, 'h-9 w-full')} />
    </Field>
  );
}

/** A button that still loads, as wide as its words. */
export function SettingsButtonSkeleton({
  children,
  className,
}: {
  children: string;
  className?: string;
}): ReactElement {
  return (
    <Skeleton
      className={cn(FIELD_WORKER_TARGET_CLASS, BUTTON_TEXT_CLASS, 'h-9 w-fit shrink-0 px-4', className)}
    >
      <span className="invisible">{children}</span>
    </Skeleton>
  );
}

/** A checkbox that still loads, with the checkbox's own touch target and mark for a field worker. */
export function SettingsCheckboxSkeleton(): ReactElement {
  return (
    <Skeleton
      className={cn(FIELD_WORKER_TARGET_CLASS, 'field-checkbox-target relative size-4 shrink-0 rounded-xs')}
    />
  );
}

/** The field grid of a card: as many columns from `sm` on as its form shows. */
const COLUMN_CLASSES = {
  1: 'grid gap-4',
  2: 'grid gap-4 sm:grid-cols-2',
  3: 'grid gap-4 sm:grid-cols-3',
} as const;

export function SettingsCardSkeleton({
  fieldCount = 0,
  columns = 2,
  footer = false,
  children,
}: {
  fieldCount?: number;
  columns?: 1 | 2 | 3;
  footer?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-4 w-48 max-w-full" />
        <Skeleton className="h-4 w-full max-w-md" />
      </CardHeader>
      <CardContent className={COLUMN_CLASSES[columns]}>
        {Array.from({ length: fieldCount }).map((_, index) => (
          <div key={index} className="grid gap-1.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
        {children}
      </CardContent>
      {footer && (
        <CardFooter className="justify-end border-t">
          <Skeleton className="h-9 w-40" />
        </CardFooter>
      )}
    </Card>
  );
}
