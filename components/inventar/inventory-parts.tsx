import type { ReactElement, ReactNode } from 'react';
import { FileUp, PackageSearch, Plus, RefreshCw, Warehouse } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { cardProps } from '@/components/ui/card';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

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

export const EMPLOYEE_INVENTORY_SUBTITLE = 'Bestände im Lager und in den Fahrzeugen';

export function InventoryTabStrip(): ReactElement {
  return (
    <TabsList>
      <TabsTrigger value="all">Alle Artikel</TabsTrigger>
      <TabsTrigger value="locations">Lager</TabsTrigger>
      <TabsTrigger value="planned">Geplant</TabsTrigger>
      <TabsTrigger value="movements">Bewegungen</TabsTrigger>
      <TabsTrigger value="orders">Bestellungen</TabsTrigger>
    </TabsList>
  );
}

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

/** One Lager as a field worker reads it: its name, its articles and their page. */
export function EmployeePlaceFrame({
  name,
  label,
  children,
}: {
  name: ReactNode;
  label?: string;
  /** The articles with their count line. */
  children: ReactNode;
}): ReactElement {
  return (
    <section {...cardProps('min-w-0 gap-3 p-4')} aria-label={label}>
      <SectionTitle as="h2" className="block leading-6 text-foreground wrap-anywhere">
        {name}
      </SectionTitle>
      <div>{children}</div>
    </section>
  );
}
