'use client';

import { InventoryPhoneList, InventoryRowDetails } from './inventory-parts';
import { OrderGroup, OrderPhoneStatus, OrderTable, OrderTitleCell } from './order-list-skeleton';
import { PreviewButton, type InventoryPreview } from './inventory-item-row-parts';
import { orderHref } from './inventory-preview';
import { ListResultRow } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { TableCell, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { ListPagination } from '@/components/shared/list-pagination';
import type { useListNavigation } from '@/hooks/use-list-navigation';
import type { PurchaseOrderListRow, PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { formatGermanDate } from '@/lib/utils';
import { LinkNumber } from './link-number';
import { PurchaseOrderStateBadge, OrderTarget, positionCount, orderTitle } from './order-state-badge';

export type PurchaseOrderControls = {
  preview?: InventoryPreview;
  filtered: boolean;
  onReset: () => void;
  page: number;
  navigation: ReturnType<typeof useListNavigation>;
  onCreate: () => void;
  /** The create dialog's module is still downloading. */
  createPending: boolean;
};

/** The orders of `/inventar`: newest first, 50 to a page, by state and supplier. */
export default function PurchaseOrderResults({
  orders,
  controls: { preview, filtered, onReset, page, navigation, onCreate, createPending },
}: {
  orders: Extract<PurchaseOrderPage, { status: 'loaded' }>;
  controls: PurchaseOrderControls;
}) {
  return (
    <OrderGroup busy={navigation.busy}>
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
          <OrderDesktopTable rows={orders.rows} preview={preview} />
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
    </OrderGroup>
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
    <TextLink href={orderHref(row)}>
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
    <InventoryPhoneList label="Bestellungen">
      {rows.map((row) => (
        <li key={row.id}>
          <ListResultRow
            title={<OrderLink row={row} />}
            status={
              <OrderPhoneStatus>
                <PurchaseOrderStateBadge state={row.state} />
              </OrderPhoneStatus>
            }
            meta={
              <InventoryRowDetails>
                <p>
                  <OrderTarget target={row.target} />
                </p>
                {row.kommission && <p>Kommission {row.kommission}</p>}
                <p>
                  {positionCount(row.lineCount)} · {formatGermanDate(row.createdAt)}
                </p>
              </InventoryRowDetails>
            }
          />
        </li>
      ))}
    </InventoryPhoneList>
  );
}

function OrderDesktopTable({ rows, preview }: { rows: PurchaseOrderListRow[]; preview: InventoryPreview }) {
  return (
    <OrderTable>
      {rows.map((row) => (
        <TableRow key={row.id} open={preview?.id === row.id}>
          <OrderTitleCell open={preview?.id === row.id}>
            <OrderLink row={row} />
            {preview && (
              <p>
                <PreviewButton id={row.id} name={orderTitle(row)} preview={preview}>
                  Vorschau
                </PreviewButton>
              </p>
            )}
          </OrderTitleCell>
          <TableCell className="text-balance wrap-break-word hyphens-auto">
            <OrderTarget target={row.target} />
          </TableCell>
          <TableCell className="text-balance wrap-break-word hyphens-auto">{row.kommission ?? '—'}</TableCell>
          <TableCell numeric>{row.lineCount}</TableCell>
          <TableCell>
            <PurchaseOrderStateBadge state={row.state} />
          </TableCell>
          <TableCell className="tabular-nums">{formatGermanDate(row.createdAt)}</TableCell>
        </TableRow>
      ))}
    </OrderTable>
  );
}
