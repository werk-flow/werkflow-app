import type { ReactElement, ReactNode } from 'react';
import { FileUp, PackageSearch, Plus, RefreshCw, Warehouse } from 'lucide-react';

import { ListPage } from '@/components/shared/list-page';
import { ListRow } from '@/components/ui/list-row';
import { ROLE_NAMES } from '@/lib/ui/nav-names';

// The fixed parts of `/inventar`. The page and its loading screen render the
// same ones, so a part that changes changes both.

/** Icon and words of the office's header buttons, in their order. */
export const INVENTORY_BUTTONS = {
  csvImport: (
    <>
      <FileUp className="size-4" />
      CSV importieren
    </>
  ),
  wholesalerImport: (
    <>
      <PackageSearch className="size-4" />
      Großhandel importieren
    </>
  ),
  prices: (
    <>
      <RefreshCw className="size-4" />
      Preise vom Großhandel holen
    </>
  ),
  location: (
    <>
      <Warehouse className="size-4" />
      Lager anlegen
    </>
  ),
  item: (
    <>
      <Plus className="size-4" />
      Artikel anlegen
    </>
  ),
} as const;

/** The office's line under the title. */
export function inventoryCounts(items: number, locations: number, plannedItems: number): string {
  return `${items} Artikel · ${locations} Lager · ${plannedItems} geplante Artikel`;
}

/** The tabs' words by value, in their order. */
export const INVENTORY_TAB_LABELS = {
  all: 'Alle Artikel',
  locations: 'Lager',
  planned: 'Geplant',
  movements: 'Bewegungen',
  orders: 'Bestellungen',
} as const;

/** The tabs with the filters beside them, in one row only where both fit beside the sidebar. */
export function InventoryTabRow({ tabs, filters }: { tabs: ReactNode; filters: ReactNode }): ReactElement {
  return (
    <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
      {tabs}
      {filters}
    </div>
  );
}

/** The item filters: each control fills its place. */
export function InventoryFilterFrame({
  search,
  type,
  stock,
  location,
}: Record<'search' | 'type' | 'stock' | 'location', ReactNode>): ReactElement {
  return (
    <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
      <div className="min-w-0 md:w-64">{search}</div>
      <div className="md:w-44">{type}</div>
      <div className="md:w-40">{stock}</div>
      <div className="md:w-44">{location}</div>
    </div>
  );
}

/** The field worker's page around its results: loaded, loading and failed. */
export function EmployeeInventoryFrame({ children }: { children: ReactNode }): ReactElement {
  return (
    <ListPage title={ROLE_NAMES['/inventar'].field} summary="Bestände im Lager und in den Fahrzeugen">
      {children}
    </ListPage>
  );
}

/** One article of a Lager. On a phone its name takes the whole first line, so no word breaks beside the button. */
export function EmployeeStockRow({
  name,
  quantity,
  action,
  skeleton = false,
}: Record<'name' | 'quantity' | 'action', ReactNode> & { skeleton?: boolean }): ReactElement {
  return (
    <ListRow
      variant="result"
      skeleton={skeleton}
      className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-0.5 md:py-2.5"
    >
      <div className="min-w-0 basis-full text-sm font-semibold break-words md:flex-1">{name}</div>
      <div className="mr-auto text-action tabular-nums">{quantity}</div>
      {action}
    </ListRow>
  );
}
