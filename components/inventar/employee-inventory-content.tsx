'use client';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { ListPagination } from '@/components/shared/list-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { TransferStockButton } from './inventory-item-row-parts';
import { EMPLOYEE_INVENTORY_SUBTITLE, EmployeePlaceFrame } from './inventory-parts';

export function EmployeeInventoryContent({ stock }: { stock: EmployeeInventoryStock }) {
  const navigation = useListNavigation();
  useRealtimeRouterRefresh({
    tables: ['inventory_locations', 'inventory_items', 'inventory_stock_levels', 'inventory_page_signals'],
  });
  return (
    <PageShell>
      <PageHeader title={<RoleName href="/inventar" />} subtitle={EMPLOYEE_INVENTORY_SUBTITLE} />
      <PageBody className="space-y-4">
        {stock.placeTotal === 0 ? (
          <EmptyState
            title="Noch keine Lager"
            reason="Deine Organisation hat noch kein Lager und kein Fahrzeug angelegt."
            nextStep="Das Büro legt sie an; danach siehst du hier ihre Bestände."
          />
        ) : stock.places.length === 0 ? (
          <EmptyState
            title="Keine Lager gefunden"
            reason="Auf dieser Seite steht kein Lager mehr."
            action={
              <Button variant="outline" onClick={() => navigation.navigate({ stock_places_page: null })}>
                Zur ersten Seite
              </Button>
            }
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
    <EmployeePlaceFrame name={location.name} label={location.name}>
      {rows.length === 0 ? (
        location.total ? (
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
        )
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
    </EmployeePlaceFrame>
  );
}
