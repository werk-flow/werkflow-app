'use client';

import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Search, ChevronDown, ChevronsUpDown, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { plainButtonClassName } from '@/components/ui/plain-button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { formControlClass, type useFieldContext } from '@/components/ui/field';
import type { ReadFailure } from '@/hooks/use-client-read';

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string | undefined;
}

export interface SearchableSelectBaseProps {
  icon?: LucideIcon | undefined;
  options: SearchableSelectOption[];
  onSearchChange?: ((search: string) => void) | undefined;
  loading?: boolean | undefined;
  /** The failed option read; the popup shows its message with „Erneut versuchen“. */
  loadFailure?: ReadFailure | null | undefined;
  onLoadMore?: (() => void) | undefined;
  searchPlaceholder?: string | undefined;
  emptyMessage?: string | undefined;
  disabled?: boolean | undefined;
  /**
   * Accessible name for the trigger. Without it the trigger is announced by
   * its visible value/placeholder — set it when several identical selects
   * render on one page (e.g. one per card) or a Label cannot target the id.
   */
  ariaLabel?: string | undefined;
  action?:
    | {
        label: string;
        icon?: React.ReactNode;
        onClick: () => void;
      }
    | undefined;
  /** Replaces the default label/description block of each option row. */
  renderOption?: ((option: SearchableSelectOption, isSelected: boolean) => React.ReactNode) | undefined;
}

type FieldContext = ReturnType<typeof useFieldContext>;

/** What the popup needs from `useSearchableSelectPopup`. */
export interface SearchableSelectPopupState {
  open: boolean;
  setOpen: (open: boolean) => void;
  search: string;
  setSearch: (search: string) => void;
  changeOpen: (nextOpen: boolean) => void;
  listboxId: string;
  listRef: React.RefObject<HTMLDivElement | null>;
  inputRef: React.RefObject<HTMLInputElement | null>;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  filtered: SearchableSelectOption[];
}

function handleListWheel(e: React.WheelEvent<HTMLDivElement>) {
  const el = e.currentTarget;
  const { scrollTop, scrollHeight, clientHeight } = el;
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= 0) {
    // Keep wheel interaction local even when no internal scroll range exists.
    e.preventDefault();
    e.stopPropagation();
    return;
  }

  const atTop = scrollTop <= 0 && e.deltaY < 0;
  const atBottom = scrollTop >= maxScroll - 1 && e.deltaY > 0;

  if (atTop || atBottom) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }

  e.preventDefault();
  e.stopPropagation();
  el.scrollTop = Math.max(0, Math.min(maxScroll, scrollTop + e.deltaY));
}

/** The search keeps text editing; arrows move focus through the filtered choices. */
function handleSelectKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  list: HTMLDivElement | null,
  input: HTMLInputElement | null,
  trigger: HTMLButtonElement | null,
  close: () => void,
  searchFor: (value: string) => void,
): void {
  if (event.key === 'Tab') {
    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('input, button:not([role="option"]):not(:disabled)'),
    );
    const currentControl = controls.findIndex((control) => control === document.activeElement);
    const nextControl = controls[currentControl + (event.shiftKey ? -1 : 1)];
    if (currentControl >= 0 && nextControl) {
      // Let native Tab advance within the popup. Moving focus here would make
      // Radix FocusScope see the *new* last control and loop back to search.
      return;
    }
    // Move the tab sequence back to the trigger before the body portal closes.
    // The browser then advances to the adjacent form control normally.
    trigger?.focus();
    close();
    return;
  }
  const choices = Array.from(
    list?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [],
  );
  const current = choices.findIndex((choice) => choice === document.activeElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next =
      current < 0
        ? event.key === 'ArrowDown'
          ? 0
          : choices.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
    choices[next]?.focus();
    return;
  }
  if (current < 0) return;
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    choices[event.key === 'Home' ? 0 : choices.length - 1]?.focus();
  } else if (
    event.key.length === 1 &&
    event.key !== ' ' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    // Start another search without tabbing through an arbitrarily long list.
    event.preventDefault();
    searchFor(event.key);
    input?.focus();
  }
}

/*
 * DROPDOWN PORTALING INVARIANT (regression fixed 2026-08-23):
 * The popover MUST portal to document.body (Radix's default portal) and be
 * sized/flipped by Radix collision handling against the VIEWPORT.
 * Never portal it into the surrounding dialog: DialogContent clips overflow,
 * so inside a short dialog the expanded list gets cut off and becomes
 * unusable (this happened with a hand-rolled `closest('[role="dialog"]')`
 * portal container plus viewport-based height math — the math saw viewport
 * space the dialog's clip rect didn't have). Popover-in-Dialog with body
 * portals is the stock Radix/shadcn combination; the layer stack keeps
 * clicks inside the popover from counting as outside the dialog.
 * The list's max height comes from --radix-popover-content-available-height,
 * capped at 320px, so it always fits the viewport on either side.
 */

