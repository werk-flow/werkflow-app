'use client';

import dynamic from 'next/dynamic';
import type { ComponentProps } from 'react';

import type { ListFilters } from '@/components/shared/list-filters';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { PURCHASE_ORDER_STATE_LABELS, PURCHASE_ORDER_STATES } from '@/lib/inventory/order-states';
import type { InventoryHistoryKind, InventoryLocation, InventoryMovementPage } from '@/lib/inventory/types';
import {
  INVENTORY_HISTORY_KIND_LABELS,
  INVENTORY_ITEM_TYPE_LABELS,
  INVENTORY_STOCK_STATUS_LABELS,
} from '@/lib/inventory/types';
import { formatGermanDate, formatGermanDateRange } from '@/lib/utils';
import { ITEM_FILTERS, MOVEMENT_FILTERS, ORDER_FILTERS } from './inventory-parts';
import type { InventoryFilters } from './use-inventory-filters';

const ALL_VALUE = 'all';

// The calendar comes with the history, so the other tabs load none of it.
const MovementDate = dynamic(() => import('./inventory-movements-view').then((mod) => mod.MovementDate), {
  loading: () => <Skeleton className="h-11 w-full md:h-9" />,
});

type Filter = ComponentProps<typeof ListFilters>['filters'][number];
type Base = Pick<Filter, 'label' | 'icon' | 'value'>;
type Choice = { value: string; onChange: (value: string) => void };

/** A filter with a handful of choices, all in sight. */
function choiceFilter(
  base: Base,
  all: string,
  labels: Readonly<Record<string, string>>,
  { value, onChange }: Choice,
): Filter {
  return {
    ...base,
    value: labels[value] ?? base.value,
    fields: (id) => (
      <Field label={base.label} htmlFor={id}>
        <RadioGroup
          options={[
            { value: ALL_VALUE, label: all },
            ...Object.entries(labels).map(([key, label]) => ({ value: key, label })),
          ]}
          value={value}
          onChange={onChange}
        />
      </Field>
    ),
    ...(value !== ALL_VALUE && { clear: () => onChange(ALL_VALUE) }),
  };
}

/** A filter with many choices, found by their name. */
function searchFilter(
  base: Base,
  { value, onChange }: Choice,
  {
    options,
    all,
    unknown = 'Nicht gefunden',
    ...copy
  }: {
    options: { value: string; label: string }[];
    all: string;
    /** What the filter shows for a value without an option. */
    unknown?: string;
  } & Pick<ComponentProps<typeof SearchableSelect>, 'ariaLabel' | 'searchPlaceholder' | 'emptyMessage'>,
): Filter {
  return {
    ...base,
    value:
      value === ALL_VALUE ? base.value : (options.find((option) => option.value === value)?.label ?? unknown),
    fields: (id) => (
      <Field label={base.label} htmlFor={id}>
        <SearchableSelect
          {...copy}
          options={[{ value: ALL_VALUE, label: all }, ...options]}
          value={value}
          onChange={onChange}
        />
      </Field>
    ),
    ...(value !== ALL_VALUE && { clear: () => onChange(ALL_VALUE) }),
  };
}

function placeFilter(filters: InventoryFilters, locations: InventoryLocation[]): Filter {
  return searchFilter(
    ITEM_FILTERS.location,
    { value: filters.locationFilter, onChange: filters.changeLocation },
    {
      options: locations.map(({ id, name }) => ({ value: id, label: name })),
      all: 'Alle Lager',
      ariaLabel: 'Nach Lager filtern',
      searchPlaceholder: 'Lager suchen …',
      emptyMessage: 'Kein Lager gefunden',
    },
  );
}

/** Type, stock state and place of the articles, for the desktop row, the phone's sheet and the chips. */
export function inventoryItemFilters(filters: InventoryFilters, locations: InventoryLocation[]): Filter[] {
  return [
    choiceFilter(ITEM_FILTERS.type, 'Alle Typen', INVENTORY_ITEM_TYPE_LABELS, {
      value: filters.typeFilter,
      onChange: filters.changeType,
    }),
    choiceFilter(ITEM_FILTERS.stock, 'Alle Bestände', INVENTORY_STOCK_STATUS_LABELS, {
      value: filters.stockFilter,
      onChange: filters.changeStock,
    }),
    placeFilter(filters, locations),
  ];
}

