'use client';

import { useDialogChange } from '@/components/ui/open-dialog-context';
import { plainButtonClassName } from '@/components/ui/plain-button';

import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFieldContext } from '@/components/ui/field';
import {
  SearchableOptionLabel,
  SearchableSelectPopup,
  SearchableSelectReadOnly,
  SearchableSelectTrigger,
  type SearchableSelectBaseProps,
  type SearchableSelectOption,
} from '@/components/ui/searchable-select-popup';
import { useSearchableSelectPopup } from '@/components/ui/use-searchable-select-popup';

interface SearchableMultiSelectProps extends SearchableSelectBaseProps {
  /** Trigger id, so a `Field` label can target it; defaults to the `Field` context id. */
  id?: string | undefined;
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  placeholder?: string | undefined;
  selectedLabel?: ((count: number) => string) | undefined;
  /** Adds a row that clears the whole selection. */
  allowNone?: boolean | undefined;
  noneLabel?: string | undefined;
  readOnly?: boolean | undefined;
  readOnlyLabel?: string | undefined;
}

function MultiSelectClearRow({
  label,
  selectedIds,
  onSelectionChange,
}: {
  label: string;
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
}) {
  const empty = selectedIds.length === 0;
  return (
    <button
      type="button"
      onClick={() => onSelectionChange([])}
      disabled={empty}
      className={plainButtonClassName(
        cn(
          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors',
          empty ? 'cursor-default opacity-50' : 'hover:bg-hover',
        ),
      )}
    >
      <div className="flex size-4 shrink-0 items-center justify-center rounded-xs border-2 border-input bg-background" />
      <span className="text-muted-foreground">{label}</span>
    </button>
  );
}

function MultiSelectOption({
  option,
  isSelected,
  renderOption,
  onToggle,
}: {
  option: SearchableSelectOption;
  isSelected: boolean;
  renderOption: SearchableSelectBaseProps['renderOption'];
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={isSelected}
      tabIndex={-1}
      onClick={onToggle}
      className={plainButtonClassName(
        cn(
          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-left transition-colors focus-visible:bg-hover focus-control',
          isSelected ? 'bg-accent' : 'hover:bg-hover',
        ),
      )}
    >
      <div
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-xs border-2 transition-colors',
          isSelected ? 'border-control bg-control text-control-mark' : 'border-input bg-background',
        )}
      >
        {isSelected && <Check className="size-2.5" />}
      </div>
      {renderOption ? renderOption(option, isSelected) : <SearchableOptionLabel option={option} />}
    </button>
  );
}

/** The trigger text: the placeholder, the caller's count label, or „n ausgewählt“. */
function multiSelectLabel(
  count: number,
  placeholder: string,
  selectedLabel: ((count: number) => string) | undefined,
): string {
  return count === 0 ? placeholder : selectedLabel ? selectedLabel(count) : `${count} ausgewählt`;
}

/** The selection with `value` removed when it was chosen, appended otherwise. */
function toggledSelection(selectedIds: string[], value: string): string[] {
  return selectedIds.includes(value) ? selectedIds.filter((id) => id !== value) : [...selectedIds, value];
}

function MultiSelectOptionList({
  options,
  selectedIds,
  renderOption,
  onSelectionChange,
}: {
  options: SearchableSelectOption[];
  selectedIds: string[];
  renderOption: SearchableSelectBaseProps['renderOption'];
  onSelectionChange: (ids: string[]) => void;
}) {
  return options.map((option) => (
    <MultiSelectOption
      key={option.value}
      option={option}
      isSelected={selectedIds.includes(option.value)}
      renderOption={renderOption}
      onToggle={() => onSelectionChange(toggledSelection(selectedIds, option.value))}
    />
  ));
}

export function SearchableMultiSelect({
  id,
  icon,
  options,
  selectedIds,
  onSelectionChange: change,
  placeholder = 'Auswählen…',
  selectedLabel,
  searchPlaceholder = 'Suchen…',
  emptyMessage = 'Keine Ergebnisse',
  disabled = false,
  ariaLabel,
  action,
  renderOption,
  onSearchChange,
  loading = false,
  loadFailure,
  onLoadMore,
  allowNone = false,
  noneLabel = 'Auswahl leeren',
  readOnly = false,
  readOnlyLabel,
}: SearchableMultiSelectProps) {
  const field = useFieldContext();
  const resolvedId = id ?? field?.controlId;
  const onSelectionChange = useDialogChange(selectedIds, change);
  const popup = useSearchableSelectPopup(options, onSearchChange);

  const label = multiSelectLabel(selectedIds.length, placeholder, selectedLabel);

  if (readOnly) {
    return (
      <SearchableSelectReadOnly
        id={resolvedId}
        ariaLabel={ariaLabel}
        field={field}
        label={readOnlyLabel ?? label}
      />
    );
  }

  const clearRow = allowNone && (
    <MultiSelectClearRow label={noneLabel} selectedIds={selectedIds} onSelectionChange={onSelectionChange} />
  );

  return (
    <PopoverPrimitive.Root open={popup.open} onOpenChange={popup.changeOpen}>
      <SearchableSelectTrigger
        icon={icon}
        id={resolvedId}
        triggerRef={popup.triggerRef}
        open={popup.open}
        listboxId={popup.listboxId}
        onOpenRequest={() => popup.changeOpen(true)}
        ariaLabel={ariaLabel}
        field={field}
        disabled={disabled}
        muted={selectedIds.length === 0}
        label={label}
      />

      <SearchableSelectPopup
        state={popup}
        onSearchChange={onSearchChange}
        searchPlaceholder={searchPlaceholder}
        emptyMessage={emptyMessage}
        ariaLabel={ariaLabel}
        field={field}
        action={action}
        loading={loading}
        loadFailure={loadFailure}
        onLoadMore={onLoadMore}
        multiselectable
        beforeList={clearRow}
      >
        <MultiSelectOptionList
          options={popup.filtered}
          selectedIds={selectedIds}
          renderOption={renderOption}
          onSelectionChange={onSelectionChange}
        />
      </SearchableSelectPopup>
    </PopoverPrimitive.Root>
  );
}
