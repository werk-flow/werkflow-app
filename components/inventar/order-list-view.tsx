'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultFrame } from '@/components/shared/list-result-frame';
import { Section, type RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { TableActionsCell } from '@/components/ui/row-actions';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { IdsWaitingBaskets } from '@/lib/ids/basket-schemas';
import type { PurchaseOrderListRow, PurchaseOrderPage } from '@/lib/inventory/order-schemas';
import { orderHref } from '@/lib/inventory/order-target';
import { lastListPage } from '@/lib/ui/list-pagination';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { cn, formatGermanDate } from '@/lib/utils';
import { IdsWaitingBasketList } from './ids-basket-list';
import { FactLine, TAB_CONTENT_CLASS, WholeNumbers } from './inventory-parts';
import { ORDER_COLUMNS_BESIDE_PREVIEW, PREVIEW_COLUMN_CLASS, PURCHASE_ORDER_COLUMNS } from './order-columns';
import { orderTitle, positionCount, PurchaseOrderStateBadge, PurchaseOrderTarget } from './order-state-badge';
import { PreviewButton } from './row-preview';
import type { RowPreview } from './use-row-preview';

/** The orders of `/inventar`: newest first, 50 to a page, below the baskets that wait. */
export function PurchaseOrderListView({
  orders,
  waitingBaskets,
  page,
  busy,
  preview,
  ...empty
}: {
  preview: RowPreview;
  orders: PurchaseOrderPage;
  waitingBaskets: IdsWaitingBaskets;
  page: number;
  /** A filter or page change still reads the orders; the baskets do not wait for it. */
  busy: boolean;
} & ComponentProps<typeof OrdersEmptyState>) {
  // A renamed job or project changes the „Für“ column; the orders themselves refresh with the page's signal.
  useRealtimeRouterRefresh({ tables: ['jobs', 'projects'] });
  // Only companies with a shop connection receive baskets, so none waiting takes no room.
  const basketsShown = waitingBaskets.status === 'failed' || waitingBaskets.baskets.length > 0;
  const state: RegionState =
    orders.status === 'failed'
      ? { kind: 'failed', message: 'Die Bestellungen konnten nicht geladen werden' }
      : {
          kind: 'ready',
          // Past the last page only the pager speaks: the list is not empty.
          content:
            page > lastListPage(orders.total) ? null : orders.rows.length === 0 ? (
              <OrdersEmptyState {...empty} />
            ) : (
              <OrderRows rows={orders.rows} preview={preview} />
            ),
        };
  return (
    <div className={cn('space-y-6', basketsShown && TAB_CONTENT_CLASS)}>
      {basketsShown && <IdsWaitingBasketList baskets={waitingBaskets} />}
      <div aria-busy={busy} inert={busy}>
        {/* The filters above leave the baskets alone, so the orders then carry their name. */}
        <Section {...(basketsShown && { title: 'Bestellungen' })} state={state} />
      </div>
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
  /** The create dialog's module is still downloading. */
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

function OrderRows({ rows, preview }: { rows: PurchaseOrderListRow[]; preview: RowPreview }) {
  return (
    <>
      <ListPageRows composed>
        <ul className="divide-y" aria-label="Bestellungen">
          {rows.map((row) => (
            <li key={row.id}>
              <OrderPhoneRow row={row} />
            </li>
          ))}
        </ul>
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader
            columns={preview.openId === undefined ? PURCHASE_ORDER_COLUMNS : ORDER_COLUMNS_BESIDE_PREVIEW}
          />
          <TableBody>
            {rows.map((row) => (
              <OrderTableRow key={row.id} row={row} preview={preview} />
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function OrderPhoneRow({ row }: { row: PurchaseOrderListRow }) {
  return (
    <ListResultFrame
      link={{ href: orderHref(row.id) }}
      title={
        <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
          <WholeNumbers text={orderTitle(row)} />
        </span>
      }
      status={<PurchaseOrderStateBadge state={row.state} />}
      meta={
        <>
          <FactLine>
            <PurchaseOrderTarget target={row.target} />
          </FactLine>
          {row.kommission && <FactLine>Kommission {row.kommission}</FactLine>}
          <FactLine>
            {positionCount(row.lineCount)} · {formatGermanDate(row.createdAt)}
          </FactLine>
        </>
      }
    />
  );
}

/** The title is the way to the order. The rest of the row shows its preview where that has room and its code arrived. */
function OrderTableRow({ row, preview }: { row: PurchaseOrderListRow; preview: RowPreview }) {
  const router = useRouter();
  const href = orderHref(row.id);
  const beside = preview.openId !== undefined;
  return (
    <TableRow
      interactive
      open={preview.openId === row.id}
      onClick={() => (preview.wide && !preview.failure ? preview.toggle(row.id) : router.push(href))}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell identity className="wrap-anywhere">
        <Link
          href={href}
          className="rounded-sm font-semibold hover:underline focus-control"
          onClick={(event) => event.stopPropagation()}
        >
          <WholeNumbers text={orderTitle(row)} />
        </Link>
        {beside && <p className="text-xs text-muted-foreground">{positionCount(row.lineCount)}</p>}
      </TableCell>
      <TableCell className="wrap-anywhere">
        <PurchaseOrderTarget target={row.target} />
      </TableCell>
      <TableCell className="wrap-anywhere">{row.kommission ?? '—'}</TableCell>
      {!beside && <TableCell numeric>{row.lineCount}</TableCell>}
      <TableCell>
        <PurchaseOrderStateBadge state={row.state} />
      </TableCell>
      <TableCell className="tabular-nums">{formatGermanDate(row.createdAt)}</TableCell>
      <TableActionsCell className={PREVIEW_COLUMN_CLASS}>
        <PreviewButton id={row.id} name={orderTitle(row)} preview={preview} />
      </TableActionsCell>
    </TableRow>
  );
}
