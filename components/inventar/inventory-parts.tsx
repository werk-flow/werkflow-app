import {
  ArrowRightLeft,
  Building2,
  CalendarRange,
  CircleCheck,
  ClipboardCheck,
  Layers,
  MapPin,
  PackageCheck,
  UserRound,
} from 'lucide-react';
import { Fragment, type ComponentProps, type ReactElement, type ReactNode } from 'react';

import { ListFigures } from '@/components/shared/list-figures';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { ListRow } from '@/components/ui/list-row';
import type { InventoryPageQuery } from '@/lib/inventory/list-page';
import type { InventoryOverview } from '@/lib/inventory/types';
import { ROLE_NAMES } from '@/lib/ui/nav-names';

// The fixed parts of `/inventar`. The page and its loading screen render the
// same ones, so a part that changes changes both.

export type InventoryTab = InventoryPageQuery['tab'];

const INVENTORY_TABS: { value: InventoryTab; label: string }[] = [
  { value: 'all', label: 'Alle Artikel' },
  { value: 'locations', label: 'Lager' },
  { value: 'planned', label: 'Geplant' },
  { value: 'movements', label: 'Bewegungen' },
  { value: 'orders', label: 'Bestellungen' },
];

/** The tab an address names; without one the page opens with every article. */
export function inventoryTabOf(value: string | null): InventoryTab {
  return INVENTORY_TABS.find((tab) => tab.value === value)?.value ?? 'all';
}

export const OFFICE_INVENTORY = { title: ROLE_NAMES['/inventar'].office } as const;

/** What the open tab creates. */
export function inventoryPrimary(tab: InventoryTab): { label: string; docked: true } {
  return { label: tab === 'orders' ? 'Bestellung anlegen' : 'Artikel anlegen', docked: true };
}

/** Contents other than list rows keep their distance from the tabs on a phone; rows bring their own. */
export const TAB_CONTENT_CLASS = 'pt-3 md:pt-0';

const ANY = { value: 'Alle', fields: () => null } as const;
/** The item filters while none is set. */
export const ITEM_FILTERS = {
  type: { label: 'Typ', icon: Layers, ...ANY },
  stock: { label: 'Bestand', icon: PackageCheck, ...ANY },
  location: { label: 'Lager', icon: MapPin, ...ANY },
} as const;
/** The history's filters while none is set. */
export const MOVEMENT_FILTERS = {
  location: ITEM_FILTERS.location,
  kind: { label: 'Bewegung', icon: ArrowRightLeft, ...ANY },
  person: { label: 'Person', icon: UserRound, ...ANY },
  period: { label: 'Zeitraum', icon: CalendarRange, ...ANY },
} as const;
/** The orders' filters while none is set. */
export const ORDER_FILTERS = {
  state: { label: 'Status', icon: CircleCheck, ...ANY },
  supplier: { label: 'Großhändler', icon: Building2, ...ANY },
} as const;

/** What one figure shows: its tab, and there one stock state or every article. */
export type InventoryFigure = {
  tab: InventoryTab;
  stock: InventoryPageQuery['stock'];
};

type Summary = InventoryOverview['summary'];
type Totals = { summary: Summary; places: number; onOpen: (figure: InventoryFigure) => void };

/** The four counts, each the way to exactly its articles; without totals the same cells while they load. */
function InventoryFigures({ totals }: { totals: Totals | undefined }): ReactElement {
  const figure = (label: string, count: keyof Summary, open: InventoryFigure) => ({
    label,
    value: totals?.summary[count] ?? 0,
    action: { label: 'Ansehen', onClick: () => totals?.onOpen(open) },
  });
  return (
    <>
      <ListFigures
        loading={!totals}
        items={[
          figure('Geplante Artikel', 'plannedItems', { tab: 'planned', stock: 'all' }),
          {
            ...figure('Unterdeckt', 'shortfallItems', { tab: 'all', stock: 'shortfall' }),
            family: 'problem',
          },
          { ...figure('Knapp', 'lowStockItems', { tab: 'all', stock: 'low_stock' }), family: 'waiting' },
          { ...figure('Leer', 'outOfStockItems', { tab: 'all', stock: 'out_of_stock' }), family: 'problem' },
        ]}
      />
      <p className="mt-2 text-xs text-muted-foreground">Unterdeckt: mehr geplant als verfügbar</p>
    </>
  );
}

