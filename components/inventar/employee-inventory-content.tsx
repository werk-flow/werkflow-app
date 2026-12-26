'use client';

import type { ReactElement, ReactNode } from 'react';

import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { ListPagination } from '@/components/shared/list-pagination';
import { Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { lastListPage } from '@/lib/ui/list-pagination';
import { TransferStockButton } from './inventory-item-row-parts';
import { EMPLOYEE_INVENTORY, StockRow } from './inventory-parts';
import { useLastRead } from './use-last-read';

const PLACES_PER_PAGE = 12;

type Navigation = ReturnType<typeof useListNavigation>;

/** The field worker's page around its results, loaded and failed. */
export function EmployeeInventoryFrame({ children }: { children: ReactNode }): ReactElement {
  return <ListPage {...EMPLOYEE_INVENTORY}>{children}</ListPage>;
}

/**
 * The field worker's stock. A refresh that fails keeps the last places and an open transfer with
 * its entries; only a page that never loaded shows the failure alone.
 */
export function EmployeeInventoryContent({
  readKey,
  stock,
  failure,
}: {
  readKey: string;
  /** Null when the read failed. */
  stock: EmployeeInventoryStock | null;
  failure: string;
}): ReactElement {
  const shown = useLastRead(readKey, stock);
  if (!shown) return <ListPageContent results={{ kind: 'failed', message: failure }} />;
  return <LoadedStock stock={shown} stale={!stock} />;
}

function LoadedStock({ stock, stale }: { stock: EmployeeInventoryStock; stale: boolean }) {
  const { refresh, isPending } = useRouterRefresh();
  const navigation = useListNavigation();
  useRealtimeRouterRefresh({
    tables: ['inventory_locations', 'inventory_items', 'inventory_stock_levels', 'inventory_page_signals'],
  });
  const lastPage = lastListPage(stock.placeTotal, PLACES_PER_PAGE);
  // A single page of places turns no page, so it keeps no empty slot below the list for that wait.
  const pagination = (lastPage > 1 || stock.placePage > 1) && {
    page: stock.placePage,
    total: stock.placeTotal,
    pageSize: PLACES_PER_PAGE,
    label: 'Lagerseiten',
    busy: navigation.busy,
    // „Zurück“ from a page that no longer exists leads to the last one that does.
    onPageChange: (page: number) => navigation.navigate({ stock_places_page: Math.min(page, lastPage) }),
  };
  return (
    <StaleRegion stale={stale} onRetry={async () => refresh()} retryPending={isPending}>
      <ListPageContent results={placesState(stock, navigation)} {...(pagination && { pagination })} />
    </StaleRegion>
  );
}

function placesState(stock: EmployeeInventoryStock, navigation: Navigation): RegionState {
  if (stock.placeTotal === 0)
    return {
      kind: 'empty',
      empty: {
        title: 'Noch keine Lager',
        reason: 'Deine Organisation hat noch kein Lager und kein Fahrzeug angelegt.',
        nextStep: 'Das Büro legt sie an; danach siehst du hier ihre Bestände.',
      },
    };
  if (stock.places.length === 0)
    return {
      kind: 'empty',
      empty: {
        title: 'Keine Lager gefunden',
        reason: 'Auf dieser Seite steht kein Lager mehr.',
        action: (
          <Button
            variant="outline"
            pending={navigation.busy}
            onClick={() => navigation.navigate({ stock_places_page: null })}
          >
            Zur ersten Seite
          </Button>
        ),
      },
    };
  return {
    kind: 'ready',
    content: (
      // The line keeps the last place's article pages apart from the pages of places.
      <div className={stock.placeTotal > PLACES_PER_PAGE ? 'border-b pb-6' : undefined}>
        {stock.places.map((place) => (
          <div key={place.id} className="not-first:mt-7.5" style={{ hyphens: 'auto' }}>
            <Section
              title={place.name}
              count={place.total}
              state={{
                kind: 'ready',
                content: <PlaceStock place={place} locations={stock.locations} navigation={navigation} />,
              }}
            />
          </div>
        ))}
      </div>
    ),
  };
}

function PlaceStock({
  place,
  locations,
  navigation,
}: {
  place: EmployeeInventoryStock['places'][number];
  locations: EmployeeInventoryStock['locations'];
  navigation: Navigation;
}) {
  const lastPage = lastListPage(place.total);
  return (
    <>
      {place.rows.length > 0 ? (
        <div className="divide-y" aria-busy={navigation.busy} inert={navigation.busy}>
          {place.rows.map((row) => (
            <StockRow
              key={row.id}
              name={row.item.name}
              quantity={formatInventoryQuantity(row.quantity, row.item.unit, 3)}
              action={<TransferStockButton item={row.item} locations={locations} fromLocationId={place.id} />}
            />
          ))}
        </div>
      ) : place.total > 0 ? (
        <EmptyState
          size="compact"
          title="Keine Artikel auf dieser Seite."
          reason="Die Artikel dieses Lagers stehen auf den vorigen Seiten."
          nextStep="Blättere zurück."
        />
      ) : (
        <EmptyState
          size="compact"
          title="Keine Artikel in diesem Lager."
          reason="Hier ist gerade nichts eingelagert."
          nextStep="Bringst du Material her, buche es im Büro ein."
        />
      )}
      {(lastPage > 1 || place.page > 1) && (
        <ListPagination
          page={place.page}
          total={place.total}
          label="Artikelseiten"
          busy={navigation.busy}
          onPageChange={(page) =>
            navigation.navigate({ [`stock_page_${place.id}`]: Math.min(page, lastPage) })
          }
        />
      )}
    </>
  );
}
