import type { ReactNode } from 'react';
import { statusPillColor, type StatusDomain, type StatusRef } from '@/components/auftraege/status-classes';
import { badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** `md` is the default; `sm` and `xs` are the lower pills of the Anfragen and the Kalender. */
const SIZES = { md: '', sm: 'border-0', xs: 'border-0 px-1.5' } as const;

export type StatusPillProps<D extends StatusDomain = StatusDomain> = StatusRef<D> & {
  /** The German word for the state. */
  children: ReactNode;
  size?: keyof typeof SIZES;
  /** Cuts a long word at a fixed width and keeps it whole in the tooltip. */
  truncate?: boolean;
};

/**
 * A state as a pill. Its colour comes from the status map through the domain and the state, so the
 * caller cannot choose one: there is no colour, variant or class to pass.
 */
export function StatusPill<D extends StatusDomain>({
  domain,
  state,
  children,
  size = 'md',
  truncate,
}: StatusPillProps<D>): ReactNode {
  return (
    <span
      data-slot="badge"
      title={truncate && typeof children === 'string' ? children : undefined}
      className={cn(
        badgeVariants({ variant: null }),
        SIZES[size],
        truncate && 'max-w-48 truncate',
        statusPillColor(domain, state),
      )}
    >
      {children}
    </span>
  );
}
