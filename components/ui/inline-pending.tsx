import type { ReactElement } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

/**
 * The spinner that sits where a change is happening: beside the row button,
 * in the section header, next to the toggled control (feedback canon: every
 * mutation shows something at the point of action within the first frame).
 * `keepSpace` reserves the slot so a row does not shift when the spinner
 * appears. While active it carries the unconfirmed marker
 * (lib/ui/unconfirmed.ts): the row or section around it shows content no
 * authoritative read has confirmed yet, and a confirmed-outcome locator skips
 * a record that contains it. With `children` it stands right of that control.
 */
export function InlinePending({
  active,
  label = 'Wird gespeichert',
  keepSpace = false,
  className,
  children,
}: {
  active: boolean;
  /** German status text for assistive tech. */
  label?: string;
  keepSpace?: boolean;
  className?: string | undefined;
  children?: ReactElement;
}) {
  const slot = (active || keepSpace) && (
    <span
      role={active ? 'status' : undefined}
      aria-label={active ? label : undefined}
      aria-hidden={active ? undefined : true}
      {...unconfirmedMarker(active)}
      className={cn('inline-flex size-4 shrink-0 items-center justify-center', className)}
    >
      {active && <Spinner className="text-muted-foreground" />}
    </span>
  );
  return children ? (
    <div className="flex items-center gap-2">
      {children}
      {slot}
    </div>
  ) : (
    slot || null
  );
}
