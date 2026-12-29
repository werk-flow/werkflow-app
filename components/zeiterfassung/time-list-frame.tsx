import Link from 'next/link';
import { PageHeaderActions } from '@/components/shared/page-action';
import type { ReactNode } from 'react';
import { figureClass } from '@/components/ui/figure';
import { Skeleton } from '@/components/ui/skeleton';
import { DetailColumns } from '@/components/shared/detail-columns';
import { Table, TableBody } from '@/components/ui/table';

/** The account and period lists put the same rows under their headings while loading. */
export function TimeListFrame({
  figures,
  children,
  detail,
}: {
  figures?: ReactNode;
  children: ReactNode;
  detail?: ReactNode;
}) {
  const results = <div data-pattern-region="results">{children}</div>;
  return (
    <>
      {figures && (
        <div data-pattern-region="figures" className="mb-4.5 sm:mb-6">
          {figures}
        </div>
      )}
      {detail ? (
        <DetailColumns layout="main-and-aside">
          {results}
          <div data-pattern-region="detail">{detail}</div>
        </DetailColumns>
      ) : (
        results
      )}
    </>
  );
}

/** Each month has a table row and a stacked phone row, in the same order. */
export function TimeTable({
  label,
  phone,
  header,
  children,
}: {
  label: string;
  phone: ReactNode;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className="divide-y md:hidden">{phone}</div>
      <div className="hidden md:block">
        <Table list className="[&_tr]:relative" scrollLabel={`Tabelle: ${label}`}>
          {header}
          <TableBody>{children}</TableBody>
        </Table>
      </div>
    </>
  );
}

/** A single balance keeps its date below the label, even on a narrow phone. */
export function BalancePanel({ label, value, date }: { label: string; value?: string; date?: string }) {
  return (
    <div className="list-figures rounded-lg bg-panel px-3.5 py-3 wrap-anywhere md:px-4">
      {value ? <p className={figureClass('key')}>{value}</p> : <Skeleton className="h-8 w-32" />}
      <p className="mt-0.5 text-action text-muted-foreground">{label}</p>
      {date ? <p className="text-xs text-muted-foreground">{date}</p> : <Skeleton className="h-4 w-32" />}
    </div>
  );
}

/** The title names the link. Its target spans the row, including the numeric cells. */
export function TimeTableLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="press-link font-semibold hover:underline focus-control">
      <span className="absolute inset-0" /> {children}
    </Link>
  );
}

export function TimeListAction({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeaderActions>
        <div data-pattern-region="primary">{children}</div>
      </PageHeaderActions>
      <PageHeaderActions phone>
        <div data-pattern-region="primary" className="shrink-0 border-t px-4 py-2.5 pb-3 md:hidden">
          {children}
        </div>
      </PageHeaderActions>
    </>
  );
}
