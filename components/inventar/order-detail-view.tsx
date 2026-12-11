'use client';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TextLink } from '@/components/ui/text-link';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { SectionTitle } from '@/components/shared/section-title';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { cancelPurchaseOrder } from '@/lib/inventory/order-actions';
import {
  canCancelPurchaseOrder,
  canReceivePurchaseOrder,
  type PurchaseOrderDetail,
  type PurchaseOrderLine,
} from '@/lib/inventory/order-schemas';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { GoodsReceiptButton } from './goods-receipt-button';
import { GoodsReceiptHistory } from './goods-receipt-history';
import { PURCHASE_ORDER_LINE_COLUMNS } from './order-columns';
import { orderTitle, PurchaseOrderStateBadge } from './order-state-badge';

const NO_VALUE = '—';

const CANCEL_MESSAGES = {
  order_not_found: 'Diese Bestellung gibt es nicht mehr.',
  order_not_cancellable:
    'Für diese Bestellung ist schon Ware eingegangen. Sie lässt sich nicht mehr stornieren.',
  work_changed:
    'Der Auftrag wurde inzwischen in ein anderes Projekt verschoben. Lade die Seite neu und versuche es noch einmal.',
  material_use_recorded:
    'Auf dem Auftrag wurde schon Material dieser Bestellung als verbraucht erfasst. Die Bestellung lässt sich deshalb nicht stornieren.',
};

const TARGET_LABEL: Record<PurchaseOrderDetail['target']['kind'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};

const formatCents = (cents: number): string =>
  (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

/** „12,90 € je 10 Stück“, or „—“ for a line without a price. */
function orderLinePriceLabel(line: PurchaseOrderLine): string {
  if (line.priceCents === null) return NO_VALUE;
  return line.priceQuantity === 1
    ? `${formatCents(line.priceCents)} je ${line.unitText}`
    : `${formatCents(line.priceCents)} je ${line.priceQuantity} ${line.unitText}`;
}

/** „40 von 100 Meter“, or „—“ for a line that does not count in base units. */
function receivedLabel(line: PurchaseOrderLine): string {
  if (line.baseQuantity === null || line.baseUnit === null) return NO_VALUE;
  const received = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(
    line.receivedBaseQuantity,
  );
  return `${received} von ${formatInventoryQuantity(line.baseQuantity, line.baseUnit, 3)}`;
}

/** What the line counts in the article's base unit, or why it does not count yet. */
function baseLabel(line: PurchaseOrderLine): string {
  if (line.itemId === null) return 'Kein Artikel zugeordnet';
  if (line.baseQuantity === null || line.baseUnit === null) return 'Einheit passt nicht zum Artikel';
  return formatInventoryQuantity(line.baseQuantity, line.baseUnit, 3);
}

/** An order with its facts and lines; „Stornieren“ while nothing has arrived. */
export function PurchaseOrderDetailView({ order }: { order: PurchaseOrderDetail }) {
  // The order through the inventory signal, the job's or project's name through its own table, and a
  // recorded use on a planned line, which withdraws „Stornieren“.
  useRealtimeRouterRefresh({ tables: ['inventory_page_signals', 'jobs', 'projects', 'job_material_lines'] });
  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-label="Angaben zur Bestellung">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PurchaseOrderStateBadge state={order.state} />
          <div className="flex flex-wrap gap-2">
            {canCancelPurchaseOrder(order.state) && !order.hasRecordedUse && <CancelOrder order={order} />}
            {canReceivePurchaseOrder(order.state) && <GoodsReceiptButton order={order} />}
          </div>
        </div>
        {canCancelPurchaseOrder(order.state) && order.hasRecordedUse && (
          <p className="text-sm text-muted-foreground">
            Auf dem Auftrag wurde schon Material dieser Bestellung als verbraucht erfasst. Deshalb lässt sie
            sich nicht mehr stornieren.
          </p>
        )}
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
          <dt className="text-muted-foreground">Großhändler</dt>
          <dd className="wrap-anywhere">{order.supplierName}</dd>
          <dt className="text-muted-foreground">Bestellnummer</dt>
          <dd className="wrap-anywhere">{order.supplierOrderNumber ?? NO_VALUE}</dd>
          <dt className="text-muted-foreground">{TARGET_LABEL[order.target.kind]}</dt>
          <dd className="wrap-anywhere">
            <TextLink href={order.target.href}>{order.target.label}</TextLink>
          </dd>
          <dt className="text-muted-foreground">Kommission</dt>
          <dd className="wrap-anywhere">{order.kommission ?? NO_VALUE}</dd>
          <dt className="text-muted-foreground">Angelegt</dt>
          <dd className="wrap-anywhere">
            {formatBerlinDateTime(order.createdAt)} von {order.createdByName}
          </dd>
          {order.cancelledAt && (
            <>
              <dt className="text-muted-foreground">Storniert</dt>
              <dd className="wrap-anywhere">
                {formatBerlinDateTime(order.cancelledAt)} von {order.cancelledByName}
              </dd>
            </>
          )}
        </dl>
      </section>
      <section className="space-y-3" aria-labelledby="order-lines">
        <SectionTitle as="h2" id="order-lines">
          Positionen
        </SectionTitle>
        <LineCards lines={order.lines} />
        <LinesDesktopTable lines={order.lines} />
      </section>
      <GoodsReceiptHistory receipts={order.receipts} workLabel={order.target.label} />
    </div>
  );
}

