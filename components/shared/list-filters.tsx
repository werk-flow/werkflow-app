'use client';

import { ChevronDown, SlidersHorizontal, X, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

type Filter = {
  label: string;
  icon: LucideIcon;
  /** A multi-select can summarize its values with a count. */
  value: string | number;
  fields: (id: string) => ReactNode;
  clear?: () => void;
  /** The list opens with this value, and it already hides rows. The phone's button counts it; only `clear` adds a chip. */
  opensNarrowed?: boolean;
};

type Props = { filters: readonly Filter[]; loading?: boolean };

function FilterFields({ filter }: { filter: Filter }) {
  const id = useId();
  return (
    <div className="grid gap-3">
      {filter.fields(id)}
      {filter.clear && (
        <Button type="button" variant="link" size="sm" onClick={filter.clear}>
          {filter.label} zurücksetzen
        </Button>
      )}
    </div>
  );
}

const trigger = 'max-w-full gap-1.5 border-input text-muted-foreground has-[>svg]:px-2.5';
/** The label steps back behind its semibold value; a button that shows only a word keeps the button's weight. */
const valueTrigger = `${trigger} font-medium`;

export function ListFilters({ filters, loading }: Props) {
  return filters.map((filter) => {
    const { label, icon: Icon, value } = filter;
    const words = (
      <>
        <Icon />
        {label}: <span className="truncate font-semibold text-foreground">{value}</span>
        <ChevronDown />
      </>
    );
    return loading ? (
      <ButtonSkeleton key={label} variant="outline" buttonClassName={valueTrigger}>
        {words}
      </ButtonSkeleton>
    ) : (
      <Popover key={label}>
        <PopoverTrigger asChild>
          <Button variant="outline" className={valueTrigger}>
            {words}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label={label}>
          <FilterFields filter={filter} />
        </PopoverContent>
      </Popover>
    );
  });
}

export function ListFilterSheet({ filters, loading }: Props) {
  const count = filters.filter((filter) => filter.clear || filter.opensNarrowed).length;
  const words = (
    <>
      <SlidersHorizontal />
      Filter{count > 0 && <span className="tabular-nums">{count}</span>}
    </>
  );
  if (loading)
    return (
      <ButtonSkeleton variant="outline" buttonClassName={trigger}>
        {words}
      </ButtonSkeleton>
    );
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className={trigger}>
          {words}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" size="filter" aria-describedby={undefined}>
        <SheetTitle className="mb-4">Filter</SheetTitle>
        <div className="grid gap-4">
          {filters.map((filter) => (
            <FilterFields filter={filter} key={filter.label} />
          ))}
          <SheetClose asChild>
            <Button variant="outline">Ergebnisse anzeigen</Button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function ListFilterChips({ filters, reset }: Props & { reset?: ReactNode }) {
  if (!filters.some((filter) => filter.clear)) return null;
  return (
    <div className="mt-3 mb-3 flex flex-wrap items-center gap-2">
      {filters.map(
        ({ label, value, clear }) =>
          clear && (
            <Button
              key={label}
              type="button"
              variant="selected"
              size="sm"
              className="max-w-full"
              onClick={clear}
              aria-label={`${label}: ${value} entfernen`}
            >
              <span className="truncate">
                {label}: {value}
              </span>
              <X />
            </Button>
          ),
      )}
      {reset}
    </div>
  );
}
