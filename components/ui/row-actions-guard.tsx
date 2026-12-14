'use client';

import type * as React from 'react';

function stopRowEvent(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

/**
 * The wrapper of an interactive row's controls (`ListRowActions`, `TableActionsCell`):
 * it only catches their bubbling click and key events, its menu's portaled items
 * included, so it is presentational and the controls keep their own roles.
 *
 * A client component, so its handlers never cross a server boundary: a server
 * component may render `ListRowActions` or `TableActionsCell` (React refuses
 * event handlers passed from the server, which broke /zeiterfassung/perioden).
 */
export function RowActionsGuard({
  className,
  slot,
  children,
}: {
  className?: string | undefined;
  /** The wrapper's `data-slot`, when a style or test addresses it. */
  slot?: string | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="presentation"
      onClick={stopRowEvent}
      onKeyDown={stopRowEvent}
      data-slot={slot}
      className={className}
    >
      {children}
    </div>
  );
}
