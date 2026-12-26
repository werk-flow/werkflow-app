import { ChevronDown, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import { ButtonSkeleton } from '@/components/ui/button-skeleton';

// The look of a list's filter buttons, and the same buttons while the page loads. A module of its own: a
// loading view draws them without the popover and the sheet they open.

export type FilterButton = {
  label: string;
  icon: LucideIcon;
  /** A multi-select can summarize its values with a count. */
  value: string | number;
};

export const FILTER_SHEET_TRIGGER = 'max-w-full gap-1.5 border-input text-muted-foreground has-[>svg]:px-2.5';
/** The label steps back behind its semibold value; a button that shows only a word keeps the button's weight. */
export const FILTER_TRIGGER = `${FILTER_SHEET_TRIGGER} font-medium`;

export function FilterWords({ label, icon: Icon, value }: FilterButton): ReactElement {
  return (
    <>
      <Icon />
      {label}: <span className="truncate font-semibold text-foreground">{value}</span>
      <ChevronDown />
    </>
  );
}

/** The phone's one button for every filter, with the number of active ones. */
export function FilterSheetWords({ count }: { count: number }): ReactElement {
  return (
    <>
      <SlidersHorizontal />
      Filter{count > 0 && <span className="tabular-nums">{count}</span>}
    </>
  );
}

export function ListFiltersSkeleton({ filters }: { filters: readonly FilterButton[] }): ReactElement[] {
  return filters.map((filter) => (
    <ButtonSkeleton key={filter.label} variant="outline" buttonClassName={FILTER_TRIGGER}>
      <FilterWords {...filter} />
    </ButtonSkeleton>
  ));
}

export function ListFilterSheetSkeleton({ count = 0 }: { count?: number }): ReactElement {
  return (
    <ButtonSkeleton variant="outline" buttonClassName={FILTER_SHEET_TRIGGER}>
      <FilterSheetWords count={count} />
    </ButtonSkeleton>
  );
}
