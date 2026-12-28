import { ClipboardCheck, Layers, MapPin, PackageCheck, Warehouse, X } from 'lucide-react';
import { Children, type ComponentProps, type ReactElement, type ReactNode } from 'react';

import { Section, type RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ListFigures } from '@/components/shared/list-figures';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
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

/** The history and the orders bring their own filters and pages. */
export function hasOwnFilters(tab: InventoryTab): boolean {
  return tab === 'movements' || tab === 'orders';
}

/** Contents other than list rows keep their distance from the tabs on a phone; rows bring their own. */
export const TAB_CONTENT_CLASS = 'pt-3 md:pt-0';

export const TRANSFER_STOCK = 'Umlagern';

/** A place and its article pages stay together. The final line separates the pager for places. */
export function StockPlacesFrame({ paged, children }: { paged: boolean; children: ReactNode }) {
  return (
    <div className={paged ? 'border-b pb-6' : undefined} style={{ hyphens: 'auto' }}>
      {Children.map(children, (section) => (
        <div className="not-first:mt-7.5">{section}</div>
      ))}
    </div>
  );
}

export function StockRows({ busy = false, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <div className="divide-y" aria-busy={busy} inert={busy}>
      {children}
    </div>
  );
}

/** The lists of places and articles wait in place during filter and page changes. */
export function InventoryRows({
  tab,
  busy,
  children,
}: {
  tab: InventoryTab;
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={INVENTORY_TABS.find((item) => item.value === tab)?.label}
      aria-busy={busy}
      inert={busy}
      className={tab === 'locations' ? TAB_CONTENT_CLASS : undefined}
    >
      {children}
    </div>
  );
}

const ANY = { value: 'Alle' } as const;
/** The item filters while none is set. */
export const ITEM_FILTERS = {
  type: { label: 'Typ', icon: Layers, ...ANY },
  stock: { label: 'Bestand', icon: PackageCheck, ...ANY },
  location: { label: 'Lager', icon: MapPin, ...ANY },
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
      <p className="mt-2 text-xs text-muted-foreground">
        Fehlt geplantes Material, zählt der Artikel nur als „Unterdeckt“, auch bei leerem Lager.
      </p>
    </>
  );
}

type Frame = ComponentProps<typeof ListContentFrame<InventoryTab>>;

/** Below the title on every office tab: the figures, the tabs with the totals the page has read, the results. */
export function InventoryResults({
  totals,
  tabs,
  search,
  detail,
  loadingTab,
  ...content
}: Omit<Frame, 'detail' | 'figures' | 'tabs' | 'search'> & {
  /** Omit while the page loads. */
  totals?: Totals;
  detail?: ReactElement | undefined;
  loadingTab?: InventoryTab | undefined;
  tabs: { loading: true } | { value: InventoryTab; onChange: (value: InventoryTab) => void };
  /** Orders have no article search. */
  search?:
    | undefined
    | { loading: true }
    | Omit<Extract<Frame['search'], { value: string }>, 'label' | 'placeholder' | 'refresh'>;
}): ReactElement {
  const pane = loadingTab ? (
    loadingTab === 'all' || loadingTab === 'planned' || loadingTab === 'orders' ? (
      <InventoryPreviewSkeleton tab={loadingTab} />
    ) : null
  ) : (
    detail
  );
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
      {...(search && { search: { label: 'Artikel suchen', placeholder: 'Name, SKU, Barcode …', ...search } })}
      {...(pane && { detail: pane })}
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
export const COUNT_STOCK = { label: 'Zählen', icon: ClipboardCheck, outline: true } as const;

/** The Lager tab: what its tools do not change and the create step, then one section per Lager. */
export function LocationsFrame({ create, children }: Record<'create' | 'children', ReactNode>): ReactElement {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-action text-muted-foreground">
          Suche und Filter gelten für „Alle Artikel“ und „Geplant“. Die Lagerübersicht bleibt gleich.
        </p>
        {create}
      </div>
      <div className="grid gap-8 xl:grid-cols-2" style={{ hyphens: 'auto' }}>
        {children}
      </div>
    </div>
  );
}

/** The place heading holds the same space for the count action during and after a read. */
export function PlaceSection({
  title,
  note,
  count,
  action,
  state,
}: {
  title: string;
  note: string;
  count?: string | null;
  action?: ComponentProps<typeof Section>['action'];
  state: RegionState;
}) {
  return (
    <Section
      title={title}
      icon={Warehouse}
      note={note}
      {...(count !== undefined && { count })}
      {...(action && { action })}
      state={state}
    />
  );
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

/** A named phone list matches the scroll region of the table on larger screens. */
export function InventoryPhoneList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ListPageRows composed>
      <ul className="divide-y" aria-label={label}>
        {children}
      </ul>
    </ListPageRows>
  );
}

export function InventoryRowDetails({ children }: { children: ReactNode }) {
  return <div className="min-w-0 space-y-0.5 wrap-anywhere">{children}</div>;
}

/** The list beside the preview owns the notice and retry for their shared read. */
export function InventoryDetail({
  busy,
  stale,
  children,
}: {
  busy: boolean;
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div inert={busy || stale} aria-busy={busy} className={stale ? 'opacity-60' : undefined}>
      {children}
    </div>
  );
}

export function ArticlePreviewHeading({ label, close }: { label: string; close: () => void }) {
  return (
    <>
      <span className="min-w-0 flex-1">{label}</span>
      <Button variant="ghost" size="icon" label="Vorschau schließen" onClick={close}>
        <X />
      </Button>
    </>
  );
}

export function InventoryFacts({ entries }: { entries: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="divide-y text-action">
      {entries.map(([name, value], index) => (
        <ListRow key={index} variant="record" className="flex items-start justify-between gap-3">
          <dt className="min-w-0 max-w-36 shrink-0 text-muted-foreground wrap-anywhere">{name}</dt>
          <dd className="min-w-0 text-right tabular-nums wrap-anywhere">{value}</dd>
        </ListRow>
      ))}
    </dl>
  );
}

function InventoryPreviewSkeleton({ tab }: { tab: InventoryTab }) {
  return (
    <>
      <div className="mb-1 flex items-center justify-between gap-2">
        <Skeleton className="h-4 w-24" />
        {tab === 'orders' && (
          <ButtonSkeleton variant="outline" size="sm">
            Öffnen
          </ButtonSkeleton>
        )}
        <IconButtonSkeleton />
      </div>
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="my-1 h-5 w-1/2" />
      {Array.from({ length: tab === 'orders' ? 3 : 5 }, (_, index) => (
        <ListRow key={index} variant="record" skeleton className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-16" />
        </ListRow>
      ))}
      {tab !== 'orders' && (
        <div className="mt-4.5 flex flex-wrap items-center gap-2">
          <ButtonSkeleton variant="outline" size="sm">
            Bestand ändern
          </ButtonSkeleton>
          <ButtonSkeleton variant="outline" size="sm">
            Bearbeiten
          </ButtonSkeleton>
        </div>
      )}
    </>
  );
}
