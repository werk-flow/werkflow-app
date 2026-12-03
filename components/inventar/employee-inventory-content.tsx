'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { ListPagination } from '@/components/shared/list-pagination';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { EmployeeInventoryStock } from '@/lib/inventory/employee-stock-read';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { InventoryTransferDialog } from './inventory-transfer-dialog';

export function EmployeeInventoryContent({ stock }: { stock: EmployeeInventoryStock }) {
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
        ) : (
          stock.locations.map((location) => (
            <EmployeeLocationStock key={location.id} location={location} stock={stock} />
          ))
        )}
      </PageBody>
    </PageShell>
  );
}

function EmployeeLocationStock({
  location,
  stock,
}: {
  location: EmployeeInventoryStock['locations'][number];
  stock: EmployeeInventoryStock;
}) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<EmployeeInventoryStock['rows'][number] | null>(null);
  const rows = stock.rows.filter((row) => row.locationId === location.id);
  const shownPage = Math.min(page, Math.max(1, Math.ceil(rows.length / 50)));
  return (
    <section className="min-w-0 rounded-lg border bg-card p-4 shadow-xs" aria-label={location.name}>
      <h2 className="mb-3 font-semibold wrap-anywhere">{location.name}</h2>
      {rows.length === 0 ? (
        <EmptyState size="compact" title="Keine Artikel in diesem Lager." />
      ) : (
        <div className="divide-y">
          {rows.slice((shownPage - 1) * 50, shownPage * 50).map((row) => (
            <ListRow key={row.id} className="flex-wrap gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium wrap-anywhere">{row.item.name}</p>
                <p className="text-sm tabular-nums text-muted-foreground">
                  {formatInventoryQuantity(row.quantity, row.item.unit, 3)}
                </p>
              </div>
              <Button variant="outline" onClick={() => setSelected(row)}>
                Umlagern
              </Button>
            </ListRow>
          ))}
        </div>
      )}
      <ListPagination
        page={shownPage}
        total={rows.length}
        pageSize={50}
        label="Artikelseiten"
        onPageChange={setPage}
      />
      {selected && (
        <InventoryTransferDialog
          open
          item={selected.item}
          locations={stock.locations}
          fromLocationId={location.id}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        />
      )}
    </section>
  );
}
