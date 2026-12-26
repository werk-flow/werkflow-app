'use client';

import type { ComponentProps } from 'react';

import type { ListFilters } from '@/components/shared/list-filters';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type { InventoryLocation } from '@/lib/inventory/types';
import { INVENTORY_ITEM_TYPE_LABELS, INVENTORY_STOCK_STATUS_LABELS } from '@/lib/inventory/types';
import { ITEM_FILTERS } from './inventory-parts';
import type { InventoryFilters } from './use-inventory-filters';

const ALL_VALUE = 'all';

type Filter = ComponentProps<typeof ListFilters>['filters'][number];

/** A filter with a handful of choices, all in sight. */
function choiceFilter(
  base: (typeof ITEM_FILTERS)['type' | 'stock'],
  all: string,
  labels: Readonly<Record<string, string>>,
  value: string,
  onChange: (value: string) => void,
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

/** Type, stock state and place of the articles, for the desktop row, the phone's sheet and the chips. */
export function inventoryItemFilters(filters: InventoryFilters, locations: InventoryLocation[]): Filter[] {
  const { typeFilter, stockFilter, locationFilter, changeLocation } = filters;
  const place = locations.find((location) => location.id === locationFilter);
  return [
    choiceFilter(ITEM_FILTERS.type, 'Alle Typen', INVENTORY_ITEM_TYPE_LABELS, typeFilter, filters.changeType),
    choiceFilter(
      ITEM_FILTERS.stock,
      'Alle Bestände',
      INVENTORY_STOCK_STATUS_LABELS,
      stockFilter,
      filters.changeStock,
    ),
    {
      ...ITEM_FILTERS.location,
      value: locationFilter === ALL_VALUE ? ITEM_FILTERS.location.value : (place?.name ?? 'Nicht gefunden'),
      fields: (id) => (
        <Field label={ITEM_FILTERS.location.label} htmlFor={id}>
          <SearchableSelect
            ariaLabel="Nach Lager filtern"
            options={[
              { value: ALL_VALUE, label: 'Alle Lager' },
              ...locations.map((location) => ({ value: location.id, label: location.name })),
            ]}
            value={locationFilter}
            onChange={changeLocation}
            searchPlaceholder="Lager suchen …"
            emptyMessage="Kein Lager gefunden"
          />
        </Field>
      ),
      ...(locationFilter !== ALL_VALUE && { clear: () => changeLocation(ALL_VALUE) }),
    },
  ];
}
