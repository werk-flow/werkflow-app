import type { ReactElement, ReactNode } from 'react';

import { ListRange } from '@/components/shared/list-pagination';
import type { PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import type { InventoryMovementPage, InventoryOverview } from '@/lib/inventory/types';
import { lastListPage } from '@/lib/ui/list-pagination';
import { filtersItems, type InventoryFilters } from './use-inventory-filters';

type Reads = {
  overview: InventoryOverview;
  history: InventoryMovementPage | null;
  orders: PurchaseOrderPage | null;
};

/**
 * How many movements or orders match, or how many articles the filters leave where neither a pager nor an empty state says it.
 * The filters are those of the read: a filter just set has not counted anything yet.
 */
function matchCount({ overview: { page }, history, orders }: Reads): ReactNode {
  if (history?.status === 'loaded')
    return `${history.total} ${history.total === 1 ? 'Bewegung' : 'Bewegungen'}`;
  if (orders?.status === 'loaded')
    return `${orders.total} ${orders.total === 1 ? 'Bestellung' : 'Bestellungen'}`;
  const listsItems = page.query.tab === 'all' || page.query.tab === 'planned';
  const oneFilledPage = page.query.page === 1 && page.total > 0 && lastListPage(page.total) === 1;
  return listsItems && filtersItems(page.query) && oneFilledPage ? <ListRange total={page.total} /> : null;
}

/**
 * The organization's totals. On a phone one line: the figure below names the planned articles.
 * While a clicked tab loads, or its read failed, the last part is missing and nothing gets replaced.
 */
export function inventorySummary(
  props: Reads,
  tab: InventoryFilters['tab'],
): { summary: ReactElement; phoneSummary: ReactElement } {
  const { summary, locations, page } = props.overview;
  const waiting = tab !== page.query.tab;
  const count = waiting ? null : matchCount(props);
  const ownTotal = tab === 'movements' || tab === 'orders';
  const phoneCount = count ?? (waiting || ownTotal ? null : `${summary.stockedItems} mit Bestand`);
  const totals = `${summary.totalItems} Artikel · ${locations.length} Lager`;
  return {
    summary: (
      <>
        {totals} · {summary.plannedItems} geplante Artikel · {summary.stockedItems} Artikel mit Bestand
        {count && <> · {count}</>}
      </>
    ),
    phoneSummary: (
      <>
        {totals}
        {phoneCount && <> · {phoneCount}</>}
      </>
    ),
  };
}