type Frame = ComponentProps<typeof ListContentFrame<InventoryTab>>;

/** Below the title on every office tab: the figures, the tabs with the totals the page has read, the results. */
export function InventoryResults({
  totals,
  tabs,
  search,
  phoneFilter,
  filters,
  shop,
  ...content
}: Omit<Frame, 'figures' | 'tabs' | 'search'> & {
  /** Omit while the page loads. */
  totals?: Totals;
  tabs: { loading: true } | { value: InventoryTab; onChange: (value: InventoryTab) => void };
  /** The orders' way into a wholesaler's shop: beside the filters at every width. */
  shop?: ReactElement | undefined;
  /** No search finds an order yet. */
  search?:
    | { loading: true }
    | Omit<Extract<Frame['search'], { value: string }>, 'label' | 'placeholder' | 'refresh'>;
}): ReactElement {
  // While loading, the strip keeps room for two digits.
  const counts: Partial<Record<InventoryTab, number>> = {
    all: totals?.summary.totalItems ?? 10,
    locations: totals?.places ?? 10,
    planned: totals?.summary.plannedItems ?? 10,
  };
  return (
    <ListContentFrame
      figures={<InventoryFigures totals={totals} />}
      tabs={{
        label: 'Inventar anzeigen',
        items: INVENTORY_TABS.map((tab) => {
          const count = counts[tab.value];
          return { ...tab, ...(count !== undefined && { count, hidePhoneCount: true }) };
        }),
        ...tabs,
      }}
      phoneFilter={
        shop ? (
          <div className="flex items-center gap-2">
            {phoneFilter}
            {shop}
          </div>
        ) : (
          phoneFilter
        )
      }
      filters={
        <>
          {filters}
          {shop && <div className="ml-auto">{shop}</div>}
        </>
      }
      {...(search && { search: { label: 'Artikel suchen', placeholder: 'Name, SKU, Barcode …', ...search } })}
      {...content}
    />
  );
}

/** The field worker's page around its results: loaded, loading and failed. */
export const EMPLOYEE_INVENTORY = {
  title: ROLE_NAMES['/inventar'].field,
  summary: 'Bestände im Lager und in den Fahrzeugen',
} as const;

/** The step at the heading of a Lager. */
export const COUNT_STOCK = { label: 'Zählen', icon: ClipboardCheck, variant: 'outline' } as const;

/** The Lager tab: what its tools do not change and the create step, then one section per Lager. */
export function LocationsFrame({ create, children }: Record<'create' | 'children', ReactNode>): ReactElement {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-action text-muted-foreground">
          Suche und Filter gelten nur für die Artikellisten.
        </p>
        {create}
      </div>
      <div className="grid gap-x-10 gap-y-7.5 xl:grid-cols-2" style={{ hyphens: 'auto' }}>
        {children}
      </div>
    </div>
  );
}

// „AUF-2026-1042“ has 13 characters. A typed number may have 100, which would widen its column past the screen.
const RECORD_NUMBER = /^(?=.*\d)(?=.*-).{1,16}$/;

/** Text whose job, project and order numbers move to the next line whole and do not break at a hyphen. */
export function WholeNumbers({ text }: { text: string }): ReactElement {
  return (
    <>
      {text.split(' ').map((word, index) => (
        <Fragment key={index}>
          {index > 0 && ' '}
          {RECORD_NUMBER.test(word) ? <span className="whitespace-nowrap">{word}</span> : word}
        </Fragment>
      ))}
    </>
  );
}

/** One line of its own among the muted facts below a phone row's title. */
export function FactLine({ children }: { children: ReactNode }): ReactElement {
  return <span className="min-w-0 basis-full wrap-anywhere">{children}</span>;
}

/** One article of a Lager. On a phone its name takes the whole first line, so no word breaks beside the button. */
export function StockRow({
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