function CancelOrder({ order }: { order: PurchaseOrderDetail }) {
  const { showBanner } = useBanner();
  const cancel = useServerAction(cancelPurchaseOrder);
  const plansOnWork = order.target.kind !== 'location';
  return (
    <ConfirmActionDialog
      trigger={<Button variant="outline">Stornieren</Button>}
      title={`Bestellung „${orderTitle(order)}“ stornieren?`}
      description={
        plansOnWork
          ? `Die Bestellung wird storniert, und ihr Material verschwindet aus der Planung von ${order.target.label}. Was dort schon entnommen wurde, bleibt gebucht.`
          : 'Die Bestellung wird storniert. Der Bestand ändert sich nicht.'
      }
      confirmLabel="Bestellung stornieren"
      onConfirm={async () => {
        const result = await cancel.run(order.id);
        if (!result.success)
          return describeFailure(result, CANCEL_MESSAGES, 'Die Bestellung konnte nicht storniert werden.');
        showBanner({ variant: 'success', message: 'Die Bestellung wurde storniert.' });
        return null;
      }}
    />
  );
}

function LineCards({ lines }: { lines: PurchaseOrderLine[] }) {
  return (
    <ul className="space-y-2 md:hidden" aria-label="Positionen">
      {lines.map((line) => (
        <ListRow asChild key={line.id} className="items-start">
          <li>
            <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 text-sm font-medium wrap-anywhere">
                  {line.position}. {line.shortText}
                </p>
                <span className="shrink-0 text-sm font-medium tabular-nums">
                  {formatInventoryQuantity(line.quantity, line.unitText, 3)}
                </span>
              </div>
              {line.supplierArticleNumber && (
                <p className="text-xs text-muted-foreground">Art.-Nr. {line.supplierArticleNumber}</p>
              )}
              <p className="text-xs text-muted-foreground">In Basiseinheit: {baseLabel(line)}</p>
              <p className="text-xs text-muted-foreground">Geliefert: {receivedLabel(line)}</p>
              {line.priceCents !== null && (
                <p className="text-xs text-muted-foreground">Netto-Preis: {orderLinePriceLabel(line)}</p>
              )}
            </div>
          </li>
        </ListRow>
      ))}
    </ul>
  );
}

function LinesDesktopTable({ lines }: { lines: PurchaseOrderLine[] }) {
  return (
    <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
      <Table scrollLabel="Tabelle der Positionen">
        <TableHeader>
          <TableRow>
            {PURCHASE_ORDER_LINE_COLUMNS.map((column) => (
              <TableHead key={column.id} className={column.className}>
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.id}>
              <TableCell className="max-w-72 break-words">
                <span className="font-medium">
                  {line.position}. {line.shortText}
                </span>
                {line.supplierArticleNumber && (
                  <span className="block text-xs text-muted-foreground">
                    Art.-Nr. {line.supplierArticleNumber}
                  </span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatInventoryQuantity(line.quantity, line.unitText, 3)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{baseLabel(line)}</TableCell>
              <TableCell className="text-right tabular-nums">{receivedLabel(line)}</TableCell>
              <TableCell className="text-right tabular-nums">{orderLinePriceLabel(line)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
