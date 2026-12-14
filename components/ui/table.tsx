import * as React from 'react';
import { ROW_ACTIONS_GUARD } from '@/components/ui/list-row';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

import { ScrollRegion } from '@/components/ui/scroll-region';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';

type TableProps = React.HTMLAttributes<HTMLTableElement> & {
  /**
   * The German name of the table's scroll region. A table whose rows hold no
   * focusable control passes it, so a keyboard user can reach and scroll a
   * table wider than its region (WCAG 2.1.1, axe `scrollable-region-focusable`).
   */
  scrollLabel?: string;
};

const Table = React.forwardRef<HTMLTableElement, TableProps>(({ className, scrollLabel, ...props }, ref) => (
  // A table scrolls sideways inside its own region from the tablet breakpoint; phones render ListRow cards.
  <ScrollRegion
    name="table"
    className="relative w-full"
    {...(scrollLabel ? { focusable: { label: scrollLabel } } : {})}
  >
    <table ref={ref} className={cn('w-full caption-bottom text-sm wrap-normal', className)} {...props} />
  </ScrollRegion>
));
Table.displayName = 'Table';

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn('[&_tr]:border-b', className)} {...props} />
  ),
);
TableHeader.displayName = 'TableHeader';

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn('[&_tr:last-child]:border-0', className)} {...props} />
  ),
);
TableBody.displayName = 'TableBody';

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tfoot
      ref={ref}
      className={cn('border-t bg-muted/50 font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  ),
);
TableFooter.displayName = 'TableFooter';

// Hover is opt-in (design canon, 2026-09-03): a row hovers only when a click
// does something. `interactive` navigates or acts on click; `"select"` is the
// Dokumente flavor where click selects and double-click opens (the `group`
// reveals the selection circle). Skeleton rows pass the same value, so a
// loading placeholder can never promise more or less than the loaded row.
export type TableRowInteractive = boolean | 'select';

export const TABLE_ROW_INTERACTIVE_CLASS = cn(
  'cursor-pointer transition-colors hover:bg-accent/50',
  PRESS_FEEDBACK_CLASS,
);
export const TABLE_ROW_SELECT_CLASS = cn(
  'group cursor-default transition-colors hover:bg-accent/50',
  PRESS_FEEDBACK_CLASS,
);

export function tableRowClassName(interactive: TableRowInteractive | undefined, className?: string): string {
  return cn(
    'focus-surface border-b data-[state=selected]:bg-muted',
    interactive === true && TABLE_ROW_INTERACTIVE_CLASS,
    interactive === 'select' && TABLE_ROW_SELECT_CLASS,
    className,
  );
}

type TableRowProps = React.HTMLAttributes<HTMLTableRowElement> & {
  interactive?: TableRowInteractive | undefined;
  /** Loading placeholder row: same classes as the loaded row, hidden from assistive tech. */
  skeleton?: boolean;
  /** Stable identity for tests and row-scoped lookups; never styled. */
  rowId?: string | undefined;
  /** The row shows an optimistic layer's content, not yet an authoritative read (lib/ui/unconfirmed.ts). */
  unconfirmed?: boolean | undefined;
};

const TableRow = React.forwardRef<HTMLTableRowElement, TableRowProps>(
  ({ className, interactive, skeleton, rowId, unconfirmed, ...props }, ref) => (
    <tr
      ref={ref}
      data-row-id={rowId}
      data-press-feedback={interactive && !skeleton ? '' : undefined}
      data-skeleton={skeleton ? '' : undefined}
      aria-hidden={skeleton ? true : undefined}
      className={tableRowClassName(interactive, className)}
      {...props}
      {...unconfirmedMarker(unconfirmed)}
    />
  ),
);
TableRow.displayName = 'TableRow';

/**
 * A number column (werkflow-design skill, Tables): right-aligned in tabular
 * figures, so digits line up, and never wrapped or truncated.
 * `ui/table-numeric-column` refuses the raw classes on a table cell.
 */
const NUMERIC_CELL_CLASS = 'text-right tabular-nums whitespace-nowrap';

type CellKind = {
  /** A number, an amount or a duration: see `NUMERIC_CELL_CLASS`. */
  numeric?: boolean | undefined;
};

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement> & CellKind
>(({ className, numeric, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      'h-10 px-2 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]',
      numeric && NUMERIC_CELL_CLASS,
      className,
    )}
    {...props}
  />
));
TableHead.displayName = 'TableHead';

const TABLE_CELL_CLASS =
  'p-2 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]';

/**
 * A missing value: a dash, never an empty cell that reads like loading and
 * never a zero, which is a value. Screen readers hear „keine Angabe“.
 */
function MissingValue(): React.JSX.Element {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">keine Angabe</span>
    </>
  );
}

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement> & CellKind
>(({ className, numeric, children, ...props }, ref) => (
  <td ref={ref} className={cn(TABLE_CELL_CLASS, numeric && NUMERIC_CELL_CLASS, className)} {...props}>
    {/* A number cell without a number is missing, not zero (`0` renders as itself). */}
    {numeric && (children === null || children === undefined || children === '') ? (
      <MissingValue />
    ) : (
      children
    )}
  </td>
));
TableCell.displayName = 'TableCell';

/**
 * The cell of an interactive row's own controls (its menu, its expand toggle).
 * Only the controls keep a click from also opening the row; the cell's padding
 * stays the row, so a press there does what the row's pressed paint promises.
 */
function TableActionsCell({
  className,
  children,
}: {
  className?: string | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <td className={cn(TABLE_CELL_CLASS, className)}>
      <div {...ROW_ACTIONS_GUARD} className="inline-flex align-middle">
        {children}
      </div>
    </td>
  );
}

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  ({ className, ...props }, ref) => (
    <caption ref={ref} className={cn('mt-4 text-sm text-muted-foreground', className)} {...props} />
  ),
);
TableCaption.displayName = 'TableCaption';

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableActionsCell,
  TableCaption,
};
