import { Building2, CircleCheck, ShoppingCart, ShoppingBasket } from 'lucide-react';
import type { ReactNode } from 'react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Section } from '@/components/shared/section';
import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { SkeletonRows, ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { PURCHASE_ORDER_COLUMNS } from './order-columns';

export const WAITING_BASKETS = {
  title: 'Empfangene Warenkörbe',
  icon: ShoppingBasket,
  note: 'Die Filter gelten nur für Bestellungen.',
};

/** The orders while they load: rows on a phone, the table from the tablet on. */
export function PurchaseOrderListSkeleton() {
  return (
    <div className="space-y-4">
      <Section
        {...WAITING_BASKETS}
        state={{
          kind: 'loading',
          skeleton: (
            <ListResultSkeleton
              status={<span className="h-5 w-20" />}
              subtitle=" "
              meta={<span className="h-4" />}
            />
          ),
        }}
      />
      <ListPageRows composed>
        {Array.from({ length: 7 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-5 w-20" />}
            subtitle=" "
            meta={<span className="h-8" />}
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={PURCHASE_ORDER_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={PURCHASE_ORDER_COLUMNS} rows={9} />
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

const ANY = { value: 'Alle', fields: () => null };
export const ORDER_FILTERS = {
  state: { label: 'Status', icon: CircleCheck, ...ANY },
  supplier: { label: 'Großhändler', icon: Building2, ...ANY },
};

/** Keep one shop opener across widths so its dialog and focus stay put. */
export function OrderTools({
  phone,
  desktop,
  actions,
}: {
  phone: ReactNode;
  desktop: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <>
      <div className="md:hidden">{phone}</div>
      <div className="hidden min-w-0 flex-wrap gap-2.5 md:flex">{desktop}</div>
      {actions ?? (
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
