'use client';

import { plainButtonClassName } from '@/components/ui/plain-button';

import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check, ChevronsUpDown } from 'lucide-react';
import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';
import {
  SearchableSelectPopup,
  type SearchableSelectBaseProps,
  type SearchableSelectOption,
} from '@/components/ui/searchable-select-popup';
import { useSearchableSelectPopup } from '@/components/ui/use-searchable-select-popup';

/** The first letters of the first two words: „Müller & Söhne GmbH“ is MS. */
function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word))
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

function Mark({ name }: { name: string }): ReactElement {
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-neutral-soft text-2xs font-semibold text-neutral-soft-foreground"
    >
      {initialsOf(name)}
    </span>
  );
}

type SwitcherSelectProps = {
  id: string;
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  /** The words above the options. */
  listLabel: string;
  placeholder: string;
  searchPlaceholder: string;
  emptyMessage: string;
  disabled: boolean;
  action: SearchableSelectBaseProps['action'];
};

function SwitcherOption({
  option,
  selected,
  onSelect,
}: {
  option: SearchableSelectOption;
  selected: boolean;
  onSelect: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={onSelect}
      className={plainButtonClassName(
        cn(
          'flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm',
          selected ? 'bg-accent font-semibold' : 'hover:bg-hover',
        ),
      )}
    >
      <Mark name={option.label} />
      <span className="min-w-0 flex-1 break-words">
        {option.label}
        <span className="block text-xs font-normal text-muted-foreground">{option.description}</span>
      </span>
      {selected && <Check className="size-4 shrink-0 text-primary-text" />}
    </button>
  );
}

/**
 * The select that names where the person works and switches it: a mark, the name and its description
 * on two lines, without a field's frame. Its list ends with the one action that adds a further place.
 * Search, keyboard and portal are those of `SearchableSelect`.
 */
export function SwitcherSelect({
  id,
  options,
  value,
  onChange,
  ariaLabel,
  listLabel,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  disabled,
  action,
}: SwitcherSelectProps): ReactElement {
  const popup = useSearchableSelectPopup(options, undefined);
  const { open, changeOpen, setOpen, triggerRef, listboxId, filtered } = popup;
  const current = options.find((option) => option.value === value);
  const name = current?.label ?? placeholder;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={changeOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          ref={triggerRef}
          type="button"
          role="combobox"
          aria-label={ariaLabel}
          aria-controls={open ? listboxId : undefined}
          aria-expanded={open}
          aria-haspopup="listbox"
          disabled={disabled}
          title={name}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            changeOpen(true);
          }}
          className={plainButtonClassName(
            'flex h-11 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left hover:bg-hover disabled:opacity-50',
          )}
        >
          <Mark name={name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-action leading-4 font-semibold">{name}</span>
            <span className="block truncate text-xs text-muted-foreground">{current?.description}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverPrimitive.Trigger>

      <SearchableSelectPopup
        state={popup}
        onSearchChange={undefined}
        searchPlaceholder={searchPlaceholder}
        emptyMessage={emptyMessage}
        ariaLabel={ariaLabel}
        field={null}
        action={action}
        actionPlacement="below"
        className="w-72 max-w-72"
        loading={false}
        loadFailure={undefined}
        onLoadMore={undefined}
        beforeList={<p className="px-3 pt-2 text-xs text-muted-foreground">{listLabel}</p>}
      >
        {filtered.map((option) => (
          <SwitcherOption
            key={option.value}
            option={option}
            selected={option.value === value}
            onSelect={() => {
              onChange(option.value);
              setOpen(false);
            }}
          />
        ))}
      </SearchableSelectPopup>
    </PopoverPrimitive.Root>
  );
}
