import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** The heads of an issued invoice's lines, which stand while the lines load. */
export function InvoicePositionsHeader() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead className="px-0">Nr.</TableHead>
        <TableHead className="w-full">Bezeichnung</TableHead>
        <TableHead numeric>Menge</TableHead>
        <TableHead numeric>Einzelpreis netto</TableHead>
        <TableHead numeric>USt.</TableHead>
        <TableHead numeric className="pr-0">
          Netto
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

const LOADING_LINES = [0, 1];

/** The lines and the totals while the invoice loads. */
export function InvoicePositionsSkeleton() {
  return (
    <div className="space-y-3">
      <div className="divide-y md:hidden">
        {LOADING_LINES.map((line) => (
          <ListRow key={line} skeleton variant="record" className="space-y-1 py-3 first:pt-0">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </ListRow>
        ))}
      </div>
      <div className="hidden md:block">
        <Table>
          <InvoicePositionsHeader />
          <TableBody>
            {LOADING_LINES.map((line) => (
              <TableRow key={line} skeleton>
                <TableCell colSpan={6} className="px-0">
                  <Skeleton className="h-5 w-full" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="ml-auto w-full max-w-sm space-y-1">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    </div>
  );
}
