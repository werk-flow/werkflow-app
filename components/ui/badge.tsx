import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';

import { statusPillColor, type StatusDomain, type StatusRef } from '@/components/auftraege/status-classes';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-[color,box-shadow] focus-control aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      // A badge names what something is: a type, a role, a link, a word beside a name. No variant
      // carries a state's colour; a state renders with `StatusPill` and a number with `CountBadge`.
      variant: {
        secondary: 'bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90',
        outline: 'border-border text-foreground [a&]:hover:bg-hover [a&]:hover:text-hover-foreground',
        muted: 'bg-muted text-muted-foreground',
        /** A person's name or another word that reads as plain text. */
        plain: 'bg-muted text-foreground',
        /** A role or a kind. */
        accent: 'bg-accent text-accent-foreground',
        /** What a document is linked to. */
        tint: 'bg-secondary/10 text-secondary-foreground',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
);

function Badge({
  className,
  variant = 'secondary',
  asChild = false,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'span';

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

const COUNT_TONES = {
  /** What the person set or chose here: active filters, picked rows. */
  filled: 'bg-primary text-primary-foreground',
  /** The same on a filled button. */
  inverted: 'bg-primary-foreground text-primary',
  /** Work that is open behind a link. */
  soft: 'bg-primary/15 text-primary-text',
  /** The same on a tab, which fills when the tab is the open one. */
  tab: 'bg-primary/15 text-primary-text group-data-[state=active]:bg-primary group-data-[state=active]:text-primary-foreground',
  /** Questions that wait for an answer. */
  waiting: 'bg-warning-soft text-warning-soft-foreground',
  parked: 'bg-brand-purple text-white',
} as const;

const COUNT_SIZES = {
  /** A circle that grows with its digits. */
  md: 'inline-flex h-5 min-w-5 items-center justify-center px-1.5 font-semibold',
  /** As high as its line, inside a button. */
  inline: 'px-1.5 py-0.5 font-semibold',
  xs: 'px-1.5',
  /** A number with its word. */
  text: 'px-2 py-0.5 font-medium',
} as const;

type CountBadgeProps = Omit<React.ComponentProps<'span'>, 'children'> & {
  tone: keyof typeof COUNT_TONES;
  size?: keyof typeof COUNT_SIZES;
  children: React.ReactNode;
};

/**
 * How many of something there are, on a button, a tab or a link. `className` places it. Memoized,
 * because the sidebar renders on every page change while its counts stay the same.
 */
const CountBadge = React.memo(function CountBadge({
  tone,
  size = 'md',
  className,
  ...props
}: CountBadgeProps): React.ReactNode {
  return (
    <span
      className={cn('rounded-full text-xs', COUNT_SIZES[size], COUNT_TONES[tone], className)}
      {...props}
    />
  );
});

/** `md` is the default. The others have no border and differ in their padding. */
const PILL_SIZES = {
  md: '',
  xs: 'border-0 px-1.5',
  sm: 'border-0',
  lg: 'border-0 px-2.5',
  xl: 'border-0 px-3 py-1',
} as const;

type StatusPillProps<D extends StatusDomain = StatusDomain> = StatusRef<D> & {
  /** The German word for the state. */
  children: React.ReactNode;
  size?: keyof typeof PILL_SIZES;
  /** Cuts a long word at a fixed width and keeps it whole in the tooltip. */
  truncate?: boolean;
  /** Breaks a long text onto a second line instead of leaving its row. */
  wrap?: boolean;
};

/**
 * A state as a pill. Its colour comes from the status map through the domain and the state, so the
 * caller cannot choose one: there is no colour, variant or class to pass.
 *
 * It shares this file with `Badge` because the clock dock loads `Badge` on every page: the map then
 * downloads once with the shell. In a file of its own, every page with a pill fetched it again.
 */
function StatusPill<D extends StatusDomain>({
  domain,
  state,
  children,
  size = 'md',
  truncate,
  wrap,
}: StatusPillProps<D>): React.ReactNode {
  return (
    <span
      data-slot="badge"
      title={truncate && typeof children === 'string' ? children : undefined}
      className={cn(
        badgeVariants({ variant: null }),
        PILL_SIZES[size],
        truncate && 'max-w-48 truncate',
        wrap && 'shrink whitespace-normal',
        statusPillColor(domain, state),
      )}
    >
      {children}
    </span>
  );
}

export { Badge, badgeVariants, CountBadge, StatusPill, type StatusPillProps };
