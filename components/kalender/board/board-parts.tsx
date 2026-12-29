import type { ReactElement } from 'react';
import { Filter, Rows3 } from 'lucide-react';

/** The board settings inside Filter. */
export const BOARD_HORIZON_CLASS = 'h-11 w-[7.5rem] md:h-9';

export const BOARD_FILTER_LABEL = (
  <>
    <Filter className="size-4" aria-hidden="true" />
    <span className="hidden @2xl:block">Filter</span>
  </>
);

export function BoardDensityLabel({ compact }: { compact: boolean }): ReactElement {
  return (
    <>
      <Rows3 className="size-4" aria-hidden="true" />
      <span>{compact ? 'Kompakt' : 'Komfortabel'}</span>
    </>
  );
}
