import type { ReactElement } from 'react';
import { Rows3 } from 'lucide-react';

/** The board settings inside Filter. */
export const BOARD_HORIZON_CLASS = 'h-11 w-[7.5rem] md:h-9';

// Keep room for up to three digits before preferences arrive, with the word on wide panes.
export const BOARD_FILTER_WIDTH = 'w-21 @2xl:w-32';
export const BOARD_FILTER_LABEL = 'Filter';

export function BoardDensityLabel({ compact }: { compact: boolean }): ReactElement {
  return (
    <>
      <Rows3 className="size-4" aria-hidden="true" />
      <span>{compact ? 'Kompakt' : 'Komfortabel'}</span>
    </>
  );
}
