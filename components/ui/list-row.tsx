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
  'cursor-pointer transition-colors hover:bg-accent/50 focus-surface',
  PRESS_FEEDBACK_CLASS,
);

export type ListRowVariant = 'card' | 'plain';

type ListRowProps = React.HTMLAttributes<HTMLDivElement> & {
  interactive?: boolean | undefined;
  /** `card` (default) is the bordered mobile row; `plain` is a row inside a divided container. */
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
  interactive: boolean | undefined,
  className?: string,
  variant: ListRowVariant = 'card',
): string {
  return cn(
    variant === 'plain' ? LIST_ROW_PLAIN_CLASS : LIST_ROW_BASE_CLASS,
    interactive && LIST_ROW_INTERACTIVE_CLASS,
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

function stopRowEvent(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

/**
 * The wrapper of an interactive row's controls (`ListRowActions`, `TableActionsCell`):
 * it only catches their bubbling click and key events, its menu's portaled items
 * included, so it is presentational and the controls keep their own roles.
 */
export const ROW_ACTIONS_GUARD = {
  role: 'presentation',
  onClick: stopRowEvent,
  onKeyDown: stopRowEvent,
} as const;

/**
 * The controls of an interactive row (its action menu, its selection
 * checkbox): a click or key inside them never also opens the row.
 */
export function ListRowActions({
  className,
  children,
}: {
  className?: string | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div {...ROW_ACTIONS_GUARD} data-slot="list-row-actions" className={className}>
      {children}
    </div>
  );
}
