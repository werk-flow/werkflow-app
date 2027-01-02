import { Slot } from '@radix-ui/react-slot';
import * as React from 'react';

import { FIELD_WORKER_ROW_LINK_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

/**
 * The mobile card row: what a table row becomes below the tablet breakpoint.
 * One class string for loaded rows and their skeletons, so hover fidelity
 * cannot drift (design canon: a skeleton mirrors the hover of what it loads,
 * never more, never less). `interactive` is the only way to get hover.
 */
export const LIST_ROW_BASE_CLASS =
  'flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5';
/** A row inside a divided container (a card's `divide-y` list): no box of its own. */
export const LIST_ROW_PLAIN_CLASS = 'block px-4 py-3';
export const LIST_ROW_INTERACTIVE_CLASS = cn(
  'cursor-pointer transition-colors hover:bg-hover focus-surface',
  PRESS_FEEDBACK_CLASS,
);

const LIST_ROW_VARIANTS = {
  card: LIST_ROW_BASE_CLASS,
  plain: LIST_ROW_PLAIN_CLASS,
  record: 'py-2',
  result: 'block py-3.5',
  panel: 'flex min-h-11 items-center gap-2 rounded-lg bg-panel p-3.5 md:px-4',
} as const;

export type ListRowVariant = keyof typeof LIST_ROW_VARIANTS;

/** `"line"`: the line around the row and its end control shows the hover, so the row itself adds none. */
type ListRowInteractive = boolean | 'line';

type ListRowProps = React.HTMLAttributes<HTMLDivElement> & {
  interactive?: ListRowInteractive | undefined;
  /** A bordered mobile card by default, a plain row in a divided list, or a panel without a border. */
  variant?: ListRowVariant;
  /** Render as the child element (a `Link`), keeping the row classes. */
  asChild?: boolean;
  /** Loading placeholder: same box, same hover, hidden from assistive tech. */
  skeleton?: boolean;
  /** Stable identity for tests and row-scoped lookups; never styled. */
  rowId?: string | undefined;
  /** The row shows an optimistic layer's content, not yet an authoritative read (lib/ui/unconfirmed.ts). */
  unconfirmed?: boolean | undefined;
};

export function listRowClassName(
  interactive: ListRowInteractive | undefined,
  className?: string,
  variant: ListRowVariant = 'card',
): string {
  return cn(
    LIST_ROW_VARIANTS[variant],
    interactive && LIST_ROW_INTERACTIVE_CLASS,
    // A panel already sits on a tint, so its hover takes the next one: a chat's suggestions.
    interactive && variant === 'panel' && 'hover:bg-hover-ghost',
    interactive === 'line' && 'hover:bg-transparent',
    FIELD_WORKER_ROW_LINK_CLASS,
    className,
  );
}

export const ListRow = React.forwardRef<HTMLDivElement, ListRowProps>(
  ({ interactive, variant, asChild, skeleton, rowId, unconfirmed, className, ...props }, ref) => {
    const Comp = asChild ? Slot : 'div';
    return (
      <Comp
        ref={ref}
        data-slot="list-row"
        data-press-feedback={interactive && !skeleton ? '' : undefined}
        data-row-id={rowId}
        data-skeleton={skeleton ? '' : undefined}
        aria-hidden={skeleton ? true : undefined}
        className={listRowClassName(interactive, className, variant)}
        {...props}
        {...unconfirmedMarker(unconfirmed)}
      />
    );
  },
);
ListRow.displayName = 'ListRow';
