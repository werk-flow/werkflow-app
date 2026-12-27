'use client';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { ListPagination } from '@/components/shared/list-pagination';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderListRow, PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { formatGermanDate } from '@/lib/utils';
import { IdsWaitingBasketList } from './ids-basket-list';
import { PURCHASE_ORDER_COLUMNS } from './order-columns';
import { LinkNumber } from './link-number';
import { PurchaseOrderStateBadge, OrderTarget, positionCount } from './order-state-badge';

/** The orders of `/inventar`: newest first, 50 to a page, by state and supplier. */
export function PurchaseOrderListView({
  orders,
  waitingBaskets,
  filtered,
  onReset,
  page,
  navigation,
  onCreate,
  createPending,
}: {
  orders: PurchaseOrderPage;
  /** Received IDS baskets, listed above the orders while one waits. */
  waitingBaskets: IdsWaitingBaskets;
  filtered: boolean;
  onReset: () => void;
  page: number;
  navigation: ReturnType<typeof useListNavigation>;
  onCreate: () => void;
  /** The create dialog's module is still downloading. */
  createPending: boolean;
}) {
  // A renamed job or project changes the „Für“ column; the orders themselves refresh with the page's signal.
  useRealtimeRouterRefresh({ tables: ['jobs', 'projects'] });
  return (
    <div className="space-y-4">
      <IdsWaitingBasketList baskets={waitingBaskets} />
      {orders.status === 'failed' ? (
        <RegionLoadError title="Die Bestellungen konnten nicht geladen werden" />
      ) : (
        <div className="space-y-4" aria-busy={navigation.busy} inert={navigation.busy}>
          {orders.rows.length === 0 ? (
            // Past the last page only the pager speaks: the list is not empty.
            orders.total === 0 &&
            page === 1 && (
              <OrdersEmptyState
                filtered={filtered}
                onReset={onReset}
                onCreate={onCreate}
                createPending={createPending}
              />
            )
          ) : (
            <>
              <OrderPhoneRows rows={orders.rows} />
              <OrderDesktopTable rows={orders.rows} />
            </>
          )}
          <ListPagination
            page={page}
            total={orders.total}
            pageSize={LIST_PAGE_SIZE}
            busy={navigation.busy}
            label="Bestellseiten"
            onPageChange={(next) => navigation.navigate({ page: next })}
          />
        </div>
      )}
    </div>
  );
}

function OrdersEmptyState({
  filtered,
  onReset,
  onCreate,
  createPending,
}: {
  filtered: boolean;
  onReset: () => void;
  onCreate: () => void;
  createPending: boolean;
}) {
  return filtered ? (
    <EmptyState
      title="Keine Bestellungen gefunden"
      reason="Zu Status und Großhändler passt keine Bestellung."
      onReset={onReset}
    />
  ) : (
    <EmptyState
      title="Noch keine Bestellungen"
      reason="Hier hältst du fest, was du beim Großhandel bestellt hast, für einen Auftrag, ein Projekt oder ein Lager."
      action={
        <Button variant="outline" onClick={onCreate} pending={createPending}>
          Erste Bestellung anlegen
        </Button>
      }
    />
  );
}

function OrderLink({ row }: { row: PurchaseOrderListRow }) {
  return (
    <TextLink href={`/inventar/bestellungen/${row.id}`}>
      {row.supplierName}
      {row.supplierOrderNumber && (
        <>
          {' '}
          · <LinkNumber>{row.supplierOrderNumber}</LinkNumber>
        </>
      )}
    </TextLink>
  );
}

function OrderPhoneRows({ rows }: { rows: PurchaseOrderListRow[] }) {
  return (
    <ListPageRows composed>
      <ul className="divide-y" aria-label="Bestellungen">
        {rows.map((row) => (
          <li key={row.id}>
            <ListResultRow
              title={<OrderLink row={row} />}
              status={<PurchaseOrderStateBadge state={row.state} />}
              meta={
                <div className="min-w-0 space-y-0.5 wrap-anywhere">
                  <p>
                    <OrderTarget target={row.target} />
                  </p>
                  {row.kommission && <p>Kommission {row.kommission}</p>}
                  <p>
                    {positionCount(row.lineCount)} · {formatGermanDate(row.createdAt)}
                  </p>
                </div>
              }
            />
          </li>
        ))}
      </ul>
    </ListPageRows>
  );
}

function OrderDesktopTable({ rows }: { rows: PurchaseOrderListRow[] }) {
  return (
    <div className="hidden md:block">
      <Table list scrollLabel="Bestellungen">
        <ColumnsTableHeader columns={PURCHASE_ORDER_COLUMNS} />
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell
                identity
                className="sticky left-0 max-w-72 bg-background font-semibold wrap-anywhere"
              >
                <OrderLink row={row} />
              </TableCell>
              <TableCell className="max-w-56 wrap-anywhere">
                <OrderTarget target={row.target} />
              </TableCell>
              <TableCell className="max-w-40 wrap-anywhere">{row.kommission ?? '—'}</TableCell>
              <TableCell numeric>{row.lineCount}</TableCell>
              <TableCell>
                <PurchaseOrderStateBadge state={row.state} />
              </TableCell>
              <TableCell className="tabular-nums">{formatGermanDate(row.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
