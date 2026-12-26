import { ChevronDown, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

// What the filter buttons show, without the layers they open. A loading page draws its buttons from here:
// every page of the office loads the loading pages' scripts, so none of them may bring a popover or a sheet.
export type FilterButton = {
  label: string;
  icon: LucideIcon;
  /** A multi-select can summarize its values with a count. */
  value: string | number;
};

export const trigger = 'max-w-full gap-1.5 border-input text-muted-foreground has-[>svg]:px-2.5';
/** The label steps back behind its semibold value; a button that shows only a word keeps the button's weight. */
export const valueTrigger = `${trigger} font-medium`;

export function FilterButtonWords({ label, icon: Icon, value }: FilterButton) {
  return (
    <>
      <Icon />
      {label}: <span className="truncate font-semibold text-foreground">{value}</span>
      <ChevronDown />
    </>
  );
}

/** `count` is the number of filters that narrow the list. */
export function FilterSheetButtonWords({ count }: { count: number }) {
  return (
    <>
      <SlidersHorizontal />
      Filter{count > 0 && <span className="tabular-nums">{count}</span>}
    </>
  );
}

export function ListFiltersSkeleton({ filters }: { filters: readonly FilterButton[] }) {
  return filters.map(({ label, icon, value }) => (
    <ButtonSkeleton key={label} variant="outline" buttonClassName={valueTrigger}>
      <FilterButtonWords label={label} icon={icon} value={value} />
    </ButtonSkeleton>
  ));
}

export function ListFilterSheetSkeleton({ count = 0 }: { count?: number }) {
  return (
    <ButtonSkeleton variant="outline" buttonClassName={trigger}>
      <FilterSheetButtonWords count={count} />
    </ButtonSkeleton>
  );
}
