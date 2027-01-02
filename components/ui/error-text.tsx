'use client';

import { CircleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Field validation owns its focus. A page error must never move the page. */
function revealDialogError(error: HTMLParagraphElement | null) {
  if (error?.closest('[data-slot="dialog-body"]') && !error.closest('[data-slot="field"]')) {
    error.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
}

/**
 * The one inline error surface (feedback canon in the werkflow-design skill).
 * Renders nothing without children, so callers can pass `error && ...`-free
 * conditional messages directly. `role="alert"` announces the message to
 * screen readers the moment it appears.
 */
export function ErrorText({
  id,
  field,
  className,
  children,
}: {
  field?: boolean;
  id?: string | undefined;
  className?: string;
  children?: React.ReactNode;
}) {
  if (!children) return null;

  return (
    <p
      key={typeof children === 'string' ? children : undefined}
      ref={field ? undefined : revealDialogError}
      id={id}
      role="alert"
      className={cn(
        'text-sm text-destructive',
        field && 'mt-1.5 flex items-center gap-1.5 text-xs font-medium',
        className,
      )}
    >
      {field && <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />}
      {children}
    </p>
  );
}
