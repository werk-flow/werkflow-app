'use client';

import type * as React from 'react';
import { TABLE_CELL_CLASS } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/**
 * The wrapper of an interactive row's controls. It only catches their bubbling click and key
 * events, its menu's portaled items included, so it is presentational and the controls keep
 * their own roles.
 *
 * Both components stay in this client module, so the handlers never cross a server boundary: a
 * server component may render them (React refuses event handlers passed from the server). Each
 * spreads the guard itself, because a guard component would add one render per row.
 */
const ROW_ACTIONS_GUARD = {
  role: 'presentation',
  onClick: stopRowEvent,
  onKeyDown: stopRowEvent,
} as const;

function stopRowEvent(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

type RowActionsProps = { className?: string | undefined; children: React.ReactNode };

/**
 * The controls of an interactive `ListRow` (its action menu, its selection
 * checkbox): a click or key inside them never also opens the row.
 */
export function ListRowActions({ className, children }: RowActionsProps): React.JSX.Element {
  return (
    <div {...ROW_ACTIONS_GUARD} data-slot="list-row-actions" className={className}>
      {children}
    </div>
  );
}

/**
 * The cell of an interactive table row's own controls (its menu, its expand toggle).
 * Only the controls keep a click from also opening the row; the cell's padding
 * stays the row, so a press there does what the row's pressed paint promises.
 */
export function TableActionsCell({ className, children }: RowActionsProps): React.JSX.Element {
  return (
    <td className={cn(TABLE_CELL_CLASS, className)}>
      <div {...ROW_ACTIONS_GUARD} className="inline-flex align-middle">
        {children}
      </div>
    </td>
  );
}
