import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';

import { statusPillColor, type StatusDomain, type StatusRef } from '@/components/auftraege/status-classes';
import { cn } from '@/lib/utils';

/** Orange is the main action and `bg-accent` what is selected, so a kind or a number wears neither. */
const QUIET = 'bg-neutral-soft text-neutral-soft-foreground';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-[color,box-shadow] focus-control aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-3',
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
        accent: QUIET,
        /** What a document is linked to. */
        tint: QUIET,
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

const NAVIGATION_COUNT = 'h-4.5 rounded-sm text-2xs leading-normal tabular-nums';

const COUNT_TONES = {
  /** What the person set or chose here: active filters, picked rows. */
  filled: QUIET,
  /** The same on an outline button. */
  inverted: QUIET,
  /** Work that is open behind a link. */
  soft: `${QUIET} ${NAVIGATION_COUNT}`,
  /** The current sidebar link already has the quiet fill. */
  current: `bg-background text-sidebar-primary ${NAVIGATION_COUNT}`,
  /** The same on a tab, whose strip has the fill of the quiet tone. */
  tab: 'bg-background text-foreground group-data-[state=active]:bg-neutral-soft group-data-[state=active]:text-neutral-soft-foreground',
  /** Questions that wait for an answer. */
  waiting: 'bg-warning-soft text-warning-soft-foreground',
  parked: 'bg-parked text-parked-soft',
} as const;

const COUNT_SIZES = {
  /** A counter that grows with its digits. */
  md: 'inline-flex h-5 min-w-5 items-center justify-center px-1.5 font-semibold',
  phone: 'inline-flex items-center justify-center tab-count font-bold',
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

const PILL =
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 rounded-sm px-2 py-0.75 text-xs font-semibold whitespace-nowrap';

/** `md` is the default. The others differ in their padding. */
const PILL_SIZES = {
  md: '',
  xs: 'px-1.5 py-0.5',
  sm: 'py-0.5',
  lg: 'px-2.5 py-0.5',
  xl: 'px-3 py-1',
} as const;

type StatusPillProps<D extends StatusDomain = StatusDomain> = StatusRef<D> & {
  /** The German word for the state. */
  children: React.ReactNode;
  size?: keyof typeof PILL_SIZES;
  /** Breaks a long text onto a second line instead of leaving its row. */
  wrap?: boolean;
};

/**
 * A state as a pill: its family's glyph and colour, and the word. The family comes from the status map
 * through the domain and the state, so the caller cannot choose one: there is no colour, icon, variant
 * or class to pass.
 *
 * It shares this file with `Badge` because the clock dock loads `Badge` on every page: the map then
 * downloads once with the shell. In a file of its own, every page with a pill fetched it again.
 */
function StatusPill<D extends StatusDomain>({
  domain,
  state,
  children,
  size = 'md',
  wrap,
}: StatusPillProps<D>): React.ReactNode {
  return (
    <span
      data-slot="badge"
      className={cn(
        PILL,
        PILL_SIZES[size],
        wrap && 'shrink whitespace-normal',
        statusPillColor(domain, state),
      )}
    >
      {children}
    </span>
  );
}

export { Badge, badgeVariants, CountBadge, StatusPill, type StatusPillProps };
