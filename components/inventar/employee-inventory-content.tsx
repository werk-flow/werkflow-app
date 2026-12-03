'use client';

import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { ListPagination } from '@/components/shared/list-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { TransferStockButton } from './inventory-item-row-parts';

export function EmployeeInventoryContent({ stock }: { stock: EmployeeInventoryStock }) {
  const navigation = useListNavigation();
  useRealtimeRouterRefresh({
    tables: ['inventory_locations', 'inventory_items', 'inventory_stock_levels', 'inventory_page_signals'],
  });
  return (
    <PageShell>
      <PageHeader title="Inventar" subtitle="Bestände im Lager und in den Fahrzeugen" />
      <PageBody className="space-y-4">
        {stock.locations.length === 0 ? (
          <EmptyState
            title="Noch keine Lager"
            description="Im Büro kann ein Lager oder Fahrzeug angelegt werden."
          />
        ) : stock.places.length === 0 ? (
          <EmptyState
            title="Keine Lager gefunden"
            description="Wechsle die Seite, um weitere Lager zu sehen."
          />
        ) : (
          stock.places.map((location) => (
            <EmployeeLocationStock
              key={location.id}
              location={location}
              stock={stock}
              navigation={navigation}
            />
          ))
        )}
        {(stock.placeTotal > 12 || stock.placePage > 1) && (
          <ListPagination
            page={stock.placePage}
            total={stock.placeTotal}
            pageSize={12}
            label="Lagerseiten"
            busy={navigation.busy}
            onPageChange={(page) => navigation.navigate({ stock_places_page: page })}
          />
        )}
      </PageBody>
    </PageShell>
  );
}

function EmployeeLocationStock({
  location,
  stock,
  navigation,
}: {
  location: EmployeeInventoryStock['places'][number];
  stock: EmployeeInventoryStock;
  navigation: ReturnType<typeof useListNavigation>;
}) {
  const rows = location.rows;
  return (
    <section className="min-w-0 rounded-lg border bg-card p-4 shadow-xs" aria-label={location.name}>
      <h2 className="mb-3 font-semibold wrap-anywhere">{location.name}</h2>
      {rows.length === 0 ? (
        <EmptyState
          size="compact"
          title={
            location.total ? 'Auf dieser Seite gibt es keine Artikel.' : 'Keine Artikel in diesem Lager.'
          }
        />
      ) : (
        <div className="divide-y" aria-busy={navigation.busy} inert={navigation.busy}>
          {rows.map((row) => (
            <ListRow key={row.id} className="flex-wrap gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium wrap-anywhere">{row.item.name}</p>
                <p className="text-sm tabular-nums text-muted-foreground">
                  {formatInventoryQuantity(row.quantity, row.item.unit, 3)}
                </p>
              </div>
              <TransferStockButton item={row.item} locations={stock.locations} fromLocationId={location.id} />
            </ListRow>
          ))}
        </div>
      )}
      <ListPagination
        page={location.page}
        total={location.total}
        pageSize={LIST_PAGE_SIZE}
        label="Artikelseiten"
        busy={navigation.busy}
        onPageChange={(page) => navigation.navigate({ [`stock_page_${location.id}`]: page })}
      />
    </section>
  );
}