/** State and wholesaler of the orders. */
export function inventoryOrderFilters(
  filters: InventoryFilters,
  suppliers: readonly { id: string; name: string }[],
): Filter[] {
  return [
    searchFilter(
      ORDER_FILTERS.state,
      { value: filters.orderStateFilter, onChange: filters.changeOrderState },
      {
        options: PURCHASE_ORDER_STATES.map((state) => ({
          value: state,
          label: PURCHASE_ORDER_STATE_LABELS[state],
        })),
        all: 'Alle Status',
        ariaLabel: 'Nach Status filtern',
        searchPlaceholder: 'Status suchen …',
        emptyMessage: 'Kein Status gefunden',
      },
    ),
    searchFilter(
      ORDER_FILTERS.supplier,
      { value: filters.supplierFilter, onChange: filters.changeSupplier },
      {
        options: suppliers.map(({ id, name }) => ({ value: id, label: name })),
        all: 'Alle Großhändler',
        ariaLabel: 'Nach Großhändler filtern',
        searchPlaceholder: 'Großhändler suchen …',
        emptyMessage: 'Kein Großhändler gefunden',
      },
    ),
  ];
}

/** The kinds the app books today; older kinds still show under „Alle Bewegungen“. */
const KINDS: readonly (InventoryHistoryKind | 'transfer')[] = [
  'initial_count',
  'stock_in',
  'stock_out',
  'correction',
  'job_take',
  'job_use',
  'job_use_correction',
  'job_return',
  'transfer',
];

function periodText(from: string, to: string): string {
  if (from && to) return formatGermanDateRange(from, to);
  return from ? `ab ${formatGermanDate(from)}` : `bis ${formatGermanDate(to)}`;
}

/** Place, kind, person and dates of the history; everyone who booked comes with its page. */
export function inventoryMovementFilters(
  filters: InventoryFilters,
  locations: InventoryLocation[],
  history: InventoryMovementPage | null,
): Filter[] {
  const { fromDate, toDate } = filters;
  const loaded = history?.status === 'loaded';
  return [
    placeFilter(filters, locations),
    searchFilter(
      MOVEMENT_FILTERS.kind,
      { value: filters.kindFilter, onChange: filters.changeKind },
      {
        options: KINDS.map((kind) => ({
          value: kind,
          label: kind === 'transfer' ? 'Umlagerung' : INVENTORY_HISTORY_KIND_LABELS[kind],
        })),
        all: 'Alle Bewegungen',
        ariaLabel: 'Nach Bewegung filtern',
        searchPlaceholder: 'Bewegung suchen …',
        emptyMessage: 'Keine Bewegung gefunden',
      },
    ),
    searchFilter(
      MOVEMENT_FILTERS.person,
      { value: filters.personFilter, onChange: filters.changePerson },
      {
        options: loaded ? history.people.map(({ id, name }) => ({ value: id, label: name })) : [],
        all: 'Alle Personen',
        ...(!loaded && { unknown: 'Ausgewählt' }),
        ariaLabel: 'Nach Person filtern',
        searchPlaceholder: 'Person suchen …',
        emptyMessage: 'Keine Person gefunden',
      },
    ),
    {
      ...MOVEMENT_FILTERS.period,
      value: fromDate || toDate ? periodText(fromDate, toDate) : MOVEMENT_FILTERS.period.value,
      fields: (id) => (
        <>
          <Field label="Von" htmlFor={`${id}-from`}>
            <MovementDate
              id={`${id}-from`}
              ariaLabel="Bewegungen ab"
              value={fromDate}
              onChange={filters.changeFromDate}
            />
          </Field>
          <Field label="Bis" htmlFor={`${id}-to`}>
            <MovementDate
              id={`${id}-to`}
              ariaLabel="Bewegungen bis"
              value={toDate}
              onChange={filters.changeToDate}
            />
          </Field>
        </>
      ),
      ...((fromDate || toDate) && { clear: filters.clearDates }),
    },
  ];
}
