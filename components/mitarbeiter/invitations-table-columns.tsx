import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { STATUS_SKELETON } from './members-table-columns';

// Invitation rows do nothing on click, so they do not hover.
export const INVITATION_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'email', header: 'E-Mail', className: 'min-w-56' },
  { id: 'role', header: 'Rolle', className: 'w-32' },
  { id: 'status', header: 'Status', className: 'w-36' },
  { id: 'invitedAt', header: 'Eingeladen am', className: 'w-32' },
  { id: 'expiresAt', header: 'Läuft ab am', className: 'w-32' },
  { id: 'actions', header: hiddenHeader('Aktionen'), action: true },
];

export function InvitationsTableSkeleton({ count }: { count: number }) {
  return (
    <>
      <div className="divide-y md:hidden">
        {Array.from({ length: count }, (_, i) => (
          <ListResultSkeleton key={i} status={STATUS_SKELETON} subtitle="Rolle" meta="Eingeladen" actions />
        ))}
      </div>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={INVITATION_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={INVITATION_COLUMNS} rows={count} />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
