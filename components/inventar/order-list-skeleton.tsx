import { Building2, CircleDashed, ShoppingCart } from 'lucide-react';
import type { ReactNode } from 'react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { InventoryPhoneList } from './inventory-parts';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { SkeletonRows, ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell } from '@/components/ui/table';
import { PURCHASE_ORDER_COLUMNS } from './order-columns';

/** The orders while they load: rows on a phone, the table from the tablet on. */
export function PurchaseOrderListSkeleton() {
  return (
    <>
      <InventoryPhoneList label="Bestellungen">
        {Array.from({ length: 7 }, (_, index) => (
          <li key={index}>
            <ListResultSkeleton
              status={<span className="h-5.5 w-21" />}
              subtitle=" "
              meta={<span className="h-8" />}
            />
          </li>
        ))}
      </InventoryPhoneList>
      <OrderTable>
        <SkeletonRows columns={PURCHASE_ORDER_COLUMNS} rows={9} />
      </OrderTable>
    </>
  );
}

const ANY = { value: 'Alle', fields: () => null };
export const ORDER_FILTERS = {
  state: { label: 'Status', icon: CircleDashed, ...ANY },
  supplier: { label: 'Großhändler', icon: Building2, ...ANY },
};

/** Keep one shop opener across widths so its dialog and focus stay put. */
export function OrderTools({
  phone,
  desktop,
  children,
}: {
  phone: ReactNode;
  desktop: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <div className="md:hidden">{phone}</div>
      <div className="hidden min-w-0 flex-wrap gap-2.5 md:flex">{desktop}</div>
      {children ?? (
        <>
          <ButtonSkeleton variant="outline">
            <ShoppingCart /> Im Shop bestellen
          </ButtonSkeleton>
          <ButtonSkeleton variant="outline">Artikel anlegen</ButtonSkeleton>
        </>
      )}
    </>
  );
}

export function OrderGroup({ children, busy = false }: { children: ReactNode; busy?: boolean }) {
  return (
    <div className="space-y-4" inert={busy} aria-busy={busy}>
      {children}
    </div>
  );
}

export function OrderTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list className="table-fixed" scrollLabel="Bestellungen">
        <ColumnsTableHeader columns={PURCHASE_ORDER_COLUMNS} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

/** Keep the pill beside the first line even when the supplier and order number wrap. */
export function OrderPhoneStatus({ children }: { children: ReactNode }) {
  return <span className="flex self-start">{children}</span>;
}

export function OrderTitleCell({ children, open }: { children: ReactNode; open: boolean }) {
  return (
    <TableCell
      identity
      data-state={open ? 'open' : undefined}
      className="sticky left-0 bg-background font-semibold wrap-anywhere data-[state=open]:bg-hover"
    >
      {children}
    </TableCell>
  );
}
