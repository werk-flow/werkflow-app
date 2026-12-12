'use client';

import type { ReactNode } from 'react';

import { Plus, ShoppingCart } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { ListPagination } from '@/components/shared/list-pagination';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import {
  PURCHASE_ORDER_STATE_LABELS,
  PURCHASE_ORDER_STATES,
  type PurchaseOrderFilter,
  type PurchaseOrderListRow,
  type PurchaseOrderPage,
} from '@/lib/inventory/order-schemas';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { formatGermanDate } from '@/lib/utils';
import { IdsWaitingBasketList } from './ids-basket-list';
import { PURCHASE_ORDER_COLUMNS } from './order-columns';
import { orderTitle, PurchaseOrderStateBadge } from './order-state-badge';

const ALL_VALUE = 'all';

const TARGET_PREFIX: Record<PurchaseOrderListRow['target']['kind'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};

/** The orders of `/inventar`: newest first, 50 to a page, by state and supplier. */
export function PurchaseOrderListView({
  orders,
  waitingBaskets,
  filter,
  suppliers,
  page,
  navigation,
  onCreate,
  createPending,
  shopAction,
}: {
  orders: PurchaseOrderPage;
  /** Received IDS baskets, listed above the orders while one waits. */
  waitingBaskets: IdsWaitingBaskets;
  filter: PurchaseOrderFilter;
  suppliers: ReadonlyArray<{ id: string; name: string }>;
  page: number;
  navigation: ReturnType<typeof useListNavigation>;
  onCreate: () => void;
  /** The create dialog's module is still downloading. */
  createPending: boolean;
  /** „Im Shop bestellen“, beside „Bestellung anlegen“. */
  shopAction: ReactNode;
}) {
  // A renamed job or project changes the „Für“ column; the orders themselves refresh with the page's signal.
  useRealtimeRouterRefresh({ tables: ['jobs', 'projects'] });
  const filtered = filter.orderState !== ALL_VALUE || filter.supplier !== ALL_VALUE;
  return (
    <div className="space-y-4">
      <IdsWaitingBasketList baskets={waitingBaskets} />
      <OrderFilterBar
        filter={filter}
        suppliers={suppliers}
        navigation={navigation}
        onCreate={onCreate}
        createPending={createPending}
        shopAction={shopAction}
      />
      {orders.status === 'failed' ? (
        <RegionLoadError title="Bestellungen nicht geladen">
          Die Bestellungen konnten nicht geladen werden. Versuche es noch einmal.
        </RegionLoadError>
      ) : (
        <div className="space-y-4" aria-busy={navigation.busy} inert={navigation.busy}>
          {orders.rows.length === 0 ? (
            <OrdersEmptyState
              filtered={filtered}
              navigation={navigation}
              onCreate={onCreate}
              createPending={createPending}
            />
          ) : (
            <>
              <OrderCards rows={orders.rows} />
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

function OrderFilterBar({
  filter,
  suppliers,
  navigation,
  onCreate,
  createPending,
  shopAction,
}: {
  filter: PurchaseOrderFilter;
  suppliers: ReadonlyArray<{ id: string; name: string }>;
  navigation: ReturnType<typeof useListNavigation>;
  onCreate: () => void;
  /** The create dialog's module is still downloading. */
  createPending: boolean;
  shopAction: ReactNode;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
      <div className="min-w-0 lg:w-52">
        <Select
          value={filter.orderState}
          onValueChange={(orderState) => navigation.navigate({ orderState, page: 1 })}
        >
          <SelectTrigger aria-label="Nach Status filtern">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_VALUE}>Alle Status</SelectItem>
            {PURCHASE_ORDER_STATES.map((state) => (
              <SelectItem key={state} value={state}>
                {PURCHASE_ORDER_STATE_LABELS[state]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="min-w-0 lg:w-64">
        <SearchableSelect
          ariaLabel="Nach Großhändler filtern"
          options={[
            { value: ALL_VALUE, label: 'Alle Großhändler' },
            ...suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name })),
          ]}
          value={filter.supplier}
          onChange={(supplier) => navigation.navigate({ supplier, page: 1 })}
          searchPlaceholder="Großhändler suchen …"
          emptyMessage="Kein Großhändler gefunden"
        />
      </div>
      <div className="col-span-2 ml-auto flex flex-wrap justify-end gap-2">
        {shopAction}
        <Button onClick={onCreate} pending={createPending}>
          <Plus className="size-4" />
          Bestellung anlegen
        </Button>
      </div>
    </div>
  );
}

function OrdersEmptyState({
  filtered,
  navigation,
  onCreate,
  createPending,
}: {
  filtered: boolean;
  navigation: ReturnType<typeof useListNavigation>;
  onCreate: () => void;
  /** The create dialog's module is still downloading. */
  createPending: boolean;
}) {
  return filtered ? (
    <EmptyState
      icon={ShoppingCart}
      title="Keine Bestellungen gefunden"
      description="Zu diesen Filtern gibt es keine Bestellung."
      action={
        <Button
          variant="outline"
          onClick={() => navigation.navigate({ orderState: null, supplier: null, page: 1 })}
        >
          Filter zurücksetzen
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={ShoppingCart}
      title="Noch keine Bestellungen"
      description="Halte fest, was du beim Großhandel bestellt hast, für einen Auftrag, ein Projekt oder ein Lager."
      action={
        <Button onClick={onCreate} pending={createPending}>
          Bestellung anlegen
        </Button>
      }
    />
  );
}

function OrderLink({ row }: { row: PurchaseOrderListRow }) {
  return <TextLink href={`/inventar/bestellungen/${row.id}`}>{orderTitle(row)}</TextLink>;
}

function OrderCards({ rows }: { rows: PurchaseOrderListRow[] }) {
  return (
    <ul className="space-y-2 md:hidden" aria-label="Bestellungen">
      {rows.map((row) => (
        <ListRow asChild key={row.id} className="items-start">
          <li>
            <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-sm font-medium wrap-anywhere">
                  <OrderLink row={row} />
                </p>
                <PurchaseOrderStateBadge state={row.state} />
              </div>
              <p className="text-xs text-muted-foreground wrap-anywhere">
                {TARGET_PREFIX[row.target.kind]} {row.target.label}
              </p>
              {row.kommission && (
                <p className="text-xs text-muted-foreground wrap-anywhere">Kommission {row.kommission}</p>
              )}
              <p className="text-xs text-muted-foreground">
                {row.lineCount === 1 ? '1 Position' : `${row.lineCount} Positionen`} ·{' '}
                {formatGermanDate(row.createdAt)}
              </p>
            </div>
          </li>
        </ListRow>
      ))}
    </ul>
  );
}

function OrderDesktopTable({ rows }: { rows: PurchaseOrderListRow[] }) {
  return (
    <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
      <Table scrollLabel="Bestellungen">
        <TableHeader>
          <TableRow>
            {PURCHASE_ORDER_COLUMNS.map((column) => (
              <TableHead key={column.id} className={column.className}>
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="max-w-56 break-words font-medium">
                <OrderLink row={row} />
              </TableCell>
              <TableCell className="max-w-56 break-words">
                <span className="text-muted-foreground">{TARGET_PREFIX[row.target.kind]}</span>{' '}
                {row.target.label}
              </TableCell>
              <TableCell className="max-w-40 break-words">{row.kommission ?? '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{row.lineCount}</TableCell>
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
