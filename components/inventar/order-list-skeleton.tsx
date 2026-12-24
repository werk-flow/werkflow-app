import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { SkeletonRows, ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { PURCHASE_ORDER_COLUMNS } from './order-columns';

/** The orders while they load: rows on a phone, the table from the tablet on. */
export function PurchaseOrderListSkeleton() {
  return (
    <>
      <ListPageRows composed>
        {Array.from({ length: 7 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-5.5 w-20" />}
            subtitle=" "
            meta={<span className="h-8" />}
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={PURCHASE_ORDER_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={PURCHASE_ORDER_COLUMNS} rows={9} interactive />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
