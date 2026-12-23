import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { AUFTRAEGE_VISIBLE_COLUMN_LABELS, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { SortColumn } from '@/lib/jobs/unified-list';

export interface AuftraegeTableColumn extends SkeletonColumn<SortColumn> {
  id: 'identity' | 'status' | 'datum' | 'mitarbeiter' | 'progress' | 'actions';
}

const labels = { ...AUFTRAEGE_VISIBLE_COLUMN_LABELS, bezeichnung: 'Auftrag', nr: 'Nr' };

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
      header: identity.map((target) => target.label).join(' · ') || hiddenHeader('Öffnen'),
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
      className: 'w-56',
      header: status.map((target) => target.label).join(' · '),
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
      className: 'w-40 max-w-40',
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
      className: 'hidden w-48 2xl:table-cell',
      skeleton: <Skeleton className="h-4 w-20" />,
    });
  if (showActions)
    columns.push({
      id: 'actions',
      action: true,
      className: 'w-16',
      header: hiddenHeader('Aktionen'),
      skeleton: <Skeleton className="size-4" />,
    });
  return columns;
}
