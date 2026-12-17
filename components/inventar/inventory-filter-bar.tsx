'use client';

import { SearchInput } from '@/components/ui/search-input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { InventoryLocation } from '@/lib/inventory/types';
import { INVENTORY_ITEM_TYPE_LABELS, INVENTORY_STOCK_STATUS_LABELS } from '@/lib/inventory/types';
import { InventoryFilterFrame } from './inventory-parts';
import type { InventoryFilters } from './use-inventory-filters';

const ALL_VALUE = 'all';

export function InventoryFilterBar({
  filters,
  locations,
}: {
  filters: InventoryFilters;
  locations: InventoryLocation[];
}) {
  return (
    <InventoryFilterFrame
      search={
        <SearchInput
          value={filters.search}
          onValueChange={filters.changeSearch}
          placeholder="Suchen"
          aria-label="Artikel suchen"
        />
      }
      type={
        <Select value={filters.typeFilter} onValueChange={filters.changeType}>
          <SelectTrigger aria-label="Nach Typ filtern">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_VALUE}>Alle Typen</SelectItem>
            {Object.entries(INVENTORY_ITEM_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      stock={
        <Select value={filters.stockFilter} onValueChange={filters.changeStock}>
          <SelectTrigger aria-label="Nach Bestand filtern">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_VALUE}>Alle Bestände</SelectItem>
            {Object.entries(INVENTORY_STOCK_STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      location={
        <SearchableSelect
          ariaLabel="Nach Lager filtern"
          options={[
            { value: ALL_VALUE, label: 'Alle Lager' },
            ...locations.map((location) => ({
              value: location.id,
              label: location.name,
            })),
          ]}
          value={filters.locationFilter}
          onChange={filters.changeLocation}
          searchPlaceholder="Lager suchen …"
          emptyMessage="Kein Lager gefunden"
        />
      }
    />
  );
}
