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

interface SearchableSelectProps extends SearchableSelectBaseProps {
  id?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  allowNone?: boolean | undefined;
  noneLabel?: string | undefined;
  readOnly?: boolean | undefined;
  readOnlyLabel?: string | undefined;
}

function SingleSelectNoneOption({
  selected,
  label,
  onSelect,
}: {
  selected: boolean;
  label: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={onSelect}
      className={plainButtonClassName(
        cn(
          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors',
          selected ? 'bg-accent' : 'hover:bg-hover',
        ),
      )}
    >
      <div
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          selected ? 'border-control bg-control text-control-mark' : 'border-input bg-background',
        )}
      >
        {selected && <Check className="size-2.5" />}
      </div>
      <span className="text-muted-foreground">{label}</span>
    </button>
  );
}

function SingleSelectOption({
  option,
  isSelected,
  renderOption,
  onSelect,
}: {
  option: SearchableSelectOption;
  isSelected: boolean;
  renderOption: SearchableSelectBaseProps['renderOption'];
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={isSelected}
      tabIndex={-1}
      onClick={onSelect}
      className={plainButtonClassName(
        cn(
          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-left transition-colors focus-visible:bg-hover focus-control',
          isSelected ? 'bg-accent' : 'hover:bg-hover',
        ),
      )}
    >
      <div
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          isSelected ? 'border-control bg-control text-control-mark' : 'border-input bg-background',
        )}
      >
        {isSelected && <Check className="size-2.5" />}
      </div>
      {renderOption ? renderOption(option, isSelected) : <SearchableOptionLabel option={option} />}
    </button>
  );
}

/** The empty-choice row when `noneLabel` is set, then one row per option. */
function SingleSelectOptionList({
  options,
  value,
  noneLabel,
  renderOption,
  onSelect,
}: {
  options: SearchableSelectOption[];
  value: string;
  noneLabel: string | null;
  renderOption: SearchableSelectBaseProps['renderOption'];
  onSelect: (value: string) => void;
}) {
  return (
    <>
      {noneLabel !== null && (
        <SingleSelectNoneOption selected={!value} label={noneLabel} onSelect={() => onSelect('')} />
      )}

      {options.map((option) => (
        <SingleSelectOption
          key={option.value}
          option={option}
          isSelected={option.value === value}
          renderOption={renderOption}
          onSelect={() => onSelect(option.value)}
        />
      ))}
    </>
  );
}

export function SearchableSelect({
  id,
  icon,
  options,
  value,
  onChange: change,
  placeholder = 'Auswählen…',
  searchPlaceholder = 'Suchen…',
  emptyMessage = 'Keine Ergebnisse',
  disabled = false,
  ariaLabel,
  allowNone = false,
  noneLabel = 'Keine Auswahl',
  action,
  renderOption,
  onSearchChange,
  loading = false,
  loadFailure,
  onLoadMore,
  readOnly = false,
  readOnlyLabel,
}: SearchableSelectProps) {
  const onChange = useDialogChange(value, change);
  const popup = useSearchableSelectPopup(options, onSearchChange);
  const field = useFieldContext();
  const resolvedId = id ?? field?.controlId;
  const { setOpen } = popup;

  const selectedOption = options.find((o) => o.value === value);
  const displayLabel = readOnlyLabel ?? selectedOption?.label ?? (value ? value : placeholder);

  if (readOnly) {
    return (
      <SearchableSelectReadOnly id={resolvedId} ariaLabel={ariaLabel} field={field} label={displayLabel} />
    );
  }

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
        muted={!selectedOption && !value}
        label={displayLabel}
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
      >
        <SingleSelectOptionList
          options={popup.filtered}
          value={value}
          noneLabel={allowNone ? noneLabel : null}
          renderOption={renderOption}
          onSelect={(optionValue) => {
            onChange(optionValue);
            setOpen(false);
          }}
        />
      </SearchableSelectPopup>
    </PopoverPrimitive.Root>
  );
}
