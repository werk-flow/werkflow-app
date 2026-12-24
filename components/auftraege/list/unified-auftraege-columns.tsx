import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { AUFTRAEGE_VISIBLE_COLUMN_LABELS, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { SortColumn } from '@/lib/jobs/unified-list';

export interface AuftraegeTableColumn extends SkeletonColumn<SortColumn> {
  id: 'identity' | 'status' | 'datum' | 'mitarbeiter' | 'progress' | 'actions';
}

const labels = { ...AUFTRAEGE_VISIBLE_COLUMN_LABELS, bezeichnung: 'Auftrag', nr: 'Nr' };

/** The loading heading puts each word where its sort target will be. */
function heading(targets: readonly { label: ReactNode; column: SortColumn }[]) {
  return (
    <div className="flex flex-wrap gap-2">
      {targets.map(({ label, column }) => (
        <span key={column} className="-ml-1 flex items-center gap-1 px-1 py-0.5">
          {label}
          <span className="size-3.5" />
        </span>
      ))}
    </div>
  );
}

/** Saved preferences control individual parts of a group, including each sort target. */
export function auftraegeColumns(
  visible: AuftraegeColumnId[],
  showActions: boolean,
  archive = false,
): AuftraegeTableColumn[] {
  const targets = (...ids: SortColumn[]) =>
    ids.filter((id) => visible.includes(id)).map((column) => ({ column, label: labels[column] }));
  const identity = targets('bezeichnung', 'nr', 'kunde');
  const status = targets('status', 'prioritaet');
  const columns: AuftraegeTableColumn[] = [
    {
      id: 'identity',
      header: identity.length ? heading(identity) : hiddenHeader('Öffnen'),
      sort: identity,
      className: identity.length ? 'min-w-56 max-w-0 2xl:w-[31%]' : 'min-w-32',
      skeleton: (
        <div className="space-y-1">
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ),
    },
  ];
  if (status.length)
    columns.push({
      id: 'status',
      className: 'w-60',
      header: heading(status),
      sort: archive
        ? targets('prioritaet').map((target) => ({
            ...target,
            label: visible.includes('status') ? <>Status · {target.label}</> : target.label,
          }))
        : status,
      skeleton: <Skeleton className="h-[22px] w-20" />,
    });
  if (visible.includes('datum'))
    columns.push({ id: 'datum', className: 'w-40', header: labels.datum, sort: targets('datum') });
  if (visible.includes('mitarbeiter'))
    columns.push({
      id: 'mitarbeiter',
      className: 'w-40',
      header: (
        <>
          <span className="2xl:hidden">Team</span>
          <span className="hidden 2xl:block">Monteur</span>
        </>
      ),
      skeleton: <Skeleton className="h-4 w-14" />,
    });
  if (visible.includes('status'))
    columns.push({
      id: 'progress',
      header: 'Fortschritt',
      className: 'hidden w-44 2xl:table-cell',
      skeleton: <Skeleton className="h-4 w-20" />,
    });
  if (showActions)
    columns.push({
      id: 'actions',
      action: true,
      header: hiddenHeader('Aktionen'),
      skeleton: (
        <div className="ml-auto flex size-9 items-center justify-center">
          <Skeleton className="size-4" />
        </div>
      ),
    });
  return columns;
}
