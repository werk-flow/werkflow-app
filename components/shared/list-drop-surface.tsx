import type { ComponentProps, ComponentPropsWithRef, CSSProperties, ReactElement } from 'react';

import { cn } from '@/lib/utils';

/** Where something lands or what a drag covers: a row, the whole list, the selection rectangle. */
export const DROP_TARGET_FILL_CLASS = 'bg-primary-text/15';

/**
 * An area that takes dropped files. The mark lies over the content, so a pinned table head takes it
 * too. Both share one grid cell: a positioned area would hold the selection bar at the end of the
 * list, and the bar floats at the end of the page column.
 */
export function ListDropSurface({
  over,
  className,
  children,
  ...props
}: ComponentProps<'div'> & {
  /** Files are being dragged over the area. */
  over: boolean;
}): ReactElement {
  return (
    <div className="grid min-h-full grid-cols-1" {...props}>
      <div className={cn('col-start-1 row-start-1 min-w-0', className)}>{children}</div>
      {over && (
        <div
          data-slot="list-drop-mark"
          className={cn(
            'pointer-events-none z-20 col-start-1 row-start-1 rounded-lg border border-dashed border-primary-text',
            DROP_TARGET_FILL_CLASS,
          )}
        />
      )}
    </div>
  );
}

/**
 * The desktop area around a table whose rows a drawn rectangle selects. It reaches into the page's
 * gutters and below the last row, because the rectangle starts beside the rows. The caller owns the
 * pointer handling and what the rectangle selects.
 */
export function ListSelectionSurface({
  rectangle,
  className,
  children,
  ...props
}: ComponentPropsWithRef<'div'> & {
  /** The drawn rectangle, relative to this area. */
  rectangle?: CSSProperties | null;
}): ReactElement {
  return (
    <div
      className={cn('relative -mx-4 min-h-[calc(100dvh-22rem)] select-none px-4 sm:-mx-6 sm:px-6', className)}
      {...props}
    >
      {children}
      {rectangle && (
        <div
          data-slot="list-selection-rectangle"
          className={cn(
            'pointer-events-none absolute z-20 border border-primary-text',
            DROP_TARGET_FILL_CLASS,
          )}
          style={rectangle}
        />
      )}
    </div>
  );
}
