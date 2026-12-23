import { CircleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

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
