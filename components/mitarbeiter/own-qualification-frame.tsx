import type { ReactNode } from 'react';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';

// What the loading view shares with the rows. The settings' loading view draws it in every organization
// switch, so it imports nothing only the live rows need, such as the status pills.

const pill = <Skeleton className="h-[22px] w-16 rounded-sm" />;
const badges = (
  <>
    <Skeleton className="h-[22px] w-28 rounded-sm" />
    <Skeleton className="h-[22px] w-32 rounded-sm" />
  </>
);

const COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Qualifikation',
    skeleton: (
      <>
        <Skeleton className="my-0.5 h-4 w-48" />
        <Skeleton className="my-0.5 h-3 w-24" />
      </>
    ),
  },
  // Second, as on the other lists: a tablet scrolls the table, and the state must show without that.
  { id: 'status', header: 'Status', skeleton: pill },
  { id: 'validity', header: 'Gültigkeit', skeleton: <Skeleton className="h-4 w-32" /> },
  {
    id: 'proof',
    header: 'Bestätigung',
    skeleton: <div className="flex flex-wrap gap-1.5">{badges}</div>,
  },
];

/**
 * The columns' widths, never their content's: the same while loading and with every state. Each minimum
 * holds its widest text, and their sum fits the narrowest column that shows the table.
 */
const WIDTHS = [
  { width: '44%', minWidth: '14rem' },
  { width: '10rem', minWidth: '10rem' },
  { width: '10.5rem', minWidth: '10.5rem' },
  { width: '12.875rem', minWidth: '12.875rem' },
] as const;

export function PhoneRow({ title, status, lines }: Record<'title' | 'status' | 'lines', ReactNode>) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        {title}
        {status}
      </div>
      {lines}
    </>
  );
}

/** Rows until the column holds the whole table: the profile gives it less room than the page of its own. */
export function RowsOrTable({ rows, table }: Record<'rows' | 'table', ReactNode>) {
  return (
    <div className="@container">
      <div className="divide-y @3xl:hidden">{rows}</div>
      <div className="hidden @3xl:block">
        <Table list scrollLabel="Tabelle der Qualifikationen">
          <colgroup>
            {WIDTHS.map((width, index) => (
              <col key={index} style={width} />
            ))}
          </colgroup>
          <ColumnsTableHeader columns={COLUMNS} />
          <TableBody>{table}</TableBody>
        </Table>
      </div>
    </div>
  );
}

export function OwnQualificationRowsSkeleton() {
  return (
    <RowsOrTable
      rows={Array.from({ length: 3 }, (_, index) => (
        <ListRow key={index} variant="result" skeleton>
          <PhoneRow
            title={<Skeleton className="my-0.5 h-5 w-1/2" />}
            status={pill}
            lines={
              <>
                <Skeleton className="mt-1 h-3 w-24" />
                <Skeleton className="mt-1.5 h-3 w-48" />
                <div className="mt-2 flex flex-wrap gap-1.5">{badges}</div>
              </>
            }
          />
        </ListRow>
      ))}
      table={<SkeletonRows columns={COLUMNS} rows={3} />}
    />
  );
}

export function OwnTeamNamesSkeleton() {
  return (
    <div className="flex flex-wrap gap-2">
      <Skeleton className="h-[22px] w-24 rounded-sm" />
      <Skeleton className="h-[22px] w-20 rounded-sm" />
    </div>
  );
}

export function OwnQualificationNote() {
  return (
    <p className="mt-4 text-xs text-muted-foreground">
      Die Angaben dienen der internen Planung. Sie sind keine rechtliche Bewertung deiner Einsatzberechtigung.
    </p>
  );
}