export function SearchableSelectReadOnly({
  id,
  ariaLabel,
  field,
  label,
}: {
  id: string | undefined;
  ariaLabel: string | undefined;
  field: FieldContext;
  label: string;
}) {
  return (
    <div
      id={id}
      role="group"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : field?.labelId}
      aria-describedby={field?.describedBy}
      // Inline-size containment keeps the one-line label out of the box's
      // minimum width, so a long name truncates instead of widening the field's
      // grid track and the dialog body around it (a trigger button gets this
      // from the browser, a div does not).
      className={cn(
        'flex h-9 w-full min-w-0 items-center rounded-md border border-input bg-muted px-3 py-1 text-base contain-inline-size md:text-sm',
        'cursor-default select-none text-muted-foreground',
      )}
    >
      <span className="truncate">{label}</span>
    </div>
  );
}

export function SearchableSelectTrigger({
  id,
  triggerRef,
  icon: Icon,
  open,
  listboxId,
  onOpenRequest,
  ariaLabel,
  field,
  disabled,
  muted,
  label,
}: {
  id: string | undefined;
  icon: LucideIcon | undefined;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  open: boolean;
  listboxId: string;
  onOpenRequest: () => void;
  ariaLabel: string | undefined;
  field: FieldContext;
  disabled: boolean;
  muted: boolean;
  label: string;
}) {
  return (
    <PopoverPrimitive.Trigger asChild>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-describedby={field?.describedBy}
        aria-invalid={field?.invalid || undefined}
        aria-required={field?.required || undefined}
        aria-controls={open ? listboxId : undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            onOpenRequest();
          }
        }}
        className={cn(
          'flex h-9 w-full min-w-0 max-w-full items-center justify-between overflow-hidden rounded-md border border-input bg-background px-3 py-1 text-base transition-[color,box-shadow] outline-none md:text-sm',
          'focus-field',
          PRESS_FEEDBACK_CLASS,
          FIELD_WORKER_TARGET_CLASS,
          'aria-invalid:border-destructive',
          field?.form && ['h-11 md:h-9', formControlClass(disabled)],
          disabled && 'pointer-events-none cursor-not-allowed',
          disabled && !field?.form && 'opacity-50',
          muted && 'text-muted-foreground',
        )}
      >
        {Icon && <Icon aria-hidden="true" className="mr-2 size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 max-w-full flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-left">
          {label}
        </span>
        {field?.form ? (
          <ChevronDown aria-hidden="true" className="ml-2 size-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        )}
      </button>
    </PopoverPrimitive.Trigger>
  );
}

/** The default label/description block of an option row. */
export function SearchableOptionLabel({ option }: { option: SearchableSelectOption }) {
  return (
    <div className="min-w-0 flex-1 overflow-hidden">
      <p className="font-medium truncate">{option.label}</p>
      {option.description && <p className="text-xs text-muted-foreground truncate">{option.description}</p>}
    </div>
  );
}

function SearchableSelectSearchField({
  inputRef,
  search,
  setSearch,
  onSearchChange,
  searchPlaceholder,
}: Pick<SearchableSelectPopupState, 'inputRef' | 'search' | 'setSearch'> &
  Pick<SearchableSelectBaseProps, 'onSearchChange'> & { searchPlaceholder: string }) {
  return (
    <div className="border-b px-3 py-2">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            onSearchChange?.(e.target.value);
          }}
          className={cn(
            'h-8 w-full rounded-md border border-input bg-background pl-8 pr-10 text-base md:text-sm placeholder:text-muted-foreground focus-field transition-colors field-worker-action-space',
            FIELD_WORKER_TARGET_CLASS,
          )}
        />
        {search && (
          <button
            type="button"
            aria-label="Suche leeren"
            onClick={() => {
              setSearch('');
              onSearchChange?.('');
              inputRef.current?.focus();
            }}
            className={plainButtonClassName(
              'absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground',
            )}
          >
            <X className="size-3" />
          </button>
        )}
      </div>
    </div>
  );
}

function SearchableSelectActionRow({
  action,
  triggerRef,
  setOpen,
}: Pick<SearchableSelectPopupState, 'triggerRef' | 'setOpen'> & {
  action: NonNullable<SearchableSelectBaseProps['action']>;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        // The action opens a dialog while this popup closes: focus sits on
        // the select's trigger first, so the dialog returns it there.
        triggerRef.current?.focus();
        action.onClick();
        setOpen(false);
      }}
      className={plainButtonClassName(
        'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-primary-text hover:bg-hover transition-colors',
      )}
    >
      {action.icon}
      {action.label}
    </button>
  );
}

