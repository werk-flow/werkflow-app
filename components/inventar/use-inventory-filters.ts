'use client';

import { useState } from 'react';

import type { useListNavigation } from '@/hooks/use-list-navigation';
import type { InventoryOverview } from '@/lib/inventory/types';
import type { InventoryFigure, InventoryTab } from './inventory-parts';

export type InventoryFilters = {
  /** The chosen tab, ahead of the address while its results are read. */
  tab: InventoryTab;
  /** Opens a tab on its first page; the filters stay. */
  changeTab: (tab: InventoryTab) => void;
  /** Opens exactly the articles a figure counts: every other item filter clears. */
  openFigure: (figure: InventoryFigure) => void;
  search: string;
  typeFilter: string;
  stockFilter: string;
  locationFilter: string;
  /** The movement history's kind, person and Berlin date range (`YYYY-MM-DD`, empty for no bound). */
  kindFilter: string;
  personFilter: string;
  fromDate: string;
  toDate: string;
  /** The orders' state and wholesaler. */
  orderStateFilter: string;
  supplierFilter: string;
  changeSearch: (value: string) => void;
  changeType: (value: string) => void;
  changeStock: (value: string) => void;
  changeLocation: (value: string) => void;
  changeKind: (value: string) => void;
  changePerson: (value: string) => void;
  changeFromDate: (value: string) => void;
  changeToDate: (value: string) => void;
  changeOrderState: (value: string) => void;
  changeSupplier: (value: string) => void;
  /** Clears both bounds of the date range at once. */
  clearDates: () => void;
  /** Clears the history's search and filters at once. */
  resetHistoryFilters: () => void;
  /** Clears the orders' filters at once. */
  resetOrderFilters: () => void;
  /** Whether a search or filter narrows the item views. */
  itemsFiltered: boolean;
  /** Clears the item views' search and filters at once. */
  resetItemFilters: () => void;
};

type Query = InventoryOverview['page']['query'];
type FilterKey =
  | 'search'
  | 'type'
  | 'stock'
  | 'location'
  | 'kind'
  | 'person'
  | 'from'
  | 'to'
  | 'orderState'
  | 'supplier';
type FilterValues = Record<FilterKey, string> & { tab: InventoryTab };

/** The URL value of the tab and each filter, an empty search and date bound included. */
function filterValues(query: Query): FilterValues {
  return {
    tab: query.tab,
    search: query.search,
    type: query.type,
    stock: query.stock,
    location: query.location,
    kind: query.kind,
    person: query.person,
    from: query.from,
    to: query.to,
    orderState: query.orderState,
    supplier: query.supplier,
  };
}

const DATES_RESET = { from: '', to: '' } as const;
/** The history's filters at their defaults; the item views' type and stock stay. */
const HISTORY_RESET = {
  search: '',
  location: 'all',
  kind: 'all',
  person: 'all',
  ...DATES_RESET,
} as const;
const ORDERS_RESET = { orderState: 'all', supplier: 'all' } as const;
/** The item views' filters at their defaults. */
const ITEMS_RESET = { search: '', type: 'all', stock: 'all', location: 'all' } as const;

/** Whether these values leave out articles: the inputs' own, or those of a read. */
export function filtersItems(values: Record<keyof typeof ITEMS_RESET, string>): boolean {
  return values.search !== '' || values.type !== 'all' || values.stock !== 'all' || values.location !== 'all';
}

/**
 * The tab and the filter inputs of the inventory list, its movement history and its orders. The URL
 * query owns the server page; the inputs answer at once and take the query's
 * values again when a navigation from elsewhere has settled.
 */
export function useInventoryFilters(
  query: Query,
  navigation: ReturnType<typeof useListNavigation>,
): InventoryFilters {
  const [values, setValues] = useState(() => filterValues(query));
  const filterKey = JSON.stringify(filterValues(query));
  const [appliedFilterKey, setAppliedFilterKey] = useState(filterKey);
  if (appliedFilterKey !== filterKey && !navigation.busy) {
    setAppliedFilterKey(filterKey);
    setValues(filterValues(query));
  } else if (values.tab !== query.tab && !navigation.busy) {
    // The clicked tab's read was given up, so the next navigation starts from the open tab.
    setValues((previous) => ({ ...previous, tab: query.tab }));
  }

  const change =
    (key: FilterKey, delay = 0) =>
    (value: string): void => {
      setValues((previous) => ({ ...previous, [key]: value }));
      navigation.navigate({ [key]: value, page: 1 }, delay);
    };

  const reset = (defaults: Partial<Record<FilterKey, string>>): void => {
    setValues((previous) => ({ ...previous, ...defaults }));
    navigation.navigate({ ...defaults, page: 1 });
  };

  return {
    tab: values.tab,
    changeTab: (tab) => {
      setValues((previous) => ({ ...previous, tab }));
      navigation.navigate({ tab, page: 1 });
    },
    openFigure: (figure) => {
      setValues((previous) => ({ ...previous, ...ITEMS_RESET, ...figure }));
      navigation.navigate({ ...ITEMS_RESET, ...figure, page: 1 });
    },
    search: values.search,
    typeFilter: values.type,
    stockFilter: values.stock,
    locationFilter: values.location,
    kindFilter: values.kind,
    personFilter: values.person,
    fromDate: values.from,
    toDate: values.to,
    orderStateFilter: values.orderState,
    supplierFilter: values.supplier,
    changeSearch: change('search', 200),
    changeType: change('type'),
    changeStock: change('stock'),
    changeLocation: change('location'),
    changeKind: change('kind'),
    changePerson: change('person'),
    changeFromDate: change('from'),
    changeToDate: change('to'),
    changeOrderState: change('orderState'),
    changeSupplier: change('supplier'),
    clearDates: () => reset(DATES_RESET),
    resetHistoryFilters: () => reset(HISTORY_RESET),
    resetOrderFilters: () => reset(ORDERS_RESET),
    itemsFiltered: filtersItems(values),
    resetItemFilters: () => reset(ITEMS_RESET),
  };
}
