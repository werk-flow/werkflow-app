'use client';

import { ChevronDown, SlidersHorizontal, X, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { isShown } from '@/components/ui/keyboard-controls';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

type Filter = {
  label: string;
  icon: LucideIcon;
  /** A multi-select can summarize its values with a count. */
  value: string | number;
  fields: (id: string) => ReactNode;
  clear?: () => void;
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
          <Button variant="outline" className={valueTrigger} data-list-filter={label}>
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
  const count = filters.filter((filter) => filter.clear).length;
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
        <Button variant="outline" className={trigger} data-list-filter="">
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

/**
 * Focuses the button that opens a filter: its own one, or on a phone the one „Filter“ button. The nearest
 * one around the chips is their own list's, because a page can hold several lists.
 */
function focusFilterButton(chip: HTMLElement, label: string) {
  const own = `[data-list-filter="${CSS.escape(label)}"], [data-list-filter=""]`;
  for (let area = chip.parentElement; area; area = area.parentElement) {
    const button = [...area.querySelectorAll<HTMLElement>(own)].find(isShown);
    if (button) return button.focus();
  }
}

/** A removed chip takes the focus with it, so the next chip gets it first, and after the last one the filter's button. */
export function ListFilterChips({ filters, onReset }: Props & { onReset?: () => void }) {
  const active = filters.filter((filter) => filter.clear);
  const [first] = active;
  if (!first) return null;
  return (
    <div className="mt-3 mb-3 flex flex-wrap items-center gap-2">
      {active.map(({ label, value, clear }, index) => (
        <Button
          key={label}
          type="button"
          variant="selected"
          size="sm"
          className="max-w-full"
          onClick={({ currentTarget }) => {
            const next =
              index < active.length - 1
                ? currentTarget.nextElementSibling
                : index > 0 && currentTarget.previousElementSibling;
            if (next instanceof HTMLElement) next.focus();
            else focusFilterButton(currentTarget, label);
            clear?.();
          }}
          aria-label={`${label}: ${value} entfernen`}
        >
          <span className="truncate">
            {label}: {value}
          </span>
          <X />
        </Button>
      ))}
      {onReset && (
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={({ currentTarget }) => {
            focusFilterButton(currentTarget, first.label);
            onReset();
          }}
        >
          Alle zurücksetzen
        </Button>
      )}
    </div>
  );
}