/** The loading, failure and load-more rows under the listbox. */
function SearchableSelectStatusRows({
  loading,
  loadFailure,
  onLoadMore,
}: Pick<SearchableSelectBaseProps, 'loadFailure' | 'onLoadMore'> & { loading: boolean }) {
  return (
    <>
      {loading && (
        <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
          Auswahl wird geladen…
        </p>
      )}
      {loadFailure && (
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <p role="alert" className="min-w-0 text-sm text-destructive">
            {loadFailure.message}
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={loadFailure.retry}
            className={plainButtonClassName(
              'shrink-0 rounded-md px-2 py-1 text-sm font-medium text-primary-text outline-none hover:bg-hover focus-control disabled:opacity-50',
            )}
          >
            Erneut versuchen
          </button>
        </div>
      )}
      {onLoadMore && (
        <button
          type="button"
          disabled={loading}
          onClick={onLoadMore}
          className={plainButtonClassName(
            'w-full rounded-md px-3 py-2 text-sm text-primary-text outline-none hover:bg-hover focus-control disabled:opacity-50',
          )}
        >
          Weitere Ergebnisse laden
        </button>
      )}
    </>
  );
}

const POPUP_CONTENT_CLASS = cn(
  'z-[120] flex max-h-[min(320px,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] max-w-[var(--radix-popover-trigger-width)] flex-col rounded-lg border bg-popover p-0 text-popover-foreground shadow-pop outline-none',
  'data-[state=open]:animate-in data-[state=closed]:animate-out',
  'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
  'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
  'data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2',
);

type SearchableSelectPopupProps = Pick<
  SearchableSelectBaseProps,
  'onSearchChange' | 'action' | 'loadFailure' | 'onLoadMore'
> & {
  state: SearchableSelectPopupState;
  searchPlaceholder: string;
  emptyMessage: string;
  ariaLabel: string | undefined;
  field: FieldContext;
  loading: boolean;
  multiselectable?: boolean;
  actionPlacement?: 'above' | 'below';
  /** Sizes the popup where its trigger is too narrow for the options. */
  className?: string;
  beforeList?: React.ReactNode;
  children: React.ReactNode;
};

/**
 * Body-portaled popup: search field, optional action, `beforeList` row, the
 * listbox holding `children` as options, then status rows and load-more. An
 * action that is no part of the search ends the popup (`actionPlacement="below"`).
 */
export function SearchableSelectPopup({
  state,
  onSearchChange,
  searchPlaceholder,
  emptyMessage,
  ariaLabel,
  field,
  action,
  loading,
  loadFailure,
  onLoadMore,
  multiselectable = false,
  actionPlacement = 'above',
  className,
  beforeList,
  children,
}: SearchableSelectPopupProps) {
  const { search, setSearch, setOpen, listRef, inputRef, triggerRef, listboxId, filtered } = state;
  const actionRow = action && (
    <SearchableSelectActionRow action={action} triggerRef={triggerRef} setOpen={setOpen} />
  );
  return (
    // Body portal + viewport collision handling — see the invariant comment above.
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align="start"
        sideOffset={4}
        collisionPadding={8}
        avoidCollisions
        className={cn(POPUP_CONTENT_CLASS, className)}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onKeyDown={(event) =>
          handleSelectKeyDown(
            event,
            listRef.current,
            inputRef.current,
            triggerRef.current,
            () => setOpen(false),
            (value) => {
              setSearch(value);
              onSearchChange?.(value);
            },
          )
        }
      >
        <SearchableSelectSearchField
          inputRef={inputRef}
          search={search}
          setSearch={setSearch}
          onSearchChange={onSearchChange}
          searchPlaceholder={searchPlaceholder}
        />

        {actionPlacement === 'above' && actionRow}

        {beforeList}

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-multiselectable={multiselectable ? 'true' : undefined}
          aria-label={ariaLabel ?? (field ? undefined : 'Verfügbare Optionen')}
          aria-labelledby={ariaLabel ? undefined : field?.labelId}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
          onWheelCapture={handleListWheel}
        >
          {children}

          {!loading && !loadFailure && filtered.length === 0 && (
            <div className="py-6 text-center text-sm text-muted-foreground">{emptyMessage}</div>
          )}
        </div>
        {/* Status rows and the load-more control sit beside the listbox, so its children stay options. */}
        <SearchableSelectStatusRows loading={loading} loadFailure={loadFailure} onLoadMore={onLoadMore} />
        {actionPlacement === 'below' && actionRow && <div className="border-t p-1">{actionRow}</div>}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}
